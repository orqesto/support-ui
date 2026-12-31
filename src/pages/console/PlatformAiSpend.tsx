import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Coins } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { ConsoleLoading } from '@/components/console/ConsoleLoading';
import { ConsolePageHeader } from '@/components/console/ConsolePageHeader';
import {
  managedAiUsageService,
  type ManagedAiOrgUsage,
  type ManagedAiTier,
  type ManagedAiTierStat,
} from '@/services/managedAiUsage.service';
import { useBudgetState } from '@/features/subscription';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { nextUtcMidnight } from '@/lib/utcClock';
import { AlliancePoolsCard } from './AlliancePoolsCard';
import { MonthlyLimitsCard } from './MonthlyLimitsCard';
import { PlatformBudgets } from './PlatformBudgets';
import { TokenLimitRulesCard } from './TokenLimitRulesCard';
import { TokenLimitsCard } from './TokenLimitsCard';
import { KB_MIN_TOKENS_PER_DAY } from './tokenLimits.helpers';
import { WorkspaceLimitCell, WorkspaceTokenLimitsDialog } from './WorkspaceTokenLimits';
import { settingsPathText } from '@/lib/settingsMap';

const RANGES = [7, 30, 90] as const;

/**
 * ⛔ `other` was labelled "Unpriced", and that stopped being true when pricing moved from
 * per-tier rates to per-model list prices: `other` means "not one of the CURRENT tier
 * models" (a since-changed tier model, a historical row), and such a model is often
 * priced perfectly well. Keeping the old label would have shown 9,667,902 tokens under a
 * heading claiming they cost nothing knowable, next to a tile that had just priced them.
 * Unpriced is now its own, real figure — on the cost tile and in the by-model table.
 */
const TIER_LABEL: Record<ManagedAiTier, string> = {
  default: 'Cheap',
  strong: 'Strong',
  vision: 'Vision',
  other: 'Other models',
};

const formatTokens = (tokens: number): string => tokens.toLocaleString();

/** A token count the backend may not have sent: absent is unknown, never 0. */
const knownTokens = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const addKnown = (left: number | null, right: number | null): number | null =>
  left === null || right === null ? null : left + right;

/** Input (prompt) / output (completion) tokens, or a dash when either is unknown. */
const formatInOut = (prompt: number | null, completion: number | null): string =>
  prompt === null || completion === null
    ? '—'
    : `${formatTokens(prompt)} / ${formatTokens(completion)}`;

/** A workspace's prompt/completion summed over its tiers; unknown if any tier lacks them. */
const orgInOut = (org: ManagedAiOrgUsage): string =>
  org.byTier.length === 0
    ? '—'
    : formatInOut(
        org.byTier.reduce<number | null>(
          (sum, tier) => addKnown(sum, knownTokens(tier.promptTokens)),
          0
        ),
        org.byTier.reduce<number | null>(
          (sum, tier) => addKnown(sum, knownTokens(tier.completionTokens)),
          0
        )
      );

/**
 * Cost, or an honest dash. Null is "nobody told us the price", never zero — showing 0.00
 * against an unpriced model reads as "this cost nothing".
 */
const formatCost = (cost: number | null): string =>
  cost === null
    ? '—'
    : // A real cost that rounds to 0.00 reads as free, which is the same lie as pricing an
      // unpriced model at zero. Anything above nothing but below a cent says so.
      // The currency is spelled out: this page shows dollars AND euros, so a bare `2.25`
      // in a column headed "Estimated cost" is genuinely ambiguous.
      cost > 0 && cost < 0.005
      ? '< $0.01'
      : `$${cost.toFixed(2)}`;

/** `$1,234.56`. Cents are kept: a small workspace's month is a sub-dollar figure. */
const formatUsd = (usd: number): string =>
  `$${usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatEur = (eur: number): string =>
  `€${eur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const sumCost = (tiers: ManagedAiTierStat[]): number | null => {
  const priced = tiers.filter((tier) => tier.costEstimate !== null);
  if (priced.length === 0) return null;
  return priced.reduce((total, tier) => total + (tier.costEstimate ?? 0), 0);
};

const tokensFor = (org: ManagedAiOrgUsage, tier: ManagedAiTier): number =>
  org.byTier.find((entry) => entry.tier === tier)?.totalTokens ?? 0;

/** `2026-09` → `September 2026`. Returns the raw value if it is not a month key. */
const formatMonth = (month: string): string => {
  const [year, monthIndex] = month.split('-').map(Number);
  if (!year || !monthIndex) return month;
  return new Date(Date.UTC(year, monthIndex - 1, 1)).toLocaleString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
};

/** First day of a `YYYY-MM` key, UTC — the instant the cap counter last reset. */
const monthStart = (month: string): Date => new Date(`${month}-01T00:00:00.000Z`);

/** A cap bar. Amber past 75%, red past 90% — the point is to notice before it bites. */
const CallCap = ({
  calls,
  via,
}: {
  calls: ManagedAiOrgUsage['calls'];
  via?: ManagedAiOrgUsage['via'];
}) => {
  // The monthly cap governs the PLATFORM key; on its own key a workspace has none — that is
  // not "unknown", and saying so would send someone looking for a missing number.
  if (!calls && via === 'own_key')
    return <span className="text-muted-foreground">own key · no cap</span>;
  // Listed only for its limit override: nothing ran in the range, so no cap was read for it.
  if (!calls && via === 'no_usage')
    return <span className="text-muted-foreground">not read · no usage</span>;
  if (!calls) return <span className="text-muted-foreground">unknown</span>;
  const pct = calls.limit > 0 ? Math.min(100, Math.round((calls.used / calls.limit) * 100)) : 0;
  const tone = pct >= 90 ? 'bg-destructive' : pct >= 75 ? 'bg-warning' : 'bg-primary';
  return (
    <div className="flex flex-col gap-1 min-w-[9rem]">
      <span className="text-xs text-muted-foreground">
        {formatTokens(calls.used)} / {formatTokens(calls.limit)} calls
      </span>
      <div className="overflow-hidden w-full h-1.5 rounded-full bg-muted">
        <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

/**
 * Platform console → AI Spend. Who is spending the platform provider key, per workspace.
 *
 * Reads `GET /api/organizations/managed-ai-usage` (requireGlobalAdmin, cross-org). The
 * per-org token endpoint the app already had resolves its org from the SESSION, so from the
 * platform console it answers for the operator's own workspace and reports a confident zero
 * for everyone else — which is why this page exists rather than a filter on that one.
 */
export const PlatformAiSpend = () => {
  const [days, setDays] = useState<number>(30);
  const [limitsFor, setLimitsFor] = useState<number | null>(null);

  const { data, isLoading, isPlaceholderData, error } = useQuery({
    queryKey: ['platform-managed-ai-usage', days],
    queryFn: () => managedAiUsageService.get(days),
    // Switching the range keeps the page (and a limits edit or dialog in progress) on screen
    // instead of unmounting it while the new range loads (FE audit pass 8, LOW).
    placeholderData: keepPreviousData,
    // "Today" is a UTC day: read again just after 00:00 UTC, so yesterday's spend is not shown
    // as today's against the limits (FE audit pass 8, NIT).
    refetchInterval: () =>
      Math.max(1_000, new Date(nextUtcMidnight()).getTime() - Date.now() + 5_000),
    // A once-a-day read, so cheap in the background too: a tab hidden over 00:00 UTC would
    // otherwise show yesterday as today when it is shown again (FE audit pass 9, LOW).
    refetchIntervalInBackground: true,
  });

  const usage = data?.usage;
  /**
   * The old daily/monthly token limits enforce until the AI budgets are switched on (a
   * backend without the budget API, or one before Apply), so until then the admin keeps the
   * controls that raise a cap stopping work. Once the budgets are active they are not shown.
   */
  const budgetState = useBudgetState().data;
  const legacyLimits =
    budgetState !== undefined && (!budgetState.available || !budgetState.state.active);
  // The split limits arrive with a newer backend; an older one keeps the single-ceiling tile.
  // The console's KB minimum (`tokenLimitRules`), the built-in one from an older backend.
  const kbMin = usage?.totals.tokenLimitRules?.kbMinTokensPerDay ?? KB_MIN_TOKENS_PER_DAY;
  const hasBudgets = legacyLimits && Boolean(usage?.totals.tokenBudgets);
  const limitsOrg = usage?.orgs.find((org) => org.organizationId === limitsFor);
  // The open dialog's workspace dropped out of the answer (e.g. listed only for its override while
  // the stored limits are unreadable): the dialog unmounted without onClose, and came back by
  // itself once the workspace was listed again (FE audit pass 19, NIT). It is closed instead.
  const limitsShown = Boolean(hasBudgets && limitsOrg?.tokenBudget && usage?.totals.tokenBudgets);
  useEffect(() => {
    if (limitsFor !== null && usage && !limitsShown) setLimitsFor(null);
  }, [limitsFor, usage, limitsShown]);
  const totalTokens = usage?.totals.byTier.reduce((sum, tier) => sum + tier.totalTokens, 0) ?? 0;
  // The all-spend split. `split` is false on an older backend (managed mode only) — every label
  // below keeps that backend's wording then, because it genuinely could not see the rest.
  const split = usage?.totals.ownKeyOrgCount !== undefined;
  const orgCount =
    (usage?.totals.managedOrgCount ?? 0) +
    (usage?.totals.defaultKeyOrgCount ?? 0) +
    (usage?.totals.ownKeyOrgCount ?? 0);
  // Listed only for a token-limit override, with no usage in the range: in none of the counts above.
  const noUsageCount = usage?.orgs.filter((org) => org.via === 'no_usage').length ?? 0;
  const totalRequests = usage?.totals.byTier.reduce((sum, tier) => sum + tier.requests, 0) ?? 0;
  /**
   * The backend now prices per MODEL and reports the rollup, because a per-tier rate
   * could not price the `other` tier at all — which on this platform was 9,667,902 of
   * kangtao's 40,787,419 tokens. `cost` is optional so an older backend still renders:
   * fall back to summing the per-tier estimates, exactly as this page did before.
   */
  const cost = usage?.totals.cost;
  /**
   * Every model in the window, platform-wide. Without this the console could report
   * "Unpriced 9,667,902" and offer no way to find out what those tokens were — the
   * controller had grouped by model all along and thrown the name away.
   */
  const models = Object.values(
    (usage?.orgs ?? []).reduce<
      Record<
        string,
        {
          model: string;
          totalTokens: number;
          promptTokens: number | null;
          completionTokens: number | null;
          requests: number;
          costUsd: number | null;
          priced: boolean;
          unpricedTokens: number;
        }
      >
    >((acc, org) => {
      for (const row of org.byModel ?? []) {
        const entry = (acc[row.model] ??= {
          model: row.model,
          totalTokens: 0,
          promptTokens: 0,
          completionTokens: 0,
          requests: 0,
          costUsd: null,
          priced: false,
          unpricedTokens: 0,
        });
        entry.totalTokens += row.totalTokens;
        entry.promptTokens = addKnown(entry.promptTokens, knownTokens(row.promptTokens));
        entry.completionTokens = addKnown(
          entry.completionTokens,
          knownTokens(row.completionTokens)
        );
        entry.requests += row.requests;
        entry.unpricedTokens += row.unpricedTokens ?? (row.costUsd === null ? row.totalTokens : 0);
        if (row.costUsd !== null) {
          entry.costUsd = (entry.costUsd ?? 0) + row.costUsd;
          entry.priced = true;
        }
      }
      return acc;
    }, {})
  ).sort((left, right) => right.totalTokens - left.totalTokens);

  /**
   * Where the money figure came from — because the caption used to assert "list prices"
   * unconditionally.
   *
   * ⛔ That was wrong in two states. An operator who set `PLATFORM_AI_*_COST_PER_1K` gets
   * THEIR rates (the backend prefers them over the built-in table), and a backend that
   * predates per-model pricing has no list prices at all — in both cases the page was
   * about to stamp a date and the words "list prices" onto somebody else's number. Same
   * defect as the "Unpriced" column label, one caption over.
   */
  const rateSources = new Set(
    (usage?.orgs ?? []).flatMap((org) =>
      (org.byModel ?? []).filter((row) => row.rateSource !== null).map((row) => row.rateSource)
    )
  );
  // Every source that actually priced something, named — a workspace's own rates included, so
  // a figure built from them is never captioned as the platform's rates or a dated list price.
  const pricedFromParts = [
    rateSources.has('operator') && 'your configured rates',
    rateSources.has('provider') && 'workspace rates',
    cost &&
      (rateSources.has('list') || rateSources.size === 0) &&
      `list prices as of ${cost.pricesAsOf}`,
  ].filter((part): part is string => typeof part === 'string');
  const pricedFrom = !cost
    ? 'configured rates' // pre-#697 backend: env tier rates were the only source there was
    : pricedFromParts.join(' + ');
  const unreadableRateOrgs = cost?.providerRatesUnreadableOrgIds ?? [];
  const totalCost = cost ? cost.usd : usage ? sumCost(usage.totals.byTier) : null;
  const unpricedCalls = cost?.unpricedCalls;
  const unpricedTokens =
    cost?.unpricedTokens ??
    usage?.totals.byTier
      .filter((tier) => tier.costEstimate === null)
      .reduce((sum, tier) => sum + tier.totalTokens, 0) ??
    0;

  /**
   * The cap column is on a different clock from every column beside it: tokens answer the
   * `days` selector above, the cap is a calendar-month counter that resets on the 1st.
   * Undefined against an API that predates the field — the column then renders exactly as
   * it always did rather than claiming a window it does not know.
   */
  const capMonth = usage?.orgs.find((org) => org.calls?.month)?.calls?.month;
  /**
   * Only worth saying when the two windows genuinely disagree. On 2026-09-02 with a 30-day
   * range they did: 21M tokens burned on 08-28 sat beside `0 / 96,000 calls`, both correct,
   * together reading as "nothing is being spent".
   */
  const capWindowIsShorter = Boolean(
    capMonth && data?.meta.from && new Date(data.meta.from) < monthStart(capMonth)
  );

  return (
    <div className="flex flex-col gap-4 h-full min-h-0">
      <ConsolePageHeader
        title="AI Spend"
        description="AI token spend by workspace, split by the key that paid: the platform key (managed workspaces, or own AI settings holding the platform key) or the workspace's own key."
      />

      <div className="flex gap-2 items-center">
        {RANGES.map((range) => (
          <Button
            key={range}
            variant={range === days ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setDays(range)}
          >
            {range} days
          </Button>
        ))}
        {data?.meta.from && (
          <span className="ml-2 text-xs text-muted-foreground">
            since <span className="font-mono">{new Date(data.meta.from).toLocaleDateString()}</span>
          </span>
        )}
      </div>

      {error && (
        <Alert variant="danger">{getApiErrorMessage(error) ?? 'Could not load AI spend.'}</Alert>
      )}

      {isLoading && <ConsoleLoading />}
      {isPlaceholderData && (
        <p className="text-xs text-muted-foreground">Loading the last {days} days…</p>
      )}

      {usage && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="flex flex-col gap-1 p-4">
                <span className="text-xs text-muted-foreground">Tokens</span>
                <span className="font-mono text-2xl font-semibold">
                  {formatTokens(totalTokens)}
                </span>
                {split && (
                  <span
                    className="text-xs text-muted-foreground"
                    title="Usage is tagged with the key that paid from this release on. Before it, a workspace whose own AI settings held the platform key is counted as own key."
                  >
                    {formatTokens(usage.totals.platformKeyTokens ?? 0)} on the platform key ·{' '}
                    {formatTokens(usage.totals.ownKeyTokens ?? 0)} on own keys
                  </span>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex flex-col gap-1 p-4">
                <span className="text-xs text-muted-foreground">Calls</span>
                <span className="font-mono text-2xl font-semibold">
                  {formatTokens(totalRequests)}
                </span>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex flex-col gap-1 p-4">
                <span className="text-xs text-muted-foreground">Estimated cost</span>
                <span className="text-2xl font-semibold">
                  {totalCost === null ? '—' : `≈ ${formatUsd(totalCost)}`}
                </span>
                {/* The euro figure is secondary on purpose: vendors publish and bill in
                    USD, so the dollar number is the one that can be checked against an
                    invoice. The rate is always shown beside it — a bare euro total reads
                    more precise than a converted estimate is. */}
                {totalCost !== null && cost?.eur !== null && cost?.eur !== undefined && (
                  <span className="text-xs text-muted-foreground">
                    ≈ {formatEur(cost.eur)} · at {cost.usdToEur} USD/EUR
                    {cost.usdToEurIsDefault && ' (default)'}
                  </span>
                )}
                {totalCost === null ? (
                  <span className="text-xs text-muted-foreground">
                    no rate matched any model in this window
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {/* Coverage, always — a total with an unstated hole in it is worse
                        than the dash this replaced. */}
                    {unpricedTokens > 0
                      ? `${pricedFrom} · excludes ${formatTokens(unpricedTokens)} unpriced tokens`
                      : `${pricedFrom} · all tokens priced`}
                  </span>
                )}
                {unreadableRateOrgs.length > 0 && (
                  <span className="text-xs text-warning">
                    {unreadableRateOrgs.length === 1
                      ? "1 workspace's own rates could not be read — list prices used for it"
                      : `${unreadableRateOrgs.length} workspaces' own rates could not be read — list prices used for them`}
                  </span>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex flex-col gap-1 p-4">
                <span className="text-xs text-muted-foreground">
                  {split ? 'Workspaces' : 'Managed workspaces'}
                </span>
                <span className="text-2xl font-semibold">{orgCount}</span>
                {split && (
                  <span className="text-xs text-muted-foreground">
                    {usage.totals.managedOrgCount} managed · {usage.totals.defaultKeyOrgCount ?? 0}{' '}
                    platform key via settings · {usage.totals.ownKeyOrgCount} own key
                    {noUsageCount > 0 && ` · ${noUsageCount} listed for a limit, no usage`}
                  </span>
                )}
              </CardContent>
            </Card>
          </div>

          {unpricedCalls && unpricedCalls.calls > 0 && (
            <Alert variant="warning">
              <p data-testid="unpriced-models-warning" className="text-sm">
                {unpricedCalls.calls.toLocaleString()} call{unpricedCalls.calls === 1 ? '' : 's'}{' '}
                used a model with no price set (models:{' '}
                {unpricedCalls.models
                  .map((entry) => `${entry.model} (${entry.calls.toLocaleString()})`)
                  .join(', ')}
                ). {unpricedCalls.calls === 1 ? 'It is' : 'They are'} counted at the highest known
                rate until a price is set, so spend may be over-counted.
              </p>
            </Alert>
          )}

          <Card className="flex overflow-hidden flex-col shrink-0">
            <CardContent padding="none" className="flex overflow-x-auto flex-col">
              {orgCount === 0 ? (
                <p className="flex flex-1 gap-2 justify-center items-center py-8 text-sm text-center text-muted-foreground">
                  <Coins className="w-4 h-4" />
                  {split
                    ? 'No AI spend in this window, on any key.'
                    : 'No workspace is in managed mode, so nothing bills to the platform key.'}
                </p>
              ) : totalTokens === 0 ? (
                <p className="flex flex-1 justify-center items-center py-8 text-sm text-center text-muted-foreground">
                  {orgCount} {split ? 'workspace' : 'managed workspace'}
                  {orgCount === 1 ? '' : 's'}, and no AI spend in this window.
                </p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-muted/50">
                    <tr className="text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Workspace</th>
                      <th className="px-3 py-2 font-medium text-right">Tokens</th>
                      <th className="px-3 py-2 font-medium text-right">Share</th>
                      <th className="px-3 py-2 font-medium text-right">In / Out</th>
                      {(['default', 'strong', 'vision', 'other'] as ManagedAiTier[]).map((tier) => (
                        <th key={tier} className="px-3 py-2 font-medium text-right">
                          {TIER_LABEL[tier]}
                        </th>
                      ))}
                      {hasBudgets && (
                        <th className="px-3 py-2 font-medium">Token limits · today / month</th>
                      )}
                      <th className="px-3 py-2 font-medium">
                        {/* Before Apply the plan's monthly AI-call cap still refuses work; after
                            it the calls are a count only, never a limit. */}
                        {legacyLimits ? 'AI calls / month (plan)' : 'AI calls (count)'}
                        {capMonth && (
                          <span className="ml-1 font-normal text-muted-foreground">
                            · {formatMonth(capMonth)}
                          </span>
                        )}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.orgs.map((org) => (
                      <tr key={org.organizationId} className="border-t border-border">
                        <td className="px-3 py-2">
                          <span className="font-medium text-foreground">{org.name}</span>
                          <span className="ml-2 text-xs text-muted-foreground">
                            #{org.organizationId}
                          </span>
                          {(org.via === 'default_key' ||
                            org.via === 'own_key' ||
                            org.via === 'no_usage') && (
                            <span
                              title={
                                org.via === 'no_usage'
                                  ? 'Listed for its own daily token limits — no AI usage in this range, so no key paid for anything.'
                                  : org.via === 'own_key'
                                    ? "Ran on the workspace's own AI key — not billed to the platform key."
                                    : 'Not in managed mode: its own AI settings hold the platform key, so this spend bills the platform. Counted from the release that started recording it.'
                              }
                              className="ml-2 rounded px-1 py-0.5 text-[10px] font-semibold uppercase tracking-[0.09em] bg-muted text-muted-foreground"
                            >
                              {org.via === 'no_usage'
                                ? 'no usage'
                                : org.via === 'own_key'
                                  ? 'own key'
                                  : 'platform key via settings'}
                            </span>
                          )}
                        </td>
                        <td className="font-mono px-3 py-2 text-right">
                          {formatTokens(org.totalTokens)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                          {totalTokens > 0
                            ? `${Math.round((org.totalTokens / totalTokens) * 100)}%`
                            : '—'}
                        </td>
                        <td className="font-mono px-3 py-2 text-right text-muted-foreground">
                          {orgInOut(org)}
                        </td>
                        {(['default', 'strong', 'vision', 'other'] as ManagedAiTier[]).map(
                          (tier) => (
                            <td
                              key={tier}
                              className="font-mono px-3 py-2 text-right text-muted-foreground"
                            >
                              {formatTokens(tokensFor(org, tier))}
                            </td>
                          )
                        )}
                        {hasBudgets && (
                          <td className="px-3 py-2">
                            {org.tokenBudget && (
                              <WorkspaceLimitCell
                                budget={org.tokenBudget}
                                settingsUnreadable={
                                  usage.totals.tokenBudgets?.settingsLookupFailed === true
                                }
                                capsUnreadable={usage.totals.tokenCaps?.lookupFailed === true}
                                onOpen={() => setLimitsFor(org.organizationId)}
                                nearShare={usage.totals.tokenLimitRules?.nearLimitShare}
                              />
                            )}
                          </td>
                        )}
                        <td className="px-3 py-2">
                          <CallCap calls={org.calls} via={org.via} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
            {capWindowIsShorter && capMonth && (
              <p className="px-3 py-2 text-xs border-t text-muted-foreground border-border">
                The AI-calls column counts {formatMonth(capMonth)} only — it resets on the 1st and
                does not follow the range above, so a workspace can show heavy token spend beside a
                nearly untouched cap.
              </p>
            )}
          </Card>

          {models.length > 0 && (
            <Card>
              <CardContent padding="none">
                <p className="px-3 py-2 text-xs border-b text-muted-foreground border-border">
                  By model · what the tier columns above are made of. A model with no published rate
                  is flagged here with its tokens; the AI budgets count it at the highest known
                  rate, so it is never free. Platform-key usage takes the tier rates under Platform
                  defaults; a workspace&apos;s own-key usage takes the cost rates on its AI provider
                  ({settingsPathText('integrations', 'ai-providers')}).
                </p>
                <table className="w-full text-sm">
                  <thead className="bg-muted/50">
                    <tr className="text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Model</th>
                      <th className="px-3 py-2 font-medium text-right">Tokens</th>
                      <th className="px-3 py-2 font-medium text-right">In / Out</th>
                      <th className="px-3 py-2 font-medium text-right">Calls</th>
                      {/* Named apart from the tile above it, which carries both
                          currencies: this column is USD only. */}
                      <th className="px-3 py-2 font-medium text-right">Estimated cost (USD)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {models.map((row) => (
                      <tr key={row.model} className="border-t border-border">
                        <td className="px-3 py-2 font-medium text-foreground">
                          {row.model}
                          {!row.priced ? (
                            <span className="ml-2 text-xs font-normal text-muted-foreground">
                              no published rate
                            </span>
                          ) : (
                            // A PRICED model can still carry tokens nothing charged for: a
                            // list price reaches prompt+completion only, and a provider may
                            // report a larger total. Without this the tile could exclude
                            // tokens no row in this table admitted to.
                            row.unpricedTokens > 0 && (
                              <span className="ml-2 text-xs font-normal text-muted-foreground">
                                {formatTokens(row.unpricedTokens)} tokens unpriced
                              </span>
                            )
                          )}
                        </td>
                        <td className="font-mono px-3 py-2 text-right">
                          {formatTokens(row.totalTokens)}
                        </td>
                        <td className="font-mono px-3 py-2 text-right text-muted-foreground">
                          {formatInOut(row.promptTokens, row.completionTokens)}
                        </td>
                        <td className="font-mono px-3 py-2 text-right text-muted-foreground">
                          {formatTokens(row.requests)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {row.priced ? `≈ ${formatCost(row.costUsd)}` : formatCost(null)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
        </>
      )}
      {limitsShown && limitsOrg?.tokenBudget && usage?.totals.tokenBudgets && (
        <WorkspaceTokenLimitsDialog
          key={limitsOrg.organizationId}
          organizationId={limitsOrg.organizationId}
          name={limitsOrg.name}
          budget={limitsOrg.tokenBudget}
          caps={usage.totals.tokenCaps}
          kbMin={kbMin}
          budgets={usage.totals.tokenBudgets}
          // Only THIS workspace's dialog: a save that finishes after it was closed must not close
          // another workspace's dialog opened since (FE audit pass 8, LOW).
          onClose={() =>
            setLimitsFor((current) => (current === limitsOrg.organizationId ? null : current))
          }
        />
      )}
      {/* The AI budgets (per billing period): groups, the switch-over, requests, settings. */}
      <PlatformBudgets />
      {legacyLimits && usage && (
        <section aria-labelledby="legacy-limits-title" className="flex flex-col gap-4">
          <h2 id="legacy-limits-title" className="font-display text-lg font-semibold">
            Current limits (until you switch to budgets)
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {usage.totals.tokenBudgets ? (
              <TokenLimitsCard budgets={usage.totals.tokenBudgets} kbMin={kbMin} />
            ) : (
              <Card>
                <CardContent className="flex flex-col gap-1 p-4">
                  <span className="text-xs text-muted-foreground">Daily token ceiling</span>
                  {/* A cap nobody can see is not meaningfully different from no cap: the
                    2026-08-28 burn spent 20.8M tokens while the CALL ceiling read 8% used. */}
                  <span className="text-2xl font-semibold">
                    {usage.totals.tokenCeilingPerOrgPerDay === undefined
                      ? '—'
                      : usage.totals.tokenCeilingPerOrgPerDay === 0
                        ? 'none'
                        : formatTokens(usage.totals.tokenCeilingPerOrgPerDay)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {usage.totals.tokenCeilingPerOrgPerDay === undefined
                      ? 'this backend does not report one'
                      : usage.totals.tokenCeilingPerOrgPerDay === 0
                        ? 'the budget is switched off, per workspace per day'
                        : usage.totals.tokenCeilingIsDefault
                          ? 'per workspace per day — platform default, not configured'
                          : 'per workspace per day — configured'}
                  </span>
                </CardContent>
              </Card>
            )}
          </div>
          {/* Wave 2: monthly + alliance limits and the thresholds — only from a backend that sends
              them (an older one omits both blocks). */}
          {(usage.totals.tokenCaps || usage.totals.tokenLimitRules) && (
            <div className="grid gap-4 lg:grid-cols-3">
              {usage.totals.tokenCaps && (
                <>
                  <MonthlyLimitsCard
                    caps={usage.totals.tokenCaps}
                    kbMin={kbMin}
                    dailyLimits={
                      usage.totals.tokenBudgets && {
                        kb: usage.totals.tokenBudgets.kb.limit,
                        regular: usage.totals.tokenBudgets.regular.limit,
                      }
                    }
                  />
                  <AlliancePoolsCard caps={usage.totals.tokenCaps} kbMin={kbMin} />
                </>
              )}
              {usage.totals.tokenLimitRules && (
                <TokenLimitRulesCard rules={usage.totals.tokenLimitRules} />
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
