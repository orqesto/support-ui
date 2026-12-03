import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import type { Department } from '@/types';
import { teamBuilderService, type TeamMailboxList } from '../../services/teamBuilder.service';
import { ExampleEmails } from './ExampleEmails';
import { LimitedText } from './LimitedText';
import { MailboxPicker } from './MailboxPicker';
import { TryEmailPanel } from './TryEmailPanel';
import {
  aiChoiceOffText,
  aiPlacesNewMail,
  cleanExamples,
  DESCRIPTION_AI_READS,
  DESCRIPTION_MAX,
  DESCRIPTION_MIN_TO_LINK,
  NAME_MAX,
  removedMailboxText,
} from './teamLabels';
import { saveTeam, type TeamPatch } from './teamSave';

type Fields = { name: string; description: string; examples: string[] };
type Ticks = Record<number, boolean>;
type Props = {
  team: Department;
  onSaved: () => void;
  onDirtyChange: (dirty: boolean) => void;
};

const NO_EDITS: Partial<Fields> = {};
const NO_TICKS: Ticks = {};

const fieldsOf = (team: Department): Fields => ({
  name: team.name,
  description: team.description ?? '',
  examples: Array.isArray(team.exampleMessages) ? team.exampleMessages : [],
});

/** `saved` without the fields that differ between the two answers of the server. */
const withoutChanged = (saved: Partial<Fields>, before: Fields, now: Fields): Partial<Fields> => ({
  ...(before.name === now.name && saved.name !== undefined ? { name: saved.name } : {}),
  ...(before.description === now.description && saved.description !== undefined
    ? { description: saved.description }
    : {}),
  ...(JSON.stringify(before.examples) === JSON.stringify(now.examples) &&
  saved.examples !== undefined
    ? { examples: saved.examples }
    : {}),
});

/**
 * A saved team in plain words, with one Save. Only what the admin changed is kept here: the rest
 * follows the server, so a refresh never wipes an edit and a save never undoes a colleague's change.
 * Mount it with the team's id as its key.
 */
export const TeamDetailsForm = ({ team, onSaved, onDirtyChange }: Props) => {
  const queryClient = useQueryClient();
  const mailboxKey = ['team-mailboxes', team.id];
  const mailboxOptions = {
    queryKey: mailboxKey,
    queryFn: () => teamBuilderService.listTeamMailboxes(team.id),
    staleTime: 0,
  };
  const mailboxQuery = useQuery(mailboxOptions);
  const [edits, setEdits] = useState(NO_EDITS);
  // What this page saved; the team list may still be older.
  const [saved, setSaved] = useState(NO_EDITS);
  const [ticks, setTicks] = useState(NO_TICKS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const inFlight = useRef(false);

  const fromTeam = fieldsOf(team);
  // A field the server brings changed is newer than what this page saved.
  const [seen, setSeen] = useState(fromTeam);
  if (JSON.stringify(seen) !== JSON.stringify(fromTeam)) {
    setSeen(fromTeam);
    setSaved(withoutChanged(saved, seen, fromTeam));
  }
  const base: Fields = { ...fromTeam, ...saved };
  const { name, description, examples } = { ...base, ...edits };
  const clean: Fields = {
    name: name.trim(),
    description: description.trim(),
    examples: cleanExamples(examples),
  };
  const patch: TeamPatch = {
    ...(clean.name !== base.name.trim() ? { name: clean.name } : {}),
    ...(clean.description !== base.description.trim() ? { description: clean.description } : {}),
    ...(JSON.stringify(clean.examples) !== JSON.stringify(cleanExamples(base.examples))
      ? { exampleMessages: clean.examples }
      : {}),
  };

  // Not a list kept from an earlier visit: the ticks must start from the links as they are.
  const { isFetching, isFetchedAfterMount, isError, errorUpdateCount } = mailboxQuery;
  const list = isFetchedAfterMount ? mailboxQuery.data : undefined;
  const failed = !list && isError && isFetchedAfterMount && !isFetching;
  const loading = !list && !failed;
  const mailboxes = list?.mailboxes ?? [];
  const aiChoice = list?.aiChoice ?? null;
  const aiOffText = aiChoiceOffText(aiChoice);
  const ticked = mailboxes.filter((one) => ticks[one.id] ?? one.linked).map((one) => one.id);
  const removed = mailboxes.filter((one) => one.linked && !ticked.includes(one.id));
  const added = mailboxes.filter((one) => !one.linked && ticked.includes(one.id));
  const mailboxesChanged = removed.length + added.length > 0;
  const dirty = Object.keys(patch).length > 0 || mailboxesChanged;

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const edit = (next: Partial<Fields>) => {
    setDone(false);
    setEdits((before) => ({ ...before, ...next }));
  };
  const onTicks = (next: number[]) => {
    setDone(false);
    // Only what differs: an untouched mailbox follows the server.
    const changed = mailboxes.filter((one) => one.linked !== next.includes(one.id));
    setTicks(Object.fromEntries(changed.map((one) => [one.id, !one.linked])));
  };

  /** The ticks on the list as it is now: keeps a colleague's new link, drops a deleted mailbox. */
  const wantedMailboxes = async () => {
    // A request that is already out may answer with an older list.
    await queryClient.cancelQueries({ queryKey: mailboxKey });
    const fresh = await queryClient.fetchQuery(mailboxOptions);
    return fresh.mailboxes.filter((one) => ticks[one.id] ?? one.linked).map((one) => one.id);
  };

  const onSave = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setDone(false);
    const result = await saveTeam(
      team.id,
      patch,
      mailboxesChanged ? wantedMailboxes : null,
      patch.description !== undefined &&
        clean.description.length < DESCRIPTION_MIN_TO_LINK &&
        ticked.length === 0
    );
    // Something typed or ticked while the save was out is kept, and is still unsaved.
    if (result.fieldsSaved) {
      setSaved((before) => ({
        ...before,
        ...(patch.name === undefined ? {} : { name: clean.name }),
        ...(patch.description === undefined ? {} : { description: clean.description }),
        ...(patch.exampleMessages === undefined ? {} : { examples: clean.examples }),
      }));
      setEdits((now) => (now === edits ? NO_EDITS : now));
    }
    const savedIds = result.mailboxIds;
    if (savedIds) {
      queryClient.setQueryData<TeamMailboxList>(
        mailboxKey,
        (now) =>
          now && {
            ...now,
            mailboxes: now.mailboxes.map((one) => ({ ...one, linked: savedIds.includes(one.id) })),
          }
      );
      setTicks((now) => (now === ticks ? NO_TICKS : now));
      void queryClient.invalidateQueries({ queryKey: ['team-builder-mailboxes'] });
    }
    // After a failure too: it may have been saved, or the list may have changed.
    if (result.mailboxesSent) {
      void queryClient.invalidateQueries({ queryKey: mailboxKey });
    }
    if (result.fieldsSaved || savedIds) onSaved();
    setError(result.error);
    setDone(result.error === null);
    inFlight.current = false;
    setBusy(false);
  };

  const missing = clean.name === '' ? 'Enter a team name.' : null;

  return (
    <section aria-label="Team details" className="space-y-5">
      {aiOffText && (
        <Alert variant="info" role="status">
          {aiOffText}
        </Alert>
      )}
      <div>
        <Label htmlFor="team-name">Team name</Label>
        <LimitedText
          id="team-name"
          value={name}
          max={NAME_MAX}
          counter={false}
          onChange={(next) => edit({ name: next })}
        />
      </div>
      <div>
        <Label htmlFor="team-description">What does it handle?</Label>
        <LimitedText
          id="team-description"
          rows={3}
          value={description}
          max={DESCRIPTION_MAX}
          aiReads={DESCRIPTION_AI_READS}
          placeholder="For example: repairs, spare parts and warranty claims"
          onChange={(next) => edit({ description: next })}
        />
      </div>
      <ExampleEmails value={examples} onChange={(next) => edit({ examples: next })} />
      <MailboxPicker
        mailboxes={mailboxes}
        ticked={ticked}
        aiOn={aiPlacesNewMail(aiChoice)}
        aiKnown={aiChoice !== null}
        savedTeam
        onChange={onTicks}
        loading={loading}
        failed={failed}
        reloading={loading && errorUpdateCount > 0 && isFetching}
        onRetry={() => void mailboxQuery.refetch()}
      />
      {removed.length > 0 && (
        <Alert variant="warning" role="status">
          {removed.map((one) => (
            <p key={one.id} className="break-words">
              {removedMailboxText(one.label, one.autoReplyEnabled === false)}
            </p>
          ))}
        </Alert>
      )}
      <div className="space-y-2">
        {missing && <p className="text-xs text-muted-foreground">{missing}</p>}
        <Button
          className="w-full sm:w-auto"
          onClick={() => void onSave()}
          isLoading={busy}
          disabled={busy || !dirty || missing !== null}
          aria-label="Save changes"
        >
          Save changes
        </Button>
        {error && <Alert variant="danger">{error}</Alert>}
        <div aria-live="polite">
          {done && !dirty && (
            <Alert variant="success" role="status">
              Saved.
            </Alert>
          )}
        </div>
      </div>
      <TryEmailPanel
        draft={{
          teamId: team.id,
          name: clean.name,
          description: clean.description,
          exampleMessages: clean.examples,
        }}
        mailboxes={mailboxes}
        ticked={ticked}
        mailboxState={failed ? 'failed' : loading ? 'loading' : 'ready'}
      />
    </section>
  );
};
