import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  historicalRangeOptions,
  searchQueryOptions,
} from '@/features/settings/components/integrations/GmailForm';
import type { AlertState } from '@/features/settings/components/integrations/types';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Spinner } from '@/components/ui/Spinner';
import {
  formatInOdly,
  kbHistoryNote,
  MissingSamples,
} from '@/features/settings/components/integrations/MailboxReconciliation';
import { apiErrorMessage } from '@/lib/apiError';
import { logger } from '@/lib/logger';
import { pausedSourceState } from '@/lib/pausedSourceState';
import {
  CANCEL_COUNT,
  CountPollStopped,
  countProgressText,
  type CountProgress,
} from '@/services/countJobApi';
import {
  integrationsService,
  type GmailCountResult,
  type Integration,
} from '@/services/integrations.service';
import { sourceAddressLabel } from '@/services/sourceAddressLabel';
import { Label } from '@/components/ui/Label';
import { DateRangePicker, type DateRangeValue } from '@/components/ui/DateRangePicker';
import { importRangeDays, importRangePatch, importRangeValue } from '@/lib/importRange';

/**
 * "Check Messages Count" for Gmail — the twin of IMAP's button in `EmailForm`.
 *
 * IMAP can count from an unsaved form because the password is typed there. Gmail has no
 * credentials until Google sign-in finishes, so the connect flow saves the new source PAUSED
 * (`startPaused`) and lands here: see the number, adjust the filter or range, then Start sync.
 *
 * Petro, 2026-09-16: `orders@militech.info` connected as a KB source on "Last 7 Days" and
 * listed 25,000 messages before anyone saw a number. This panel exists so that number comes
 * first.
 *
 * ⛔ A count shown against settings that have since changed is a lie about a different query,
 * so changing a setting clears it until it is checked again.
 */
export type GmailCountReviewSource = {
  id: number;
  email: string;
  enabled: boolean;
  isKnowledgeBase: boolean;
  searchQuery: string;
  bulkImportDays: number;
  /** A stored import start day (YYYY-MM-DD); wins over bulkImportDays. */
  bulkImportSince?: string | null;
};

type Props = {
  source: GmailCountReviewSource;
  onStarted: () => Promise<void> | void;
  onClose: () => void;
  onShowAlert: (alert: AlertState) => void;
  /** Google rejected the stored sign-in: offer the card's "Reconnect Google Account" right here. */
  onReconnect?: () => void | Promise<void>;
  /** A source new from this connect: a small non-KB mailbox starts syncing by itself. */
  autoStart?: boolean;
};

/** The most messages a new mailbox may hold to start syncing without a click (owner, 11-23). */
export const AUTO_START_MAX_MESSAGES = 5000;

/**
 * Whether the first count of a just-connected mailbox starts the sync by itself. Only the first,
 * automatic count, on the settings it was connected with; never a knowledge-base source (its
 * history is mined, billed AI usage), never a count that is partial or refused. An empty mailbox
 * starts too: new mail must still flow.
 */
export const shouldAutoStart = ({
  count,
  capped,
  signInRejected,
  isKnowledgeBase,
  firstAutomaticCount,
  settingsChanged,
}: {
  count: number;
  capped: boolean;
  signInRejected: boolean;
  isKnowledgeBase: boolean;
  firstAutomaticCount: boolean;
  settingsChanged: boolean;
}): boolean =>
  firstAutomaticCount &&
  !settingsChanged &&
  !isKnowledgeBase &&
  !capped &&
  !signInRejected &&
  count >= 0 &&
  count <= AUTO_START_MAX_MESSAGES;

/** The server's code for "Google rejected this mailbox's stored sign-in — reconnect it". */
const SIGN_IN_REJECTED = 'MAILBOX_SIGN_IN';
const errorCode = (err: unknown): string | undefined => {
  const code = (err as { data?: { code?: unknown } } | null | undefined)?.data?.code;
  return typeof code === 'string' ? code : undefined;
};

type CountResult = { count: number; capped: boolean };

export const formatGmailCount = ({ count, capped }: CountResult): string => {
  const shown = count.toLocaleString('en-US');
  // "At least", not "more than": the listing stopped because Google offered another page,
  // which is not proof that page holds a message.
  if (capped) return `At least ${shown} messages match`;
  return `Found ${shown} message${count === 1 ? '' : 's'} matching your criteria`;
};

/**
 * Why some of `missing` may not be missing. The general reason is ALWAYS said — the check can
 * stop for the time limit, Gmail's limits or the per-run cap — and the unchecked count is added
 * to it, never instead of it. The count is "at least": when the sent-folder listing itself did
 * not finish, candidates it never reached are not in it. ⛔ No "check again to finish": every
 * run restarts from the newest sent messages, so a retry does not reach what this one could not.
 */
export const sentOnlyNote = (unchecked: number | undefined, generalSaid = false): string => {
  // `generalSaid`: the sent-check QUOTA line above already says "some of the missing may be
  // sent messages Odly already holds" — only the count is added, never the same sentence twice.
  const general = generalSaid
    ? ''
    : 'The check for sent copies did not finish, so some of the missing may be sent messages Odly already holds.';
  if (!unchecked || unchecked <= 0) return general;
  return `${general ? `${general} ` : ''}At least ${unchecked.toLocaleString('en-US')} sent message${unchecked === 1 ? ' was' : 's were'} not checked and ${unchecked === 1 ? 'is' : 'are'} counted as missing.`;
};

/**
 * Why the listing is partial — only the size cap is helped by narrowing the range. An older
 * backend sends no reason; a cap there was the size cap, so it keeps that sentence.
 */
export const cappedReason = (cappedBy: GmailCountResult['cappedBy'], count: number): string => {
  const shown = count.toLocaleString('en-US');
  switch (cappedBy) {
    case 'time':
      return `Counting stopped on the time limit after ${shown} messages; the mailbox may hold more.`;
    case 'quota':
      return `Gmail refused further requests (quota) after ${shown} messages; the mailbox may hold more.`;
    case 'error':
      return `Gmail failed on a later page after ${shown} messages; the mailbox may hold more.`;
    default:
      return `Counting stops at ${shown} messages, the most one count lists. Narrow the range to count the rest.`;
  }
};

/**
 * What a quota refusal cost — it depends on WHERE Google refused. The backend sets `quotaHitIn`
 * whenever `quotaHit` is true, and a sent-check refusal always leaves something missing (the
 * message it could not check), so every case here is one the backend can produce.
 */
export const quotaNote = (where: 'listing' | 'sentCheck' | 'samples' | 'kbHistory'): string => {
  switch (where) {
    case 'listing':
      return 'Gmail refused requests (quota) while listing — fewer messages were compared, and no sent-copy check or examples were run.';
    case 'sentCheck':
      return 'Gmail refused requests (quota) during the sent-copy check — some of the missing may be sent messages Odly already holds, and no examples could be fetched.';
    case 'samples':
      return 'Gmail refused requests (quota) while fetching examples — the counts are unaffected, but some examples are missing.';
    case 'kbHistory':
      return 'Gmail refused requests (quota) while counting the knowledge-base history — the total is unaffected, but how much of it will be mined is not known.';
  }
};

/**
 * A comparison the time limit cut short — separate from the LISTING (`capped` says nothing
 * about it): count = inOdly + missing + unverifiable + notCompared.
 */
export const notComparedNote = (result: GmailCountResult): string => {
  const notCompared = result.notCompared ?? 0;
  const compared = result.compared ?? result.count - notCompared;
  const fmtN = (value: number) => value.toLocaleString('en-US');
  return `${fmtN(compared)} of ${fmtN(result.count)} listed messages were compared; ${fmtN(notCompared)} ${notCompared === 1 ? 'was' : 'were'} not compared before the time limit — neither in Odly nor missing.`;
};

export const GmailCountReview = ({
  source,
  onStarted,
  onClose,
  onShowAlert,
  onReconnect,
  autoStart = false,
}: Props) => {
  const [searchQuery, setSearchQuery] = useState(source.searchQuery);
  const [range, setRange] = useState<DateRangeValue>(() => importRangeValue(source, 30));
  // The count endpoint takes days: a since day is sent as the days the import will reach back.
  const bulkImportDays = importRangeDays(range);
  const [result, setResult] = useState<GmailCountResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signInRejected, setSignInRejected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState<CountProgress | null>(null);
  const [starting, setStarting] = useState(false);
  /** The count being followed. Closing the panel stops following it, not the count. */
  const following = useRef<AbortController | null>(null);
  // Auto-start: only the FIRST, automatic count may start the sync. A changed filter or range, an
  // explicit "Check Messages Count" or a reconnect make every later count a manual one.
  const [firstAutomaticCount, setFirstAutomaticCount] = useState(true);
  const [autoStarted, setAutoStarted] = useState(false);
  const autoStartedRef = useRef(false);

  useEffect(() => () => following.current?.abort(), []);

  const check = async (settings: { searchQuery: string; bulkImportDays: number }) => {
    const follow = new AbortController();
    following.current = follow;
    setChecking(true);
    setProgress(null);
    setError(null);
    setSignInRejected(false);
    setResult(null);
    try {
      const data = await integrationsService.countGmailMessages(
        source.id,
        { ...settings, isKnowledgeBase: source.isKnowledgeBase },
        { onProgress: setProgress, signal: follow.signal }
      );
      setResult(data);
    } catch (err) {
      if (err instanceof CountPollStopped) return;
      setError(apiErrorMessage(err, 'Could not count messages in this mailbox'));
      setSignInRejected(errorCode(err) === SIGN_IN_REJECTED);
    } finally {
      if (following.current === follow) {
        following.current = null;
        setChecking(false);
      }
    }
  };

  /** Reconnect, then count again: the old refusal described the old sign-in. */
  const reconnect = async () => {
    if (!onReconnect || reconnecting) return;
    setReconnecting(true);
    setFirstAutomaticCount(false);
    try {
      await onReconnect();
    } finally {
      setReconnecting(false);
    }
    void check({ searchQuery, bulkImportDays });
  };

  /** A changed setting asks a different question: the running count is cancelled. */
  const dropCount = () => {
    setFirstAutomaticCount(false);
    following.current?.abort(CANCEL_COUNT);
    following.current = null;
    setChecking(false);
    setResult(null);
  };

  // A paused source was just connected to be counted — do it without a second click.
  useEffect(() => {
    if (!source.enabled) void check({ searchQuery, bulkImportDays });
    // Once per opened source; later checks are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.id]);

  const changeQuery = (value: string) => {
    setSearchQuery(value);
    dropCount();
  };
  const changeRange = (value: DateRangeValue) => {
    setRange(value);
    dropCount();
  };

  const startSync = async () => {
    setStarting(true);
    try {
      await integrationsService.update(source.id, {
        type: 'gmail',
        enabled: true,
        config: { gmail: { searchQuery, ...importRangePatch(range) } },
      });
    } catch (err) {
      onShowAlert({
        open: true,
        title: 'Could not start sync',
        description: apiErrorMessage(err, 'Failed to start syncing this mailbox'),
        variant: 'error',
      });
      setStarting(false);
      return;
    }
    // The sync IS started from here on. A failed re-read of the list afterwards used to land in
    // the catch above and say "Could not start sync" for a mailbox that was syncing.
    let listRead = true;
    try {
      await onStarted();
    } catch (err) {
      listRead = false;
      logger.warn('Sync started; the source list could not be re-read', err);
    }
    onShowAlert({
      open: true,
      title: 'Sync started',
      description: listRead
        ? `${source.email} will start importing on the next poll.`
        : `${source.email} will start importing on the next poll. The list could not be refreshed just now; it is read again in a few seconds.`,
      variant: 'success',
    });
    setStarting(false);
  };

  const qualifies = (counted: GmailCountResult): boolean =>
    shouldAutoStart({
      count: counted.count,
      capped: counted.capped,
      signInRejected,
      isKnowledgeBase: source.isKnowledgeBase,
      firstAutomaticCount,
      settingsChanged:
        searchQuery !== source.searchQuery ||
        bulkImportDays !== importRangeDays(importRangeValue(source, 30)),
    });

  // A just-connected small mailbox starts by itself after its first count — once.
  useEffect(() => {
    if (!autoStart || source.enabled || !result || autoStartedRef.current) return;
    if (!qualifies(result)) return;
    autoStartedRef.current = true;
    setAutoStarted(true);
    void startSync();
    // Decided on the count's arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const promiseAutoStart =
    autoStart &&
    !source.enabled &&
    !source.isKnowledgeBase &&
    firstAutomaticCount &&
    !autoStarted &&
    !error &&
    !(result && !qualifies(result));

  return (
    <div className="p-4 space-y-4 rounded-lg border bg-muted/50">
      <div>
        <h4 className="font-display font-medium">
          {source.enabled ? 'Message count' : 'Review before the first sync'}
        </h4>
        <p className="text-xs text-muted-foreground break-all">
          {source.email}
          {source.enabled
            ? ' — counting only; use Initial Sync Range to change the saved setting.'
            : ' is connected but NOT syncing yet. Nothing is imported until you start it.'}
        </p>
      </div>

      <div className="space-y-3">
        <Select
          label="Email Filter"
          value={searchQuery}
          onChange={changeQuery}
          options={searchQueryOptions}
        />
        <div className="space-y-1">
          <Label>Historical Import Range</Label>
          <div>
            <DateRangePicker
              ariaLabel="Historical Import Range"
              mode="single"
              presets={historicalRangeOptions}
              value={range}
              onChange={changeRange}
            />
          </div>
        </div>
        {/* Once a count is shown, its own history line says what is mined in THIS mailbox's
            state (swept already, no cutoff); a general sentence beside it would contradict it. */}
        {source.isKnowledgeBase && !result?.kbHistory && (
          <p className="text-xs text-muted-foreground">
            Knowledge Base source: mail from before the knowledge-base cutoff is mined for Q&amp;A
            pairs (billed AI usage); later mail is imported as regular work.
          </p>
        )}
      </div>

      {promiseAutoStart && (
        <p className="text-sm font-medium">
          Stay on this page; the sync starts by itself unless the mailbox is large.
        </p>
      )}
      {checking && (
        <div className="space-y-1" role="status">
          <p className="flex gap-2 items-center text-sm">
            <Spinner />
            <span>{countProgressText(progress)}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            Every message in the range is listed and checked against Odly — a big mailbox takes a
            few minutes. You can close this panel: checking the same settings again picks the count
            back up.
          </p>
        </div>
      )}
      {result && (
        <Alert variant="success" className="p-3">
          <p className="text-sm">✅ {formatGmailCount(result)}</p>
          {result.capped && (
            <p className="mt-1 text-xs">{cappedReason(result.cappedBy, result.count)}</p>
          )}
          {result.kbHistory && <p className="mt-1 text-xs">{kbHistoryNote(result.kbHistory)}</p>}
          {/* An older backend returns only the count — show nothing rather than "0". */}
          {typeof result.inOdly === 'number' && typeof result.missing === 'number' && (
            <>
              <p className="mt-2 text-sm">
                {formatInOdly({
                  inOdly: result.inOdly,
                  missing: result.missing,
                  // An older backend does not send it: nothing was set aside.
                  unverifiable: result.unverifiable ?? 0,
                  // "All in Odly" also needs every listed message COMPARED.
                  capped: result.capped || (result.notCompared ?? 0) > 0,
                })}
              </p>
              {result.capped && (
                <p className="mt-1 text-xs">
                  Partial comparison: only the first{' '}
                  {(result.compared ?? result.count).toLocaleString('en-US')} messages Gmail listed
                  (newest first, in practice) were checked against Odly.
                </p>
              )}
              {(result.notCompared ?? 0) > 0 && (
                <p className="mt-1 text-xs">{notComparedNote(result)}</p>
              )}
              {(result.unverifiable ?? 0) > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Can&apos;t verify = messages sent from this mailbox that could not be matched
                  themselves, but Odly holds a reply in the same thread sent within minutes of them
                  — most likely the same message. They are not counted as missing.
                </p>
              )}
              {result.quotaHit && result.quotaHitIn && (
                <p className="mt-1 text-xs">{quotaNote(result.quotaHitIn)}</p>
              )}
              {/* A LISTING refusal means the sent check never ran — its own note would contradict
                  the quota line above, which already says so. */}
              {result.sentOnlyCapped &&
                result.missing > 0 &&
                result.quotaHitIn !== 'listing' &&
                sentOnlyNote(result.sentOnlyUnchecked, result.quotaHitIn === 'sentCheck') && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {sentOnlyNote(result.sentOnlyUnchecked, result.quotaHitIn === 'sentCheck')}
                  </p>
                )}
              <MissingSamples samples={result.missingSamples ?? []} />
            </>
          )}
        </Alert>
      )}
      {error && (
        <Alert variant="danger" className="p-3 space-y-2">
          <p className="text-sm">{error}</p>
          {signInRejected && onReconnect && (
            <Button
              type="button"
              size="sm"
              isLoading={reconnecting}
              disabled={reconnecting}
              onClick={() => void reconnect()}
            >
              Reconnect Google Account
            </Button>
          )}
        </Alert>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={checking || starting}
          onClick={() => {
            setFirstAutomaticCount(false);
            void check({ searchQuery, bulkImportDays });
          }}
        >
          {checking ? 'Counting…' : 'Check Messages Count'}
        </Button>
        {!source.enabled && (
          <Button type="button" disabled={checking || starting} onClick={() => void startSync()}>
            {starting ? 'Starting…' : 'Start sync'}
          </Button>
        )}
        <Button type="button" variant="ghost" disabled={starting} onClick={onClose}>
          {source.enabled ? 'Close' : 'Keep paused'}
        </Button>
      </div>
    </div>
  );
};

/** Row → the panel's shape. Read from the refreshed row, so the redirect flow (a fresh mount
 * that never saw the form's config) shows the settings that were actually saved. */
export const reviewSourceOf = (integ: Integration): GmailCountReviewSource => {
  const gmail = (
    integ.config as {
      gmail?: { searchQuery?: string; bulkImportDays?: number; bulkImportSince?: string | null };
    }
  ).gmail;
  return {
    id: integ.id,
    email: sourceAddressLabel(integ),
    enabled: integ.enabled,
    isKnowledgeBase: integ.isKnowledgeBase ?? false,
    searchQuery: gmail?.searchQuery ?? '',
    // Same default as the poll when the setting was never stored.
    bulkImportDays: gmail?.bulkImportDays ?? 30,
    bulkImportSince: gmail?.bulkImportSince ?? null,
  };
};

/** How long a row waits before re-reading a list that failed to load after a start. */
export const LIST_REREAD_MS = 5000;
/** Re-reads after a failed one wait longer each time (5 s, 10 s, 20 s, 40 s, then 60 s)… */
export const listRereadDelay = (attempt: number): number =>
  Math.min(LIST_REREAD_MS * 2 ** attempt, 60_000);
/** …and stop after this many: a list endpoint that is down is not polled for ever. */
export const LIST_REREAD_MAX_TRIES = 8;

type RowReview = Pick<Props, 'onStarted' | 'onClose' | 'onShowAlert' | 'onReconnect' | 'autoStart'>;

/** The row's slot: a "paused" notice for a source that is not syncing, or the open panel. */
export const GmailRowCount = ({
  integration,
  open,
  onOpen,
  onClose,
  onRefresh,
  onShowAlert,
  onReconnect,
  autoStart = false,
  renderReview = (review) => (
    <GmailCountReview source={reviewSourceOf(integration)} {...review} />
  ),
}: {
  integration: Integration;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onShowAlert: (alert: AlertState) => void;
  onReconnect?: () => void | Promise<void>;
  autoStart?: boolean;
  /** The open panel; Gmail's own unless the card brings another (Microsoft 365). */
  renderReview?: (review: RowReview) => ReactNode;
}) => {
  // Started here, but the list was not read back: the row on screen is still the paused one.
  // It must not say "waiting for review" for a mailbox that is syncing; the list is read again
  // until it catches up (the mailbox shows enabled) or the row goes away.
  const [refreshOwed, setRefreshOwed] = useState(false);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;
  useEffect(() => {
    if (integration.enabled) setRefreshOwed(false);
  }, [integration.enabled]);
  useEffect(() => {
    if (!refreshOwed) return undefined;
    // `cancelled`: a re-read still in flight when the row goes away must not arm a new timer
    // that no cleanup can clear (it re-read the list every 5 s from a page the user had left).
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = (tries: number) => {
      if (cancelled || tries >= LIST_REREAD_MAX_TRIES) return;
      timer = setTimeout(() => {
        refreshRef.current().then(
          () => {
            if (!cancelled) setRefreshOwed(false);
          },
          () => attempt(tries + 1)
        );
      }, listRereadDelay(tries));
    };
    attempt(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [refreshOwed]);

  if (open) {
    return renderReview({
      onClose,
      // Refresh BEFORE closing: closed on the stale (paused) row, the slot would show "Not
      // syncing — waiting for review" for a mailbox that has just started, until the list
      // came back. Had that read failed, the row says the sync started and re-reads the list
      // (refreshOwed); the failure goes on to startSync, which still reports "Sync started".
      onStarted: async () => {
        try {
          await onRefresh();
        } catch (err) {
          setRefreshOwed(true);
          throw err;
        } finally {
          onClose();
        }
      },
      onShowAlert,
      onReconnect,
      autoStart,
    });
  }
  if (integration.enabled) return null;
  if (refreshOwed) {
    return (
      <p className="px-3 py-2 text-sm text-muted-foreground" role="status">
        Sync started. This list has not caught up yet — it is read again in a few seconds.
      </p>
    );
  }
  // A just-connected mailbox is saved PAUSED and waits here for its count to be reviewed.
  // This strip was a one-line ghost link and was missed: the mailbox sat connected, imported
  // nothing, and looked as if it had gone to another workspace. Say plainly that nothing is
  // coming in until someone acts, and make the action a real button. A mailbox that has synced
  // before (`lastCheckAt` set) was paused by a person: "waiting for review" would be untrue
  // there. With no `lastCheckAt` on the row the wording is true for both.
  const state = pausedSourceState(integration);
  return (
    <Alert variant="warning" className="flex flex-wrap gap-2 justify-between items-center px-3 py-2 text-sm">
      {state === 'awaiting_review' ? (
        <span>
          <strong>Not syncing — waiting for review.</strong> No mail is imported until you check the
          message count and start the sync.
        </span>
      ) : state === 'paused' ? (
        <span>
          <strong>Paused — not syncing.</strong> No new mail is imported until the sync is started
          again.
        </span>
      ) : (
        <span>
          <strong>Not syncing.</strong> No mail is imported until the sync is started.
        </span>
      )}
      <Button type="button" size="sm" onClick={onOpen}>
        Check count and start
      </Button>
    </Alert>
  );
};
