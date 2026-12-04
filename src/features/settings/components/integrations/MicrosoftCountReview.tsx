import { useEffect, useRef, useState } from 'react';
import { shouldAutoStart } from '@/features/settings/components/integrations/GmailCountReview';
import {
  MICROSOFT_RANGE_OPTIONS,
  microsoftRange,
  storedRange,
} from '@/features/settings/components/integrations/ImapSyncRangeDialog';
import { ImapReconciliationResult } from '@/features/settings/components/integrations/MailboxReconciliation';
import type { AlertState } from '@/features/settings/components/integrations/types';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { DateRangePicker, type DateRangeValue } from '@/components/ui/DateRangePicker';
import { Label } from '@/components/ui/Label';
import { Spinner } from '@/components/ui/Spinner';
import { apiErrorMessage } from '@/lib/apiError';
import { imapEarliestDay, importRangeDays, importRangePatch } from '@/lib/importRange';
import { microsoftReadText, microsoftSignInEnded } from '@/lib/microsoftReadError';
import { logger } from '@/lib/logger';
import {
  CANCEL_COUNT,
  CountPollStopped,
  countProgressText,
  type CountProgress,
} from '@/services/countJobApi';
import {
  integrationsService,
  type ImapCountResult,
  type Integration,
} from '@/services/integrations.service';
import { sourceAddressLabel } from '@/services/sourceAddressLabel';

type Props = {
  integration: Integration;
  onStarted: () => Promise<void> | void;
  onClose: () => void;
  onShowAlert: (alert: AlertState) => void;
  onReconnect?: () => void | Promise<void>;
  /** New from this connect: a small mailbox that is not a knowledge base starts by itself. */
  autoStart?: boolean;
  /** It was tried, the person changed something, or the panel was left: no second chance. */
  onAutoStartOver?: () => void;
};

/**
 * The message count of a Microsoft 365 mailbox before its first sync: what GmailCountReview is
 * for Gmail, counted over IMAP. A changed range drops the count (it was about another question).
 */
export const MicrosoftCountReview = ({
  integration,
  onStarted,
  onClose,
  onShowAlert,
  onReconnect,
  autoStart = false,
  onAutoStartOver,
}: Props) => {
  const { id, enabled } = integration;
  const isKnowledgeBase = integration.isKnowledgeBase ?? false;
  const address = sourceAddressLabel(integration);
  const [range, setRange] = useState<DateRangeValue>(() => microsoftRange(storedRange(integration)));
  const [result, setResult] = useState<ImapCountResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signInEnded, setSignInEnded] = useState(false);
  const [checking, setChecking] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [progress, setProgress] = useState<CountProgress | null>(null);
  const [starting, setStarting] = useState(false);
  // Only the first, automatic count may start the sync.
  const [firstAutomaticCount, setFirstAutomaticCount] = useState(true);
  const autoStarted = useRef(false);
  /** The count being followed. Closing the panel stops following it, not the count. */
  const following = useRef<AbortController | null>(null);
  useEffect(() => () => following.current?.abort(), []);

  const autoStartOver = useRef(onAutoStartOver);
  autoStartOver.current = onAutoStartOver;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // After a real unmount only: StrictMode mounts again at once.
      queueMicrotask(() => {
        if (!mounted.current) autoStartOver.current?.();
      });
    };
  }, []);
  const cancelAutoStart = () => {
    setFirstAutomaticCount(false);
    onAutoStartOver?.();
  };

  const check = async () => {
    const follow = new AbortController();
    following.current?.abort();
    following.current = follow;
    setChecking(true);
    setProgress(null);
    setError(null);
    setSignInEnded(false);
    setResult(null);
    try {
      const counted = await integrationsService.countImapMessages(
        id,
        { days: importRangeDays(range) },
        { onProgress: setProgress, signal: follow.signal }
      );
      if (following.current === follow) setResult(counted);
    } catch (err) {
      if (err instanceof CountPollStopped || following.current !== follow) return;
      setError(
        microsoftReadText(err) ??
          apiErrorMessage(err, 'Could not count the messages in this mailbox')
      );
      setSignInEnded(microsoftSignInEnded(err));
    } finally {
      if (following.current === follow) {
        following.current = null;
        setChecking(false);
      }
    }
  };

  // A paused mailbox was opened to be counted: no second click.
  useEffect(() => {
    if (!enabled) void check();
    // Once per opened source; later checks are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const changeRange = (value: DateRangeValue) => {
    setRange(value);
    cancelAutoStart();
    following.current?.abort(CANCEL_COUNT);
    following.current = null;
    setChecking(false);
    setResult(null);
  };

  const reconnect = async () => {
    if (!onReconnect || reconnecting) return;
    setReconnecting(true);
    cancelAutoStart();
    try {
      await onReconnect();
    } finally {
      setReconnecting(false);
    }
    void check();
  };

  const startSync = async () => {
    setStarting(true);
    try {
      await integrationsService.update(id, {
        type: 'email',
        enabled: true,
        config: { email: importRangePatch(range) },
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
    // Started from here on: a failed re-read of the list must not read as a failed start.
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
      description: `${address} will start importing on the next poll.${
        listRead
          ? ''
          : ' The list could not be refreshed just now; it is read again in a few seconds.'
      }`,
      variant: 'success',
    });
    setStarting(false);
  };

  const qualifies = (counted: ImapCountResult): boolean =>
    shouldAutoStart({
      count: counted.count,
      capped: counted.capped,
      signInRejected: false,
      isKnowledgeBase,
      firstAutomaticCount,
      settingsChanged: false,
    });

  useEffect(() => {
    if (!autoStart || enabled || !result || autoStarted.current || !qualifies(result)) return;
    autoStarted.current = true;
    onAutoStartOver?.();
    void startSync();
    // Decided on the count's arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const promiseAutoStart =
    autoStart &&
    !enabled &&
    !isKnowledgeBase &&
    firstAutomaticCount &&
    !autoStarted.current &&
    !error &&
    !(result && !qualifies(result));

  return (
    <div className="p-4 space-y-4 rounded-lg border bg-muted/50">
      <div>
        <h4 className="font-display font-medium">
          {enabled ? 'Message count' : 'Review before the first sync'}
        </h4>
        <p className="text-xs text-muted-foreground break-all">
          {address}
          {enabled
            ? ' is syncing. This only counts; nothing is changed.'
            : ' is connected but NOT syncing yet. Nothing is imported until you start it.'}
        </p>
      </div>

      <div className="space-y-1">
        <Label>Historical Import Range</Label>
        <div>
          <DateRangePicker
            ariaLabel="Historical Import Range"
            minDay={imapEarliestDay()}
            mode="single"
            presets={MICROSOFT_RANGE_OPTIONS}
            value={range}
            onChange={changeRange}
          />
        </div>
      </div>
      {isKnowledgeBase && !result?.kbHistory && (
        <p className="text-xs text-muted-foreground">
          Knowledge Base source: mail from before the knowledge-base cutoff is mined for Q&amp;A
          pairs (billed AI usage); later mail is imported as regular work.
        </p>
      )}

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
            A big mailbox takes a few minutes. You can close this panel: checking the same range
            again picks the count back up.
          </p>
        </div>
      )}
      {result && (
        <Alert variant="success" className="p-3">
          <ImapReconciliationResult result={result} />
        </Alert>
      )}
      {error && (
        <Alert variant="danger" className="p-3 space-y-2">
          <p className="text-sm">{error}</p>
          {signInEnded && onReconnect && (
              <Button
                type="button"
                size="sm"
                isLoading={reconnecting}
                disabled={reconnecting}
                onClick={() => void reconnect()}
              >
                Sign in again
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
            cancelAutoStart();
            void check();
          }}
        >
          {checking ? 'Counting…' : 'Check Messages Count'}
        </Button>
        {!enabled && (
          <Button type="button" disabled={checking || starting} onClick={() => void startSync()}>
            {starting ? 'Starting…' : 'Start sync'}
          </Button>
        )}
        <Button type="button" variant="ghost" disabled={starting} onClick={onClose}>
          {enabled ? 'Close' : 'Keep paused'}
        </Button>
      </div>
    </div>
  );
};
