import { useState, useEffect, useRef, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { afterLoginPath, peekSsoNextPath, rememberNextForSso } from '@/lib/postLoginRedirect';
import { Button } from '@/components/ui/Button';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Turnstile } from '@/components/common/Turnstile';
import type { TurnstileInstance } from '@marsidev/react-turnstile';
import { authService } from '@/services/auth.service';
import { twoFactorService } from '@/services/twoFactor.service';
import { resolveOrgByEmail, startAllianceSsoUrl, startSsoUrl } from '@/services/sso.service';
import { useAuthStore } from '@/stores/authStore';
import { logger } from '@/lib/logger';
import { getApiErrorMessage } from '@/lib/errorMessages';

type Step = 'email' | 'password' | 'selectOrg' | 'ssoSlug' | 'totp' | 'setup2fa';

// Friendly copy for the `?ssoError=<code>` codes the BE redirects back with.
/**
 * Did the backend reject this login because the address is unverified?
 *
 * Matched on the 403 plus the message, because the API returns no machine-readable
 * code for it. Kept deliberately narrow: any other failure must still read as
 * "invalid credentials" rather than inviting someone to resend a verification mail
 * for an account they cannot log into.
 */
export const isUnverifiedEmailError = (err: unknown): boolean => {
  // 🪤 Read `status`/`data`, NOT `err.response`. The api-client interceptor does not
  // rethrow the axios error — it builds a fresh Error and copies the status and body
  // onto it, so `.response` is always undefined by the time a caller sees it. Reading
  // the axios shape here compiled, passed review, and silently never matched.
  const enhanced = err as { status?: number; data?: { error?: string } } | null | undefined;
  if (enhanced?.status !== 403) return false;
  return /verify your email/i.test(enhanced.data?.error ?? '');
};

const SSO_ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Your account is not permitted to sign in via SSO for this workspace.',
  sso_failed: 'Single sign-on failed. Please try again or use your password.',
  session_failed: 'We could not complete your sign-in session. Please try again.',
  handoff: 'The sign-in link was incomplete. Please try signing in again.',
};

type OrgOption = { id: number; name: string; slug: string };

export const LoginPage = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<Step>('email');

  // Populated after password is verified for a multi-org user.
  const [orgOptions, setOrgOptions] = useState<OrgOption[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<number | null>(null);
  // org_pending temp token from /login; consumed by /select-organization.
  const [orgPendingToken, setOrgPendingToken] = useState('');

  // SSO: slug entered on the ambiguous-domain path (D-02).
  const [ssoSlug, setSsoSlug] = useState('');

  const [error, setError] = useState('');
  const [needsVerification, setNeedsVerification] = useState(false);
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [info, setInfo] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileInstance>(null);

  // 2FA state
  const [tempToken, setTempToken] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [setup2faQr, setSetup2faQr] = useState('');
  const [setup2faSecret, setSetup2faSecret] = useState('');
  const [setup2faCode, setSetup2faCode] = useState('');

  const login = useAuthStore((state) => state.login);
  const setSelectedOrganization = useAuthStore((state) => state.setSelectedOrganization);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const state = location.state as { message?: string } | null;
    if (state?.message) {
      setInfo(state.message);
      window.history.replaceState({}, document.title);
    }
  }, [location]);

  // Honor SSO query params on mount:
  //  - `?ssoError=<code>` → surface a friendly error (BE failure redirect).
  //  - `?org=<slug>` → IdP-initiated / deep-link start: go straight to the fixed
  //    /api/auth/sso/:slug/start (D-01 fallback path). The slug only ever feeds
  //    the fixed start URL — never an arbitrary redirect target (T-05-04).
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const ssoError = query.get('ssoError');
    if (ssoError) {
      setError(SSO_ERROR_MESSAGES[ssoError] ?? 'Single sign-on failed. Please try again.');
      // Put the ticket link back: the failed SSO came back without it (postLoginRedirect).
      const parked = query.get('next') ? null : peekSsoNextPath();
      if (parked) {
        query.set('next', parked);
        navigate(`/login?${query.toString()}`, { replace: true });
      }
    }
    if (query.get('reason') === 'idle') {
      setInfo('You were signed out because Odly was not used for a while. Sign in to go on.');
    }
    const orgSlug = query.get('org');
    if (orgSlug) {
      rememberNextForSso(location.search);
      window.location.assign(startSsoUrl(orgSlug));
    }
    // location.search only; runs on mount + when the query string changes.
  }, [location.search, navigate]);

  const resetCaptcha = () => {
    turnstileRef.current?.reset();
    setCaptchaToken(null);
  };

  // Common handler for the FE's response interpretation after /login or
  // /select-organization. Routes the user to the next step (org pick, 2FA
  // setup, 2FA challenge, or straight to dashboard).
  const handleLoginResponse = async (response: Awaited<ReturnType<typeof authService.login>>) => {
    if (!response.success || !response.data) {
      setError(response.message ?? 'Invalid credentials');
      resetCaptcha();
      return;
    }

    const data = response.data;

    if (data.requiresOrgSelection && data.tempToken && data.organizations) {
      setOrgPendingToken(data.tempToken);
      setOrgOptions(data.organizations);
      setSelectedOrgId(data.organizations[0]?.id ?? null);
      setStep('selectOrg');
      setInfo(`You have access to ${data.organizations.length} workspaces. Pick one to continue.`);
      return;
    }

    if (data.twoFactorRequired && data.twoFactorSetupRequired && data.tempToken) {
      setTempToken(data.tempToken);
      setIsLoading(true);
      try {
        const setupData = await twoFactorService.forcedSetup(data.tempToken);
        setSetup2faQr(setupData.qrCodeDataUrl);
        setSetup2faSecret(setupData.secret);
        setStep('setup2fa');
        setInfo(
          'Your workspace requires two-factor authentication. Scan the QR code and enter the code to complete login.'
        );
      } catch {
        setError('Failed to initialize 2FA setup. Please try again.');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (data.twoFactorRequired && data.tempToken) {
      setTempToken(data.tempToken);
      setStep('totp');
      setInfo('Enter the 6-digit code from your authenticator app.');
      return;
    }

    if (!data.twoFactorRequired && data.user) {
      login(null, data.user);
      if (data.user.organizationId) {
        setSelectedOrganization(data.user.organizationId);
        logger.info(`✅ [LOGIN] Logged into organization (ID: ${data.user.organizationId})`);
      }
      navigate(afterLoginPath(location.search));
    }
  };

  const handleSubmitEmail = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      // Password is the DEFAULT path. SSO is opt-in via the "Sign in with SSO"
      // button (handleSsoLogin), so a password account whose email domain also has
      // SSO enabled is never force-redirected to the IdP (the admin-lockout gap).
      // Both methods coexist (D-04); the user chooses which to use.
      const checkResponse = await authService.checkEmail({
        email,
        captchaToken: captchaToken ?? undefined,
      });

      if (!checkResponse.success) {
        setError(checkResponse.message ?? 'Unable to continue. Please try again.');
        resetCaptcha();
        return;
      }

      // Move to password step. Captcha is reset so a fresh token can be obtained
      // for the next request (each token is single-use server-side).
      resetCaptcha();
      setStep('password');
      setInfo('Enter your password to continue.');
    } catch {
      setError('Unable to continue. Please try again.');
      resetCaptcha();
    } finally {
      setIsLoading(false);
    }
  };

  // Opt-in SSO: resolve the typed email's domain to its org and redirect to the IdP.
  // Runs ONLY when the user explicitly clicks "Sign in with SSO", so it never hijacks
  // the password path. Not-found / error falls back to a hint (never blocks password).
  const handleSsoLogin = async () => {
    setError('');
    if (!email.trim()) {
      setInfo('Enter your work email above, then click "Sign in with SSO".');
      return;
    }
    setIsLoading(true);
    try {
      const resolved = await resolveOrgByEmail(email);
      if ('orgSlug' in resolved) {
        rememberNextForSso(location.search);
        window.location.assign(startSsoUrl(resolved.orgSlug));
        return; // leaving the SPA; keep the spinner up
      }
      if ('allianceSlug' in resolved) {
        // Domain resolved to an ALLIANCE (multi-org SSO) — route to the alliance /start.
        rememberNextForSso(location.search);
        window.location.assign(startAllianceSsoUrl(resolved.allianceSlug));
        return; // leaving the SPA; keep the spinner up
      }
      if ('ambiguous' in resolved) {
        setStep('ssoSlug');
        setInfo(
          'Multiple workspaces use this email domain. Enter your workspace slug to continue with SSO.'
        );
        return;
      }
      setInfo('No SSO is configured for this email domain — sign in with your password.');
    } catch (err) {
      logger.warn('SSO resolve failed', err);
      setError(
        getApiErrorMessage(err) ?? 'Could not start SSO. Please try again or use your password.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmitPassword = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const response = await authService.login({
        email,
        password,
        captchaToken: captchaToken ?? undefined,
      });
      await handleLoginResponse(response);
    } catch (err) {
      // An unverified account answers 403 AFTER the password has been checked —
      // the backend orders it that way deliberately ("do not consume a fail slot
      // for unverified email; password was correct"). Collapsing it into "invalid
      // credentials" told people their password was wrong when it was right, and
      // left them with no way forward. Saying so here leaks nothing: whoever sees
      // it has already proved the password.
      if (isUnverifiedEmailError(err)) {
        setNeedsVerification(true);
        setResendState('idle');
      } else {
        setError('Invalid credentials. Please try again.');
      }
      resetCaptcha();
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setResendState('sending');
    try {
      await authService.resendVerification(email);
      setResendState('sent');
    } catch {
      setResendState('failed');
    }
  };

  const handleSubmitOrgPick = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedOrgId) {
      setError('Please select a workspace');
      return;
    }
    setError('');
    setIsLoading(true);

    try {
      const response = await authService.selectOrganization({
        tempToken: orgPendingToken,
        organizationId: selectedOrgId,
        captchaToken: captchaToken ?? undefined,
      });
      await handleLoginResponse(response);
    } catch {
      setError('Unable to complete login. Please log in again.');
      // Token may be expired — fall back to email step.
      setStep('email');
      setPassword('');
      setOrgPendingToken('');
      setOrgOptions([]);
      setSelectedOrgId(null);
      resetCaptcha();
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmitSsoSlug = (event: FormEvent) => {
    event.preventDefault();
    const slug = ssoSlug.trim();
    if (!slug) {
      setError('Please enter your workspace slug.');
      return;
    }
    setError('');
    setIsLoading(true);
    // The slug only feeds the fixed start URL (T-05-04); the BE 404s an unknown
    // or non-SSO slug, redirecting back to /login?ssoError=.
    rememberNextForSso(location.search);
    window.location.assign(startSsoUrl(slug));
  };

  const handleTotpVerify = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const data = await twoFactorService.authenticate(tempToken, totpCode);
      login(null, data.user as Parameters<typeof login>[1]);
      const orgId = (data.user as { organizationId?: number }).organizationId;
      if (orgId) setSelectedOrganization(orgId);
      navigate(afterLoginPath(location.search));
    } catch {
      setError('Invalid code. Please try again.');
      setTotpCode('');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSetup2faVerify = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const data = await twoFactorService.forcedEnable(tempToken, setup2faCode);
      login(null, data.user as Parameters<typeof login>[1]);
      const orgId = (data.user as { organizationId?: number }).organizationId;
      if (orgId) setSelectedOrganization(orgId);
      navigate(afterLoginPath(location.search));
    } catch {
      setError('Invalid code. Please try again.');
      setSetup2faCode('');
    } finally {
      setIsLoading(false);
    }
  };

  const handleBackToEmail = () => {
    setStep('email');
    setPassword('');
    setError('');
    setInfo('');
    resetCaptcha();
    setOrgPendingToken('');
    setOrgOptions([]);
    setSelectedOrgId(null);
    setSsoSlug('');
  };

  const handleBackToPassword = () => {
    setStep('password');
    setError('');
    setInfo('Enter your password to continue.');
  };

  const onSubmit =
    step === 'email'
      ? handleSubmitEmail
      : step === 'password'
        ? handleSubmitPassword
        : step === 'selectOrg'
          ? handleSubmitOrgPick
          : step === 'ssoSlug'
            ? handleSubmitSsoSlug
            : step === 'totp'
              ? handleTotpVerify
              : handleSetup2faVerify;

  return (
    <div className="flex justify-center items-center px-4 min-h-screen auth-surface">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl">Welcome back</CardTitle>
          <CardDescription>Enter your credentials to access Odly</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            {step === 'email' && (
              <Input
                label="Email"
                type="email"
                autoComplete="username"
                placeholder="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            )}

            {step === 'password' && (
              <div>
                <PasswordInput
                  label="Password"
                  autoComplete="current-password"
                  placeholder="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
                <div className="mt-2 text-right">
                  <Link
                    to="/forgot-password"
                    state={{ email }}
                    className="text-sm transition-colors text-primary hover:text-primary/80"
                  >
                    Forgot password?
                  </Link>
                </div>
              </div>
            )}

            {step === 'selectOrg' && (
              <div className="space-y-2">
                <Select
                  label="Workspace"
                  value={selectedOrgId === null ? '' : String(selectedOrgId)}
                  onChange={(value) => setSelectedOrgId(Number(value) || null)}
                  required
                  placeholder="Select workspace"
                  options={orgOptions.map((org) => ({ value: String(org.id), label: org.name }))}
                />
              </div>
            )}

            {step === 'ssoSlug' && (
              <Input
                label="Workspace slug"
                type="text"
                autoComplete="off"
                placeholder="your-org"
                value={ssoSlug}
                onChange={(event) => setSsoSlug(event.target.value)}
                required
              />
            )}

            {step === 'totp' && (
              <div className="space-y-3">
                <div className="flex justify-center">
                  <ShieldCheck className="w-10 h-10 text-muted-foreground" />
                </div>
                <p className="text-sm text-center text-muted-foreground">
                  Open your authenticator app and enter the 6-digit code.
                </p>
                <Input
                  label="Authenticator code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="000000"
                  maxLength={6}
                  value={totpCode}
                  onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, ''))}
                  required
                />
              </div>
            )}

            {step === 'setup2fa' && (
              <div className="space-y-3">
                <div className="flex justify-center">
                  <ShieldCheck className="w-10 h-10 text-muted-foreground" />
                </div>
                <p className="text-sm text-center text-muted-foreground">
                  Scan this QR code with your authenticator app (e.g. Google Authenticator, Authy).
                </p>
                {setup2faQr && (
                  <div className="flex justify-center">
                    <img src={setup2faQr} alt="2FA QR code" className="w-40 h-40 rounded border" />
                  </div>
                )}
                {setup2faSecret && (
                  <p className="px-2 py-1 text-xs text-center font-mono rounded bg-muted text-muted-foreground break-all">
                    {setup2faSecret}
                  </p>
                )}
                <Input
                  label="Authenticator code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="000000"
                  maxLength={6}
                  value={setup2faCode}
                  onChange={(event) => setSetup2faCode(event.target.value.replace(/\D/g, ''))}
                  required
                />
              </div>
            )}

            {info && <div className="p-3 text-sm text-foreground bg-muted rounded-md">{info}</div>}
            {error && (
              <div className="p-3 text-sm rounded-md text-destructive bg-destructive/10">
                {error}
              </div>
            )}

            {needsVerification && (
              <div className="p-3 space-y-2 text-sm rounded-md bg-warning-muted text-warning">
                <p>
                  Your password is correct, but this address has not been verified yet. Check your
                  inbox for the verification link.
                </p>
                {resendState === 'sent' ? (
                  <p className="font-medium">
                    Sent. If the address is registered, a new link is on its way.
                  </p>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleResendVerification()}
                    isLoading={resendState === 'sending'}
                  >
                    Resend verification email
                  </Button>
                )}
                {resendState === 'failed' && (
                  <p>Could not send it just now. Please try again in a moment.</p>
                )}
              </div>
            )}

            <div className="flex gap-2">
              {(step === 'password' || step === 'selectOrg' || step === 'ssoSlug') && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={step === 'selectOrg' ? handleBackToPassword : handleBackToEmail}
                  disabled={isLoading}
                  className="w-24"
                >
                  Back
                </Button>
              )}
              <Button type="submit" className="flex-1" disabled={isLoading}>
                {isLoading
                  ? step === 'email'
                    ? 'Continuing...'
                    : step === 'password'
                      ? 'Signing in...'
                      : step === 'selectOrg'
                        ? 'Loading...'
                        : step === 'ssoSlug'
                          ? 'Redirecting...'
                          : 'Verifying...'
                  : step === 'email'
                    ? 'Continue'
                    : step === 'password'
                      ? 'Sign in'
                      : step === 'selectOrg'
                        ? 'Continue'
                        : step === 'ssoSlug'
                          ? 'Continue with SSO'
                          : step === 'totp'
                            ? 'Verify'
                            : 'Verify'}
              </Button>
            </div>

            {step === 'email' && (
              <>
                <div className="flex gap-3 items-center">
                  <div className="flex-1 h-px bg-border" />
                  <span className="text-xs text-muted-foreground">or</span>
                  <div className="flex-1 h-px bg-border" />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={isLoading}
                  onClick={handleSsoLogin}
                >
                  Sign in with SSO
                </Button>
              </>
            )}

            <div className="py-2 text-sm text-center text-muted-foreground">
              Don&apos;t have an account?{' '}
              <Link to="/signup" className="font-medium text-primary hover:underline">
                Create a workspace
              </Link>
            </div>
          </form>
        </CardContent>
        <div className="flex justify-center">
          <Turnstile
            ref={turnstileRef}
            onSuccess={(token) => setCaptchaToken(token)}
            onError={() => setError('Security check failed. Please try again.')}
          />
        </div>
      </Card>
    </div>
  );
};
