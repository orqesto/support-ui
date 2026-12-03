import { useEffect, useRef, useState } from 'react';
import { EmailIntegrationCard } from '@/features/settings/components/integrations/EmailIntegrationCard';
import { GmailRowCount } from '@/features/settings/components/integrations/GmailCountReview';
import { isNewSource } from '@/features/settings/components/integrations/gmailPreConnectIds';
import { MICROSOFT_DEFAULT_DAYS } from '@/features/settings/components/integrations/ImapSyncRangeDialog';
import { KB_MINING_DEFERRED_LINE } from '@/features/settings/components/integrations/kbRangeCopy';
import { MicrosoftCountReview } from '@/features/settings/components/integrations/MicrosoftCountReview';
import { MicrosoftForm } from '@/features/settings/components/integrations/MicrosoftForm';
import {
  PauseSyncDialog,
  type PauseTarget,
} from '@/features/settings/components/integrations/PauseSyncDialog';
import type { IntegrationCardProps } from '@/features/settings/components/integrations/types';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { useCreateSourceDepartments } from '@/features/settings/hooks/useCreateSourceDepartments';
import {
  microsoftOAuthService,
  type MicrosoftConnectRequest,
  type MicrosoftConnectResult,
  type MicrosoftResume,
} from '@/features/settings/services/microsoft-oauth.service';
import { detectBrowser, getPopupUnblockInstructions } from '@/lib/browserDetect';
import { logger } from '@/lib/logger';
import { integrationsService, type Integration } from '@/services/integrations.service';
import { sourceAddressLabel } from '@/services/sourceAddressLabel';

/** Waiting for the person at Microsoft, for our server after it, or for nothing. */
type Phase = 'idle' | 'signing_in' | 'finishing';

const PHASE_TEXT: Record<Exclude<Phase, 'idle'>, string> = {
  signing_in: 'Finish signing in in the Microsoft window.',
  finishing: 'Connecting the mailbox. This can take up to a minute. Please keep this page open.',
};

export const MicrosoftIntegrationCard = ({
  integrations,
  onRefresh,
  onShowAlert,
  canConnect,
}: IntegrationCardProps & {
  /** The server can sign in to Microsoft. Without it, connected mailboxes are still managed here. */
  canConnect: boolean;
}) => {
  const departments = useCreateSourceDepartments();
  const [showForm, setShowForm] = useState(false);
  const [isKnowledgeBase, setIsKnowledgeBase] = useState(false);
  const [bulkImportDays, setBulkImportDays] = useState(MICROSOFT_DEFAULT_DAYS);
  // Back from the full-page sign-in: the wait is shown from the first paint.
  const [phase, setPhase] = useState<Phase>(() =>
    microsoftOAuthService.hasPendingRedirectResult() ? 'finishing' : 'idle'
  );
  /** The request whose pop-up was blocked. */
  const [blocked, setBlocked] = useState<MicrosoftConnectRequest | null>(null);
  const [reviewId, setReviewId] = useState<number | null>(null);
  // Only the review opened by a new connect may start the sync by itself.
  const [autoStartId, setAutoStartId] = useState<number | null>(null);
  const [pauseTarget, setPauseTarget] = useState<PauseTarget | null>(null);
  /** The sign-in in progress: one at a time, whatever is clicked. */
  const running = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const consumed = useRef(false);

  const resumeNow = (): MicrosoftResume => ({
    preConnectIds: integrations.map((each) => each.id),
    departmentIds: departments.selectedIds,
    defaultDepartmentId: departments.defaultId,
  });

  const refresh = async (): Promise<boolean> => {
    try {
      await onRefresh();
      return true;
    } catch (error) {
      logger.warn('The list of sources could not be read again', error);
      return false;
    }
  };

  const showReview = (id: number | null) => {
    setReviewId(id);
    setAutoStartId(null);
  };

  const onConnected = async (
    result: Extract<MicrosoftConnectResult, { ok: true }>,
    request: MicrosoftConnectRequest,
    resume: MicrosoftResume
  ) => {
    const { id, name, email } = result.data;
    const shownName = [email, name].find(Boolean) ?? 'The mailbox';
    const signedInAgain =
      request.sourceId !== undefined || !isNewSource(id, [], resume.preConnectIds);
    let teamsSaved = true;
    if (!signedInAgain && resume.departmentIds.length > 0) {
      // Also when this page was left meanwhile: the mailbox must not stay without its teams.
      teamsSaved = await integrationsService
        .setSourceDepartments(id, resume.departmentIds, resume.defaultDepartmentId)
        .then(
          () => true,
          () => false
        );
    }
    const listRead = await refresh();
    if (!mounted.current) return;
    setShowForm(false);
    setIsKnowledgeBase(false);
    setBulkImportDays(MICROSOFT_DEFAULT_DAYS);
    if (!signedInAgain) {
      setReviewId(id);
      setAutoStartId(id);
    }
    const lines = [
      signedInAgain
        ? `${shownName} is signed in again. Its settings and teams were kept.`
        : `${shownName} was added. It is paused while its messages are counted.`,
      ...(teamsSaved ? [] : ['Its teams could not be saved. Set them in the list of mailboxes.']),
      ...(listRead ? [] : ['The list could not be refreshed. Reload the page to see the change.']),
      ...(result.kbMiningDeferred ? [KB_MINING_DEFERRED_LINE] : []),
    ];
    onShowAlert({
      open: true,
      title: signedInAgain ? 'Signed in again' : 'Mailbox connected',
      description: lines.join('\n\n'),
      variant: lines.length > 1 ? 'warning' : 'success',
    });
  };

  const onResult = async (
    result: MicrosoftConnectResult,
    request: MicrosoftConnectRequest,
    resume: MicrosoftResume
  ) => {
    if (result.ok) {
      await onConnected(result, request, resume);
      return;
    }
    // The server may have saved it although its answer never came.
    if (result.kind === 'no_answer') await refresh();
    if (!mounted.current || result.kind === 'cancelled') return;
    if (result.kind === 'popup_blocked') {
      setBlocked(request);
      return;
    }
    onShowAlert({
      open: true,
      title: request.sourceId === undefined ? 'Mailbox not connected' : 'Not signed in',
      description: result.text,
      variant: 'error',
    });
  };

  const signIn = async (request: MicrosoftConnectRequest) => {
    if (running.current || phase !== 'idle') return;
    const abort = new AbortController();
    running.current = abort;
    setBlocked(null);
    setPhase('signing_in');
    const resume = resumeNow();
    try {
      const result = await microsoftOAuthService.connectWithPopup(request, {
        signal: abort.signal,
        onFinishing: () => setPhase('finishing'),
      });
      await onResult(result, request, resume);
    } finally {
      running.current = null;
      setPhase('idle');
    }
  };

  const signInFullPage = async (request: MicrosoftConnectRequest) => {
    if (running.current) return;
    running.current = new AbortController();
    const resume = resumeNow();
    try {
      const result = await microsoftOAuthService.redirectToOAuth(request, resume);
      if (!result.ok) await onResult(result, request, resume);
    } finally {
      running.current = null;
    }
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // A no-op once the code was taken: the server is then already connecting the mailbox.
      running.current?.abort();
    };
  }, []);

  // Finish a full-page sign-in that came back here. Once, also under StrictMode.
  useEffect(() => {
    if (consumed.current) return;
    consumed.current = true;
    void (async () => {
      const back = await microsoftOAuthService.consumePendingRedirectResult();
      if (!back) return;
      await onResult(back.result, back.request, back.resume);
    })().finally(() => setPhase('idle'));
    // Only on mount: the result is there once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signInAgain = (integration: Integration) => signIn({ sourceId: integration.id });

  return (
    <>
      <EmailIntegrationCard
        integrations={integrations}
        onRefresh={onRefresh}
        onShowAlert={onShowAlert}
        provider="microsoft"
        microsoft={{
          canConnect,
          onAdd: () => setShowForm((shown) => !shown),
          onSignInAgain: signInAgain,
          onPause: (integration) =>
            setPauseTarget({
              id: integration.id,
              name: sourceAddressLabel(integration),
              type: 'email',
            }),
          rowExtra: (integration) => (
            <GmailRowCount
              integration={integration}
              open={reviewId === integration.id}
              autoStart={reviewId === integration.id && autoStartId === integration.id}
              onOpen={() => showReview(integration.id)}
              onClose={() => showReview(null)}
              onRefresh={onRefresh}
              onShowAlert={onShowAlert}
              onReconnect={() => signInAgain(integration)}
              renderReview={(review) => (
                <MicrosoftCountReview integration={integration} {...review} />
              )}
            />
          ),
          panel: (
            <>
              {phase !== 'idle' && (
                <div
                  role="status"
                  className="flex flex-wrap gap-3 items-center p-4 rounded-lg border bg-muted/40"
                >
                  <Spinner size={20} className="text-muted-foreground" />
                  <p className="flex-1 min-w-48 text-sm">{PHASE_TEXT[phase]}</p>
                  {phase === 'signing_in' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => running.current?.abort()}
                    >
                      Cancel sign-in
                    </Button>
                  )}
                </div>
              )}
              {blocked && (
                <Alert variant="warning" className="p-3 space-y-2 text-sm">
                  <p className="font-medium">Your browser blocked the Microsoft window.</p>
                  <p>{getPopupUnblockInstructions(detectBrowser())}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => void signIn(blocked)}>
                      Try again
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void signInFullPage(blocked)}
                    >
                      Continue without a pop-up
                    </Button>
                  </div>
                  <p className="text-xs">Without a pop-up, this whole page goes to Microsoft.</p>
                </Alert>
              )}
              {showForm && canConnect && (
                <MicrosoftForm
                  isKnowledgeBase={isKnowledgeBase}
                  bulkImportDays={bulkImportDays}
                  busy={phase !== 'idle'}
                  departments={departments}
                  onKnowledgeBaseChange={setIsKnowledgeBase}
                  onDaysChange={setBulkImportDays}
                  onConnect={() =>
                    void signIn({
                      bulkImportDays,
                      startPaused: true,
                      ...(isKnowledgeBase ? { isKnowledgeBase: true as const } : {}),
                    })
                  }
                  onCancel={() => setShowForm(false)}
                />
              )}
            </>
          ),
        }}
      />
      <PauseSyncDialog
        target={pauseTarget}
        onClose={() => setPauseTarget(null)}
        onPaused={onRefresh}
        onShowAlert={onShowAlert}
      />
    </>
  );
};
