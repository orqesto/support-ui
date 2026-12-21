import { useEffect, useState } from 'react';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { Inbox } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Input } from '@/components/ui/Input';
import { useUpdatePlatformIngestion } from '@/hooks/usePlatformSettings';
import type {
  BoundedField,
  FairOrderSetting,
  IngestionSettings,
  PlatformIngestionInput,
} from '@/services/platformSettings.service';
import { SourceBadge } from './SourceBadge';

export const INGESTION_NOT_DEPLOYED =
  'This server does not have these settings yet — they arrive with the next backend release.';

type FieldKey = keyof IngestionSettings;

type FieldDef = { key: FieldKey; label: string; hint: string };

const RATE_FIELDS: FieldDef[] = [
  {
    key: 'importRunBudgetMinutes',
    label: 'Import run budget (minutes)',
    hint: 'How long one check of a mailbox may keep importing old mail before it hands the mailbox to new mail.',
  },
  {
    key: 'attachmentsPerMinute',
    label: 'Attachments per minute',
    hint: 'How many attachments are read per minute. Takes effect within about a minute, no restart.',
  },
  {
    key: 'kbMessagesPerMinute',
    label: 'Knowledge-base messages per minute',
    hint: 'How many messages are read into the knowledge base per minute. Takes effect within about a minute, no restart.',
  },
];

const PAUSE_FIELDS: FieldDef[] = [
  {
    key: 'importPauseAtUnits',
    label: 'Pause imports at (queued work units)',
    hint: 'Imports stop adding work to the queue above this size. They resume once it falls below the next value.',
  },
  {
    key: 'importResumeAtUnits',
    label: 'Resume imports at',
    hint: 'Paused imports start again when the queue is below this size. Must be lower than the pause value.',
  },
  {
    key: 'livePollCeilingUnits',
    label: 'New-mail checks pause at',
    hint: 'A safety limit: new mail for other workspaces keeps flowing until the queue reaches this size. Must not be below the pause value.',
  },
];
/** Outgoing: a ticket reply to many threads (contingency page, 2026-10-19). */
const SEND_FIELDS: FieldDef[] = [
  {
    key: 'ticketReplyGapSeconds',
    label: 'Gap between ticket-reply emails (seconds)',
    hint: 'A reply sent from a ticket to many threads goes out one email at a time, this many seconds apart, so a mailbox never sends a burst. 0 = no gap.',
  },
];
/** The alert center's wait for an AI priority (`notifications.priority_wait`). */
const NOTIFY_FIELDS: FieldDef[] = [
  {
    key: 'notificationPriorityWaitMinutes',
    label: 'Wait for AI priority (minutes)',
    hint: 'How long a new unassigned mail waits for its AI priority before people with a minimum priority see it.',
  },
];
/** The age limit for every automatic reply (`autoreply.max_message_age`, 2026-11-09). */
const AUTOREPLY_FIELDS: FieldDef[] = [
  {
    key: 'autoReplyMaxMessageAgeHours',
    label: 'Auto-reply only to mail newer than (hours)',
    hint: 'No automatic reply (acknowledgement, AI auto-reply, follow-up, Telegram bot) is sent to a message older than this. The message is still saved and becomes work.',
  },
  {
    key: 'telegramBotRenewQuietHours',
    label: 'Telegram bot wakes after quiet (hours)',
    hint: 'A Telegram chat the bot handed to a person stays with people, also after it is closed or resolved, until there has been no message in it (customer, agent or bot) for this long; then the bot answers the customer again. Default one week (168). Each Telegram connection can set its own value.',
  },
  {
    key: 'telegramFloodWaitingLimit',
    label: 'Telegram flood limit (messages waiting in one chat)',
    hint: 'When this many messages wait in one Telegram chat, the chat’s next messages are saved for a person and the bot does not answer them. Default 10. Each Telegram connection can set its own value.',
  },
  {
    key: 'telegramTurnHangSeconds',
    label: 'Telegram hang limit (seconds)',
    hint: 'A bot answer that runs longer than this no longer holds up the bot for other chats; the answer itself still goes on, and that chat’s next messages still wait for it. Default 90. Each Telegram connection can set its own value.',
  },
  {
    key: 'telegramEnglishRenderingBudgetSeconds',
    label: 'Telegram: time limit for checking a reply against its sources (seconds)',
    hint: 'How long the Telegram bot may spend checking its reply against the sources it was written from. Past this, the reply counts as unchecked and the final check before sending still reads it. 1 to 30, default 8.',
  },
  {
    key: 'answerFlowCacheTtlSeconds',
    label: 'Answer cache lifetime (seconds)',
    hint: 'How long a bot answer to the same first question is reused while the answer speed-up is on; 60–86400.',
  },
];
/** Attachment retry (Gmail and IMAP), then the pacing that keeps a Gmail mailbox under Google's quota. */
const GMAIL_FIELDS: FieldDef[] = [
  {
    key: 'attachmentRefetchPerRun',
    label: 'Attachment refetch per check (Gmail and IMAP)',
    hint: 'Attachments that failed to download or save are tried again, this many per mailbox check, for Gmail and IMAP mailboxes alike. 0 = off for both.',
  },
  {
    key: 'pacedUnitsPerMinute',
    label: 'Gmail units per minute',
    hint: 'How much Gmail work one mailbox may do per minute. Google allows 15,000 per minute per mailbox; this and the burst value together must stay below it.',
  },
  {
    key: 'burstUnits',
    label: 'Gmail burst units',
    hint: 'How much extra work a mailbox may do at once before the per-minute pace applies. Together with units per minute it must stay below Google’s 15,000.',
  },
  {
    key: 'cooldownSeconds',
    label: 'Gmail cooldown after a refusal (seconds)',
    hint: 'When Google refuses a request for being too fast, the mailbox waits this long before trying again.',
  },
  {
    key: 'bulkFetchMax',
    label: 'Parallel fetches — import',
    hint: 'How many messages are downloaded at the same time while importing old mail. Lower is gentler on Google’s limit.',
  },
  {
    key: 'pollFetchMax',
    label: 'Parallel fetches — new mail',
    hint: 'How many messages are downloaded at the same time when checking for new mail.',
  },
  {
    key: 'pollMailboxesAtOnce',
    label: 'Mailboxes checked at the same time (Gmail and IMAP)',
    hint: 'How many mailboxes, Gmail and IMAP, each scheduled check of all workspaces reads at once. Fewer puts less load on the database in each check; the check then takes longer to get through every mailbox. With more than 50 mailboxes for each one checked at once, the check adds more on its own.',
  },
];
/** Jobs that go through every workspace (`maintenance.background`). */
const BACKGROUND_FIELDS: FieldDef[] = [
  {
    key: 'backgroundWorkspacesAtOnce',
    label: 'Workspaces a background job works on at once',
    hint: 'How many workspaces the SLA monitor and the stuck-reply check go through at the same time. Fewer puts less load on the database at once; each check then takes a little longer.',
  },
  {
    key: 'bellFullPassMinutes',
    label: 'Full bell re-check (minutes)',
    hint: 'Between these checks, notification bells are re-checked only for threads and tickets that changed. This is how often every bell is re-checked anyway, to catch a change nothing reported.',
  },
  {
    key: 'backstopWindowMinutes',
    label: 'Full check of background jobs (minutes)',
    hint: 'Background jobs normally run only when something changed. Once in this time each one looks anyway, to catch a change nothing reported. Longer lets an unused database sleep longer; shorter finds a missed change sooner.',
  },
];
/**
 * The AI queues' rates and parallel jobs (`queue.ai_rates`): today's fixed values are the
 * defaults. A rate is only a ceiling — the real speed is min(rate, parallel jobs × AI calls a
 * minute per job), so each hint says so.
 */
const AI_QUEUE_FIELDS: FieldDef[] = [
  {
    key: 'reanalysePerMinute',
    label: 'Reanalyse: threads per minute',
    hint: 'The most threads re-analysed per minute by the background Reanalyse queue: a Reanalyse of a selection, the re-analysis after an AI team move, and the re-analyses after a reply on the tracking page or when the AI token limit frees up. A Reanalyse of one thread runs at once and is not counted here. Each one is an AI call and counts against the AI budget. Real speed = the lower of this rate and parallel jobs × AI calls per minute per job. Default 10. Takes effect within about a minute, no restart.',
  },
  {
    key: 'reanalyseParallelJobs',
    label: 'Reanalyse: parallel jobs',
    hint: 'How many of those re-analyses run at the same time. With 2 jobs and about 6 seconds per AI call, the queue cannot pass about 20 threads per minute, whatever the rate above. Default 2. A running worker starts more jobs when its next job ends, no restart.',
  },
  {
    key: 'heldPickPerMinute',
    label: 'Team pick for held mail: per minute',
    hint: 'The most emails waiting in Needs routing that get their AI team and category pick per minute. Each one is an AI call. Real speed = the lower of this rate and parallel jobs × AI calls per minute per job. Default 60. Takes effect within about a minute, no restart.',
  },
  {
    key: 'heldPickParallelJobs',
    label: 'Team pick for held mail: parallel jobs',
    hint: 'How many of those picks run at the same time. With 3 jobs and about 4 seconds per AI call, the queue cannot pass about 45 picks per minute, whatever the rate above. Default 3. A running worker starts more jobs when its next job ends, no restart.',
  },
];
/** Google's own per-minute limit for one mailbox; paced + burst must stay below it. */
const GMAIL_UNIT_LIMIT = 15000;
const FIELDS: FieldDef[] = [
  ...RATE_FIELDS,
  ...AI_QUEUE_FIELDS,
  ...PAUSE_FIELDS,
  ...SEND_FIELDS,
  ...NOTIFY_FIELDS,
  ...AUTOREPLY_FIELDS,
  ...GMAIL_FIELDS,
  ...BACKGROUND_FIELDS,
];

/** The text as a whole number inside the field's bounds, or null. */
const asBounded = (text: string, field: BoundedField): number | null => {
  const value = Number(text);
  return text.trim() !== '' && Number.isInteger(value) && value >= field.min && value <= field.max
    ? value
    : null;
};

/**
 * Platform Defaults → Mail import (2026-10-18): the import run budget and the per-minute rate of
 * the attachment and KB-message queues, saved with a PARTIAL PUT /api/admin/platform/settings/
 * ingestion (only the fields that changed). Each field shows only when the backend reports it; with
 * none reported (an older backend) the card says why instead of offering a save with no route.
 */
export const IngestionCard = ({
  ingestion,
  fairOrder,
}: {
  ingestion: IngestionSettings | undefined;
  fairOrder?: FairOrderSetting;
}) => {
  const save = useUpdatePlatformIngestion();
  const [fairOn, setFairOn] = useState<boolean | undefined>(fairOrder?.value);
  // Re-seed when the saved switch arrives or changes (the query refetches after a save).
  useEffect(() => setFairOn(fairOrder?.value), [fairOrder?.value]);
  const shown = FIELDS.filter((field) => ingestion?.[field.key] !== undefined);
  const seed = () =>
    Object.fromEntries(shown.map((field) => [field.key, String(ingestion?.[field.key]?.value)]));
  const seedKey = shown.map((field) => `${field.key}=${ingestion?.[field.key]?.value}`).join('|');
  const [texts, setTexts] = useState<Record<string, string>>(seed);
  // Re-seed when the saved values arrive or change (the query refetches after a save).
  useEffect(() => {
    setTexts(seed());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seedKey stands for the saved values
  }, [seedKey]);

  const changed: PlatformIngestionInput = {};
  if (fairOrder && fairOn !== undefined && fairOn !== fairOrder.value) changed.fairOrder = fairOn;
  let invalid = false;
  for (const field of shown) {
    const saved = ingestion?.[field.key];
    if (!saved) continue;
    const text = texts[field.key] ?? String(saved.value);
    const value = asBounded(text, saved);
    if (value === null) invalid = true;
    else if (value !== saved.value) changed[field.key] = value;
  }
  // The pause rules the server enforces, read from what is typed (a blank or bad number is
  // already flagged by its own bounds message).
  const typed = (key: FieldKey): number | null => {
    const saved = ingestion?.[key];
    return saved ? asBounded(texts[key] ?? String(saved.value), saved) : null;
  };
  const pauseAt = typed('importPauseAtUnits');
  const resumeAt = typed('importResumeAtUnits');
  const ceiling = typed('livePollCeilingUnits');
  const crossErrors: Partial<Record<FieldKey, string>> = {};
  if (pauseAt !== null && resumeAt !== null && resumeAt >= pauseAt)
    crossErrors.importResumeAtUnits = 'Must be lower than the pause value.';
  if (pauseAt !== null && ceiling !== null && ceiling < pauseAt)
    crossErrors.livePollCeilingUnits = 'Must not be lower than the pause value.';
  const paced = typed('pacedUnitsPerMinute');
  const burst = typed('burstUnits');
  if (paced !== null && burst !== null && paced + burst >= GMAIL_UNIT_LIMIT)
    crossErrors.burstUnits =
      crossErrors.pacedUnitsPerMinute = `Units per minute plus burst must stay below ${GMAIL_UNIT_LIMIT.toLocaleString('en-US')}.`;
  if (Object.keys(crossErrors).length > 0) invalid = true;
  const serverError = save.isError ? getApiErrorMessage(save.error) : undefined;
  const nothingChanged = Object.keys(changed).length === 0;

  const renderGrid = (list: FieldDef[]) => (
    <div className="grid gap-3 sm:grid-cols-3">
      {list
        .filter((field) => ingestion?.[field.key] !== undefined)
        .map((field) => {
          const saved = ingestion?.[field.key];
          if (!saved) return null;
          const text = texts[field.key] ?? String(saved.value);
          const bad = asBounded(text, saved) === null;
          const cross = crossErrors[field.key];
          return (
            <div key={field.key} className="space-y-1">
              <Input
                type="number"
                min={saved.min}
                max={saved.max}
                step={1}
                label={field.label}
                value={text}
                error={bad ? `Enter a whole number from ${saved.min} to ${saved.max}.` : cross}
                onChange={(event) => {
                  save.reset();
                  setTexts((current) => ({ ...current, [field.key]: event.target.value }));
                }}
              />
              <p className="text-xs text-muted-foreground">{field.hint}</p>
              <SourceBadge source={saved.source} />
            </div>
          );
        })}
    </div>
  );

  return (
    <Card data-config-card="Mail import">
      <CardHeader>
        <CardTitle className="flex gap-2 items-center text-xl">
          <Inbox className="w-5 h-5" />
          Mail import
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">{INGESTION_NOT_DEPLOYED}</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              How fast a large mailbox import is processed. Only the values you change are saved.
            </p>
            {renderGrid(RATE_FIELDS)}
            {AI_QUEUE_FIELDS.some((field) => ingestion?.[field.key] !== undefined) && (
              <>
                <h3 className="text-sm font-medium pt-2">AI queues</h3>
                {renderGrid(AI_QUEUE_FIELDS)}
              </>
            )}
            {PAUSE_FIELDS.some((field) => ingestion?.[field.key] !== undefined) && (
              <>
                <h3 className="text-sm font-medium pt-2">When imports pause</h3>
                <p className="text-sm text-muted-foreground">
                  Big imports are held back while the work queue is long, so new mail is never stuck
                  behind them.
                </p>
                {renderGrid(PAUSE_FIELDS)}
              </>
            )}
            {SEND_FIELDS.some((field) => ingestion?.[field.key] !== undefined) && (
              <>
                <h3 className="text-sm font-medium pt-2">Ticket replies</h3>
                {renderGrid(SEND_FIELDS)}
              </>
            )}
            {NOTIFY_FIELDS.some((field) => ingestion?.[field.key] !== undefined) && (
              <>
                <h3 className="text-sm font-medium pt-2">Alert center</h3>
                {renderGrid(NOTIFY_FIELDS)}
              </>
            )}
            {AUTOREPLY_FIELDS.some((field) => ingestion?.[field.key] !== undefined) && (
              <>
                <h3 className="text-sm font-medium pt-2">Automatic replies</h3>
                {renderGrid(AUTOREPLY_FIELDS)}
              </>
            )}
            {GMAIL_FIELDS.some((field) => ingestion?.[field.key] !== undefined) && (
              <>
                <h3 className="text-sm font-medium pt-2">Gmail</h3>
                <p className="text-sm text-muted-foreground">
                  Keeps each Gmail mailbox under Google&rsquo;s quota, and fetches again the
                  attachments that quota made fail.
                </p>
                {renderGrid(GMAIL_FIELDS)}
              </>
            )}
            {BACKGROUND_FIELDS.some((field) => ingestion?.[field.key] !== undefined) && (
              <>
                <h3 className="text-sm font-medium pt-2">Background jobs</h3>
                {renderGrid(BACKGROUND_FIELDS)}
              </>
            )}
            {fairOrder !== undefined && (
              <>
                <h3 className="text-sm font-medium pt-2">Fairness between workspaces</h3>
                <p className="text-sm text-muted-foreground">
                  One workspace&rsquo;s large import or knowledge-base rebuild does not make other
                  workspaces wait behind it. A workspace working alone runs at full speed.
                </p>
                <div className="space-y-1">
                  <Checkbox
                    label="Share background work fairly between workspaces"
                    checked={fairOn ?? fairOrder.value}
                    onChange={(event) => {
                      save.reset();
                      setFairOn(event.target.checked);
                    }}
                  />
                  <p className="text-xs text-muted-foreground">
                    Off: background jobs run in the order they arrived, as before.
                  </p>
                  <SourceBadge source={fairOrder.source} />
                </div>
              </>
            )}
            {serverError && (
              <p role="alert" className="text-sm text-destructive">
                {serverError}
              </p>
            )}
            <Button
              disabled={save.isPending || invalid || nothingChanged}
              onClick={() => save.mutate(changed)}
            >
              Save
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
};
