import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Disclosure } from '@/components/ui/Disclosure';
import { Select } from '@/components/ui/Select';
import { getApiErrorMessage } from '@/lib/errorMessages';
import {
  teamBuilderService,
  type MailboxOption,
  type TeamDraft,
  type TryEmailInput,
  type TryEmailResult,
} from '../../services/teamBuilder.service';
import { LimitedText } from './LimitedText';

const SUBJECT_MAX = 300;
const TEXT_MAX = 10_000;
const TRY_FAILED_TEXT = 'The try did not work. Nothing was saved. Try again.';

type Props = {
  /** The team being written; its name may still be empty. */
  draft: TeamDraft;
  mailboxes: MailboxOption[];
  ticked: number[];
  mailboxState?: 'loading' | 'failed' | 'ready';
  /** Said under the fields, e.g. what a try does not count. */
  note?: string;
  onResult?: (result: TryEmailResult) => void;
};

const NO_MAILBOX = {
  loading: 'The mailboxes are loading.',
  failed: 'The mailboxes could not be loaded.',
  ready: 'There is no mailbox to try with.',
};

const headline = ({ team, sure }: TryEmailResult): string => {
  if (!team) return 'Not sure: it would wait in Needs Routing.';
  return sure
    ? `Would go to ${team.name}. Pretty sure.`
    : `Would probably go to ${team.name}, but it is not a clear match.`;
};

const AI_STATE_TEXT: Partial<Record<TryEmailResult['aiState'], string>> = {
  off: 'AI is off for this workspace, so it was not asked.',
  limit: "The workspace's AI limit is reached, so the AI was not asked.",
  failed: 'The AI did not answer this time. Try again in a moment.',
};

const detailsOf = (result: TryEmailResult, isSavedTeam: boolean): string[] => {
  const lines: string[] = [];
  // Also similar mail and the only team of a mailbox, so never "a rule matched".
  if (result.decidedBy === 'rules') lines.push('Decided without AI.');
  if (result.decidedBy === 'none' && result.aiState === 'used') {
    lines.push('The AI was asked and did not choose a team.');
  }
  const aiText = AI_STATE_TEXT[result.aiState];
  if (aiText) lines.push(aiText);
  if (!result.draftOffered) {
    lines.push(
      `This mailbox has too many teams for the AI to consider ${isSavedTeam ? 'this team' : 'a new one'}.`
    );
  }
  // Only where the AI was asked, or would have been.
  if (result.aiAtSaveOn === false && result.aiState !== 'not_needed') {
    lines.push(
      'AI team choice for new email is off in this workspace, so real mail may be routed differently.'
    );
  }
  return lines;
};

/**
 * Try an email: which team would take it, with the fields on the page as they are now. Saves
 * nothing and never blocks the page's own save.
 */
export const TryEmailPanel = ({
  draft,
  mailboxes,
  ticked,
  mailboxState = 'ready',
  note,
  onResult,
}: Props) => {
  const [mailboxId, setMailboxId] = useState<number | null>(null);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{
    key: string;
    result: TryEmailResult | null;
    error: string | null;
  } | null>(null);
  const inFlight = useRef(false);
  const request = useRef<AbortController | null>(null);
  // Leaving the page stops a try that is still out.
  useEffect(() => () => request.current?.abort(), []);

  const tickedOnes = mailboxes.filter((one) => ticked.includes(one.id));
  const choices = tickedOnes.length > 0 ? tickedOnes : mailboxes;
  const mailbox = choices.find((one) => one.id === mailboxId) ?? choices[0];

  const input: TryEmailInput | null = mailbox
    ? { messageSourceId: mailbox.id, subject: subject.trim(), text, draft }
    : null;
  // An answer belongs to the fields it was asked with.
  const key = JSON.stringify(input);
  const current = answer?.key === key ? answer : null;

  const missing = !mailbox
    ? NO_MAILBOX[mailboxState]
    : draft.name.trim() === ''
      ? 'Enter a team name first.'
      : text.trim() === ''
        ? 'Paste the text of an email first.'
        : null;

  const onTry = async () => {
    if (inFlight.current || missing || !input) return;
    inFlight.current = true;
    setBusy(true);
    setAnswer(null);
    const controller = new AbortController();
    request.current = controller;
    try {
      const result = await teamBuilderService.tryEmail(input, controller.signal);
      setAnswer({ key, result, error: null });
      onResult?.(result);
    } catch (err) {
      if (controller.signal.aborted) return;
      setAnswer({ key, result: null, error: getApiErrorMessage(err) ?? TRY_FAILED_TEXT });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <Disclosure
      title="Try an email"
      summary="Paste an email and see which team would take it. Nothing is saved."
    >
      {choices.length > 0 && (
        <Select
          label="Mailbox the email comes to"
          value={String(mailbox?.id ?? '')}
          onChange={(value) => setMailboxId(Number(value))}
          options={choices.map((one) => ({
            value: String(one.id),
            label: one.enabled ? one.label : `${one.label} (switched off)`,
          }))}
          hint={
            tickedOnes.length === 0
              ? 'No mailbox is ticked. The try acts as if this one were.'
              : undefined
          }
        />
      )}
      <LimitedText label="Subject" value={subject} max={SUBJECT_MAX} onChange={setSubject} />
      <LimitedText label="Email text" rows={5} value={text} max={TEXT_MAX} onChange={setText} />
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {missing && (
        <p id="try-email-missing" className="text-xs text-muted-foreground">
          {missing}
        </p>
      )}
      <Button
        variant="outline"
        className="w-full sm:w-auto"
        onClick={() => void onTry()}
        isLoading={busy}
        disabled={busy || missing !== null}
        aria-label="Try this email"
        aria-describedby={missing ? 'try-email-missing' : undefined}
      >
        Try this email
      </Button>
      <div aria-live="polite">
        {current?.result && (
          <Alert
            variant={current.result.team && current.result.sure ? 'success' : 'info'}
            role="status"
          >
            <p className="font-medium break-words">{headline(current.result)}</p>
            {detailsOf(current.result, draft.teamId !== undefined).map((line) => (
              <p key={line} className="text-sm">
                {line}
              </p>
            ))}
          </Alert>
        )}
        {current?.error && <Alert variant="danger">{current.error}</Alert>}
        {answer && !current && (
          <p className="text-sm text-muted-foreground">
            You changed something after this try. Try again to see the new answer.
          </p>
        )}
      </div>
    </Disclosure>
  );
};
