import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Disclosure } from '@/components/ui/Disclosure';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import { Spinner } from '@/components/ui/Spinner';
import { useDepartments } from '@/hooks/useDepartments';
import { departmentService } from '@/services/department.service';
import { getApiErrorMessage, getErrorStatus } from '@/lib/errorMessages';
import { TEAMS_LIST_PATH } from '@/lib/teamsListPath';
import {
  RolesHeldError,
  TeamNotReturnedError,
  teamBuilderService,
  type ApplyResult,
  type HeldRole,
  type MailboxOption,
  type PresetRef,
  type PresetView,
  type WorkspaceLibraryItem,
} from '../../services/teamBuilder.service';
import { PRESET_COLORS } from '../presetColors';
import { ApplyResultSummary } from './ApplyResultSummary';
import { ExampleEmails } from './ExampleEmails';
import { LeaveGuard } from './LeaveGuard';
import { LibraryPicker } from './LibraryPicker';
import { LimitedText } from './LimitedText';
import { MailboxPicker } from './MailboxPicker';
import { PresetRules } from './PresetRules';
import { RemoveWorkspacePreset } from './RemoveWorkspacePreset';
import { RolesHeldDialog } from './RolesHeldDialog';
import { TryEmailPanel } from './TryEmailPanel';
import {
  aiChoiceOffText,
  aiPlacesNewMail,
  ALL_SWITCHED_OFF_TEXT,
  cleanExamples,
  cutText,
  DESCRIPTION_AI_READS,
  DESCRIPTION_MAX,
  DESCRIPTION_MIN_TO_LINK,
  descriptionOnlyText,
  NAME_MAX,
  NO_MAILBOX_TEXT,
  TEAM_ROLE_LABELS,
} from './teamLabels';
import { teamPagePath } from './teamPaths';

const BLANK = 'blank';
/** The backend's new-team notice key (ApplyResultSummary shows its text). */
const NEW_TEAM_NOTICE = 'rules_only_until_traffic';
const NO_ROUTING_RULES = 'NO_ROUTING_RULES';
const NO_RULES_YET_TEXT =
  'This team has no rules yet. Add rules from the library on its page; it learns from real mail once threads reach it.';
const PRESET_NOT_APPLIED_TEXT =
  'The preset was not applied because its roles are held. Apply it from this page.';

const TEAM_NOT_RETURNED_TEXT =
  'The team was probably created, but the reply did not include it. Check the teams list before trying again.';
const MAILBOXES_NOT_SAVED_TEXT = 'The team was created, but its mailboxes could not be linked.';
const NEEDS_TEXT = `To link mailboxes, describe what this team handles (at least ${DESCRIPTION_MIN_TO_LINK} characters)`;
const NEEDS_TEXT_BLANK = `${NEEDS_TEXT}, or pick a routing rule under Advanced, or start from a preset with routing rules. Or untick all mailboxes.`;
const NEEDS_TEXT_PRESET = `${NEEDS_TEXT}: this preset has no routing rules. Or untick all mailboxes.`;
const KEPT_TEXT = 'Nothing was created. The roles stay where they are.';
const PRESETS_FAILED_TEXT = 'The presets could not be loaded.';

const rulesCount = (count: number): string => `${count} ${count === 1 ? 'rule' : 'rules'}`;

/** The backend reason, ended with a full stop when it has none, so the next sentence reads right. */
const sentence = (text: string): string =>
  /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;

const rulesNotAddedText = (reason?: string): string =>
  `The team was created, but its rules could not be added.${reason ? ` ${sentence(reason)}` : ''} Open the team to add them.`;

type Created = {
  teamId: number;
  result: ApplyResult | null;
  notice: string | null;
  warnings: string[];
};
/** What the done screen says about the team, fixed when it was created. */
type Made = {
  described: boolean;
  aiOn: boolean;
  hasMailbox: boolean;
  /** Mailboxes are ticked, and all of them are switched off. */
  allOff: boolean;
  /** For a described team without routing rules. */
  descriptionOnly: string;
};
type Held = { heldRoles: HeldRole[]; teamId: number | null };

const refOf = (preset: PresetView): PresetRef => ({ scope: preset.scope, id: preset.id });
const presetKey = (preset: PresetView): string => `${preset.scope}:${preset.id}`;

/** A refusal (4xx) means nothing was written; after any other failure nobody knows. */
const createFailedText = (err: unknown, reason: string): string => {
  const status = getErrorStatus(err) ?? 0;
  return status >= 400 && status < 500 ? `${sentence(reason)} Nothing was created.` : reason;
};

type TeamColor = { id: number; color?: string | null };
type BuilderProps = {
  focusName: boolean;
  /** Teams made here before; the list may not have them yet. */
  earlier: TeamColor[];
  onAnother: (made: TeamColor) => void;
};

/** The first ready-made color that the fewest teams use. */
const freeColor = (teams: TeamColor[]): string => {
  // A team without a color is shown in the first one.
  const taken = teams.map((one) => (one.color ?? PRESET_COLORS[0]).toLowerCase());
  const uses = PRESET_COLORS.map((color) => taken.filter((one) => one === color).length);
  return PRESET_COLORS[uses.indexOf(Math.min(...uses))];
};

/** The New team page; "Add another team" starts it again from empty. */
export const NewTeamBuilder = () => {
  const [round, setRound] = useState(0);
  const [earlier, setEarlier] = useState<TeamColor[]>([]);
  return (
    <TeamBuilder
      key={round}
      focusName={round > 0}
      earlier={earlier}
      onAnother={(team) => {
        setEarlier((before) => [...before, team]);
        setRound((one) => one + 1);
      }}
    />
  );
};

/**
 * The New team page: name, what it handles, example emails, mailboxes, a preset or blank, and the
 * rules and colour under Advanced. Try an email asks about the fields as they are.
 */
const TeamBuilder = ({ focusName, earlier, onAnother }: BuilderProps) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    data: presets = [],
    isLoading,
    isError: presetsFailed,
    error: presetsError,
  } = useQuery({
    queryKey: ['team-presets'],
    queryFn: () => teamBuilderService.listPresets(),
  });
  const mailboxQuery = useQuery({
    queryKey: ['team-builder-mailboxes'],
    queryFn: () => teamBuilderService.listMailboxes(),
    // A mailbox connected a moment ago must be here.
    staleTime: 0,
  });
  const [choice, setChoice] = useState(BLANK);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // A preset fills only what the admin did not type.
  const [nameTyped, setNameTyped] = useState(false);
  const [descriptionTyped, setDescriptionTyped] = useState(false);
  const [examples, setExamples] = useState<string[]>([]);
  // null = no fresh answer yet. Set once from it; a later refetch never changes the ticks.
  const [tickedIds, setTickedIds] = useState<number[] | null>(null);
  const [ticksTouched, setTicksTouched] = useState(false);
  // Started unticked, and not ticked by the admin since.
  const [leftOut, setLeftOut] = useState<number[]>([]);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [advancedSeen, setAdvancedSeen] = useState(false);
  // null = not chosen by the admin.
  const [chosenColor, setChosenColor] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [pickedRouting, setPickedRouting] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [kept, setKept] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  // A create answered without its team: it probably exists, so a second click must not make another.
  const [maybeCreated, setMaybeCreated] = useState(false);
  const inFlight = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusName) nameRef.current?.focus();
  }, [focusName]);
  const { data: teams = [] } = useDepartments({ includeInactive: true });
  const color =
    chosenColor ??
    freeColor([...teams, ...earlier.filter((made) => !teams.some((one) => one.id === made.id))]);

  const preset = presets.find((one) => presetKey(one) === choice) ?? null;
  const trimmed = name.trim();
  const trimmedDescription = description.trim();
  const exampleMessages = cleanExamples(examples);
  const {
    data: mailboxData,
    isFetching,
    isFetchedAfterMount,
    isError,
    errorUpdateCount,
  } = mailboxQuery;
  const mailboxesFailed = tickedIds === null && isError && isFetchedAfterMount && !isFetching;
  const mailboxesLoading = tickedIds === null && !mailboxesFailed;
  const mailboxes = tickedIds === null ? [] : (mailboxData?.mailboxes ?? []);
  const aiChoice = tickedIds === null ? null : (mailboxData?.aiChoice ?? null);
  const aiOn = aiPlacesNewMail(aiChoice);
  const aiOffText = aiChoiceOffText(aiChoice);
  const ticked = mailboxes.map((one) => one.id).filter((id) => tickedIds?.includes(id));

  useEffect(() => {
    // Not from a stale cached list, nor one kept after a failed load.
    if (tickedIds !== null || !mailboxData || isFetching || isError || !isFetchedAfterMount) return;
    const aiSorts = aiPlacesNewMail(mailboxData.aiChoice);
    // Without the AI, a second team on a single-team mailbox leaves unmatched mail waiting: the
    // admin ticks such a mailbox on purpose.
    const tickedAtStart = (one: MailboxOption): boolean =>
      one.enabled && (aiSorts || one.activeTeams !== 1);
    const starting = mailboxData.mailboxes.filter(tickedAtStart).map((one) => one.id);
    setTickedIds(starting);
    setLeftOut(mailboxData.mailboxes.map((one) => one.id).filter((id) => !starting.includes(id)));
  }, [tickedIds, mailboxData, isFetching, isError, isFetchedAfterMount]);

  const live = mailboxes.some((one) => one.enabled && ticked.includes(one.id));
  const descriptionOnly = descriptionOnlyText(aiChoice, live);
  const describes = trimmedDescription.length >= DESCRIPTION_MIN_TO_LINK;
  const hasRoutingRules = preset ? (preset.flowCounts.routing ?? 0) > 0 : pickedRouting.size > 0;
  const linkBlocked = ticked.length > 0 && !describes && !hasRoutingRules;

  // A team that may exist already is not lost by leaving.
  const dirty =
    !maybeCreated &&
    (trimmed !== '' ||
      trimmedDescription !== '' ||
      exampleMessages.length > 0 ||
      choice !== BLANK ||
      picked.size > 0 ||
      chosenColor !== null ||
      ticksTouched);

  /** Why Create cannot be pressed yet, said before the click. */
  const missing = (): string | null => {
    if (!trimmed) return 'Enter a team name.';
    if (mailboxesLoading) return 'The mailboxes are loading.';
    if (linkBlocked) return preset ? NEEDS_TEXT_PRESET : NEEDS_TEXT_BLANK;
    return null;
  };
  const missingText = missing();
  const ready = missingText === null;

  /** What both creates send besides the name and colour; an empty part is left out. */
  const plainWords = {
    ...(trimmedDescription ? { description: trimmedDescription } : {}),
    ...(exampleMessages.length > 0 ? { exampleMessages } : {}),
  };
  const sourceLinks = ticked.map((messageSourceId) => ({ messageSourceId }));

  const startFrom = (next: string) => {
    setChoice(next);
    // An emptied field counts as "typed nothing".
    const chosen = presets.find((one) => presetKey(one) === next);
    if (!nameTyped || !trimmed) {
      setName(cutText(chosen?.name ?? '', NAME_MAX));
      setNameTyped(false);
    }
    if (!descriptionTyped || !trimmedDescription) {
      setDescription(cutText(chosen?.description ?? '', DESCRIPTION_MAX));
      setDescriptionTyped(false);
    }
  };

  const onPick = (next: Set<number>, toggled: WorkspaceLibraryItem) => {
    setPicked(next);
    if (toggled.flow !== 'routing') return;
    setPickedRouting((before) => {
      const after = new Set(before);
      if (next.has(toggled.id)) after.add(toggled.id);
      else after.delete(toggled.id);
      return after;
    });
  };

  /** One request at a time: a second click while one is out does nothing. */
  const run = async (work: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setKept(false);
    try {
      await work();
    } catch (err) {
      // A 2xx without the team: it most likely exists, so never say it could not be created.
      if (err instanceof TeamNotReturnedError) {
        void queryClient.invalidateQueries({ queryKey: ['departments'] });
        setMaybeCreated(true);
        setError(TEAM_NOT_RETURNED_TEXT);
        return;
      }
      const reason = getApiErrorMessage(err) ?? 'The team could not be created.';
      setError(createFailedText(err, reason));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  /** Fixes what the done screen says (a link that failed has its own error there). */
  const teamMade = () => {
    // The color it was made with, whatever the list says later.
    setChosenColor(color);
    setMade({
      described: describes,
      aiOn,
      hasMailbox: ticked.length > 0,
      allOff: ticked.length > 0 && !live,
      descriptionOnly,
    });
  };

  /** Linking failed: whether the ticked mailboxes are on no longer matters. */
  const notLinked = () => setMade((before) => before && { ...before, allOff: false });

  const createFromPreset = (chosen: PresetView, moveRoles: boolean) =>
    run(async () => {
      try {
        const res = await teamBuilderService.createFromPreset({
          preset: refOf(chosen),
          name: trimmed,
          color,
          ...plainWords,
          ...(sourceLinks.length > 0 ? { sourceLinks } : {}),
          ...(moveRoles ? { moveRoles: true } : {}),
        });
        void queryClient.invalidateQueries({ queryKey: ['departments'] });
        setHeld(null);
        teamMade();
        if ('error' in res.apply) {
          if (res.apply.error === 'ROLES_HELD') {
            // A race: the team exists, the roles were taken meanwhile.
            setCreated({ teamId: res.team.id, result: null, notice: null, warnings: [] });
            setHeld({ heldRoles: res.apply.heldRoles ?? [], teamId: res.team.id });
            return;
          }
          setCreated({ teamId: res.team.id, result: null, notice: null, warnings: [] });
          setError(rulesNotAddedText());
          return;
        }
        setCreated({
          teamId: res.team.id,
          result: res.apply,
          notice: res.notice,
          // "No mail reaches this team" is not true of a team the AI can choose by its description.
          warnings: res.warnings.map((warning) =>
            warning === NO_ROUTING_RULES && describes ? descriptionOnly : warning
          ),
        });
      } catch (err) {
        if (err instanceof RolesHeldError) {
          setHeld({ heldRoles: err.heldRoles, teamId: null });
          return;
        }
        throw err;
      }
    });

  const createBlank = () =>
    run(async () => {
      // The backend links mailboxes at create only for a described team; library rules come after.
      const linkAtCreate = describes && sourceLinks.length > 0;
      const team = await departmentService.create({
        name: trimmed,
        color,
        ...plainWords,
        ...(linkAtCreate ? { sourceLinks } : {}),
      });
      if (typeof team?.id !== 'number') throw new TeamNotReturnedError();
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
      teamMade();
      const ids = [...picked];
      // The team exists from here on; the done screen waits for the answers (the button is busy).
      let result: ApplyResult | null = null;
      if (ids.length > 0) {
        try {
          result = await teamBuilderService.applyItems(team.id, ids);
        } catch (err) {
          if (!linkAtCreate) notLinked();
          setCreated({ teamId: team.id, result: null, notice: null, warnings: [] });
          setError(
            `${rulesNotAddedText(getApiErrorMessage(err))}${
              sourceLinks.length > 0 && !linkAtCreate ? ' Its mailboxes are not linked.' : ''
            }`
          );
          return;
        }
      }
      if (sourceLinks.length > 0 && !linkAtCreate) {
        try {
          await teamBuilderService.setMailboxes(team.id, ticked);
        } catch (err) {
          notLinked();
          const reason = getApiErrorMessage(err);
          setError(`${MAILBOXES_NOT_SAVED_TEXT}${reason ? ` ${sentence(reason)}` : ''}`);
        }
      }
      const failedRouting = result?.failed.filter((one) => one.flow === 'routing').length ?? 0;
      const noRouting = result !== null && pickedRouting.size <= failedRouting;
      setCreated({
        teamId: team.id,
        result,
        notice: null,
        warnings: noRouting ? [describes ? descriptionOnly : NO_ROUTING_RULES] : [],
      });
    });

  const onCreate = () => {
    if (!ready || maybeCreated) return;
    if (preset) void createFromPreset(preset, false);
    else void createBlank();
  };

  const onMove = () => {
    if (!held || !preset) return;
    if (held.teamId === null) {
      void createFromPreset(preset, true);
      return;
    }
    const teamId = held.teamId;
    void run(async () => {
      try {
        const result = await teamBuilderService.applyPreset(teamId, refOf(preset), true);
        setHeld(null);
        setCreated({ teamId, result, notice: null, warnings: [] });
      } catch (err) {
        // The team exists: close the dialog and say so inline (a second ROLES_HELD has no reason).
        setHeld(null);
        setError(
          rulesNotAddedText(err instanceof RolesHeldError ? undefined : getApiErrorMessage(err))
        );
      }
    });
  };

  const onKeep = () => {
    if (held && held.teamId !== null) {
      navigate(teamPagePath(held.teamId), { state: { notice: PRESET_NOT_APPLIED_TEXT } });
      return;
    }
    setError(null);
    setHeld(null);
    setKept(true);
  };

  const heldDialog = (
    <RolesHeldDialog
      open={held !== null}
      heldRoles={held?.heldRoles ?? []}
      busy={busy}
      error={held ? error : null}
      onMove={onMove}
      onKeep={onKeep}
    />
  );

  if (created) {
    const described = made?.described === true;
    const noMailbox = made?.hasMailbox === false;
    // One sentence for a described team no mail can reach; its other notes would not be true.
    const unreachable = described && noMailbox;
    const notice = created.notice ?? NEW_TEAM_NOTICE;
    // With the AI on, a described team does not start "with rules only".
    const noticeIsFalse = notice === NEW_TEAM_NOTICE && described && made?.aiOn === true;
    return (
      <div className="space-y-4" data-testid="new-team-done">
        {error && <Alert variant="danger">{error}</Alert>}
        {created.result && (
          <ApplyResultSummary
            result={created.result}
            // Every team made here is new: a reply without the notice (from scratch, a race) still
            // gets it, so the admin is never left reading an idle team as "the AI doesn't work".
            notice={unreachable || noticeIsFalse ? null : notice}
            warnings={unreachable ? [] : created.warnings}
          />
        )}
        {!created.result && !error && !held && (
          <Alert variant="success" role="status">
            The team was created.
          </Alert>
        )}
        {/* No result = the team got no rules (none picked, or a race). The error above, when
            there is one, already says what to do; otherwise say the team is empty. */}
        {!created.result && !error && !held && !unreachable && (
          <Alert variant="info" role="status">
            {described ? made.descriptionOnly : NO_RULES_YET_TEXT}
          </Alert>
        )}
        {noMailbox && (
          <Alert variant="warning" role="status">
            {unreachable ? NO_MAILBOX_TEXT : 'No mailbox is linked, so this team gets no new mail.'}
          </Alert>
        )}
        {made?.allOff && (
          <Alert variant="warning" role="status">
            {ALL_SWITCHED_OFF_TEXT}
          </Alert>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => navigate(teamPagePath(created.teamId))}>Open the team</Button>
          <Button variant="outline" onClick={() => onAnother({ id: created.teamId, color })}>
            Add another team
          </Button>
          <Button variant="outline" onClick={() => navigate(TEAMS_LIST_PATH)}>
            Back to Teams
          </Button>
        </div>
        {heldDialog}
      </div>
    );
  }

  const summary = preset
    ? `${rulesCount(preset.itemCount)} from ${preset.name}`
    : picked.size > 0
      ? `${rulesCount(picked.size)} picked`
      : null;

  return (
    <LeaveGuard
      dirty={dirty}
      description="This team is not created yet. Leaving now discards what you entered."
    >
      <div className="space-y-6" data-testid="new-team-form">
        {aiOffText && (
          <Alert variant="info" role="status">
            {aiOffText}
          </Alert>
        )}

        <div>
          <Label htmlFor="new-team-name">Team name</Label>
          <LimitedText
            id="new-team-name"
            inputRef={nameRef}
            value={name}
            max={NAME_MAX}
            counter={false}
            onChange={(next) => {
              setName(next);
              setNameTyped(true);
            }}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="new-team-description">What does it handle?</Label>
          <LimitedText
            id="new-team-description"
            describedBy="new-team-description-hint"
            rows={3}
            value={description}
            max={DESCRIPTION_MAX}
            aiReads={DESCRIPTION_AI_READS}
            placeholder="For example: repairs, spare parts and warranty claims"
            onChange={(next) => {
              setDescription(next);
              setDescriptionTyped(true);
            }}
          />
          <p id="new-team-description-hint" className="text-xs text-muted-foreground">
            Use plain words. When AI sorts your mail, it reads the first 400 characters.
          </p>
        </div>

        <ExampleEmails value={examples} onChange={setExamples} />

        <MailboxPicker
          mailboxes={mailboxes}
          ticked={ticked}
          aiOn={aiOn}
          leftOut={leftOut}
          onChange={(next) => {
            setTickedIds(next);
            setTicksTouched(true);
            setLeftOut((before) => before.filter((id) => !next.includes(id)));
          }}
          aiKnown={aiChoice !== null}
          loading={mailboxesLoading}
          failed={mailboxesFailed}
          reloading={mailboxesLoading && errorUpdateCount > 0 && isFetching}
          onRetry={() => void mailboxQuery.refetch()}
        />

        <section className="space-y-2">
          <Select
            label="Start from"
            hint="Blank is fine. A ready-made team fills in the fields for you."
            value={preset ? choice : BLANK}
            onChange={startFrom}
            options={[
              { value: BLANK, label: 'Blank' },
              ...presets.map((one) => ({ value: presetKey(one), label: one.name })),
            ]}
          />
          {isLoading && <Spinner />}
          {presetsFailed && (
            <Alert variant="danger">
              {getApiErrorMessage(presetsError) ?? PRESETS_FAILED_TEXT}
            </Alert>
          )}
          {preset && (
            <div className="space-y-1" data-testid="chosen-preset">
              <p className="text-xs text-muted-foreground">{preset.description}</p>
              <div className="flex flex-wrap gap-1">
                {preset.roles.map((role) => (
                  <Badge key={role} variant="secondary">
                    {TEAM_ROLE_LABELS[role]}
                  </Badge>
                ))}
              </div>
              <PresetRules key={`rules:${presetKey(preset)}`} preset={preset} />
              <RemoveWorkspacePreset key={presetKey(preset)} preset={preset} disabled={busy} />
            </div>
          )}
        </section>

        <Disclosure
          title="Advanced"
          summary="Rules from the library and the team color"
          open={advancedOpen}
          onOpenChange={(next) => {
            setAdvancedOpen(next);
            if (next) setAdvancedSeen(true);
          }}
        >
          <Input
            type="color"
            label="Team color"
            value={color}
            onChange={(event) => setChosenColor(event.target.value)}
            className="p-1 w-10 h-9"
          />
          {preset ? (
            <p className="text-sm text-muted-foreground">
              The rules come from the preset. You can add more on the team's page.
            </p>
          ) : (
            // Loaded on the first opening; kept after, so the ticks stay.
            advancedSeen && <LibraryPicker selected={picked} onChange={onPick} />
          )}
        </Disclosure>

        <TryEmailPanel
          draft={{ name: trimmed, description: trimmedDescription, exampleMessages }}
          mailboxes={mailboxes}
          ticked={ticked}
          mailboxState={mailboxesFailed ? 'failed' : mailboxesLoading ? 'loading' : 'ready'}
          note={
            preset || picked.size > 0
              ? "The new team's rules are not counted in a try, only its name, description and examples."
              : undefined
          }
        />

        <section className="space-y-3">
          {summary && <p className="text-sm">{summary}</p>}
          {/* While the roles dialog is open it shows the error itself. */}
          {error && !held && <Alert variant="danger">{error}</Alert>}
          {kept && (
            <Alert variant="info" role="status">
              {KEPT_TEXT}
            </Alert>
          )}
          {missingText && (
            <p id="new-team-missing" className="text-sm text-muted-foreground" aria-live="polite">
              {missingText}
            </p>
          )}
          <Button
            className="w-full sm:w-auto"
            onClick={onCreate}
            isLoading={busy}
            disabled={busy || !ready || maybeCreated}
            aria-describedby={missingText ? 'new-team-missing' : undefined}
          >
            Create team
          </Button>
        </section>
        {heldDialog}
      </div>
    </LeaveGuard>
  );
};
