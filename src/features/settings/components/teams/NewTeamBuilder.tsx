import { useRef, useState } from 'react';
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
import { Textarea } from '@/components/ui/Textarea';
import { departmentService } from '@/services/department.service';
import { getApiErrorMessage } from '@/lib/errorMessages';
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
import { ApplyResultSummary } from './ApplyResultSummary';
import { ExampleEmails } from './ExampleEmails';
import { LibraryPicker } from './LibraryPicker';
import { MailboxPicker } from './MailboxPicker';
import { RemoveWorkspacePreset } from './RemoveWorkspacePreset';
import { RolesHeldDialog } from './RolesHeldDialog';
import { TryEmailPanel } from './TryEmailPanel';
import {
  aiChoiceOffText,
  aiPlacesNewMail,
  cleanExamples,
  DESCRIPTION_MAX,
  DESCRIPTION_MIN_TO_LINK,
  DESCRIPTION_ONLY_TEXT,
  TEAM_ROLE_LABELS,
} from './teamLabels';
import { teamPagePath } from './teamPaths';

const NAME_MAX = 100;
const DEFAULT_COLOR = '#6366f1';
const BLANK = 'blank';
/** The backend's new-team notice key (ApplyResultSummary shows its text). */
const NEW_TEAM_NOTICE = 'rules_only_until_traffic';
const NO_ROUTING_RULES = 'NO_ROUTING_RULES';
const NO_RULES_YET_TEXT =
  'This team has no rules yet. Add rules from the library on its page; it learns from real mail once threads reach it.';
const PRESET_NOT_APPLIED_TEXT =
  'The preset was not applied because its roles are held. Apply it from this page.';

/** Team slug from its name: lowercase, runs of other characters become "-", at most 50. */
export const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '') || 'team';

const TEAM_NOT_RETURNED_TEXT =
  'The team was probably created, but the reply did not include it. Check the teams list before trying again.';
const MAILBOXES_NOT_SAVED_TEXT = 'The team was created, but its mailboxes could not be linked.';
const NEEDS_TEXT = `To link mailboxes, describe what this team handles (at least ${DESCRIPTION_MIN_TO_LINK} characters)`;
const NEEDS_TEXT_BLANK = `${NEEDS_TEXT}, or pick a routing rule under Advanced, or start from a preset with routing rules. Or untick all mailboxes.`;
const NEEDS_TEXT_PRESET = `${NEEDS_TEXT}: this preset has no routing rules. Or untick all mailboxes.`;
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
type Held = { heldRoles: HeldRole[]; teamId: number | null };

const refOf = (preset: PresetView): PresetRef => ({ scope: preset.scope, id: preset.id });
const presetKey = (preset: PresetView): string => `${preset.scope}:${preset.id}`;

/** A typed text wins, an empty one included; else the preset's, cut to the field's limit. */
const typedOr = (typed: string | null, fromPreset: string | undefined, max: number): string =>
  typed ?? (fromPreset ?? '').slice(0, max);

/**
 * The New team page: name, what it handles, example emails, mailboxes, a preset or blank, and the
 * rules and colour under Advanced. Try an email asks about the fields as they are.
 */
export const NewTeamBuilder = () => {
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
  // null = the admin typed nothing, so a preset may fill it.
  const [typedName, setTypedName] = useState<string | null>(null);
  const [typedDescription, setTypedDescription] = useState<string | null>(null);
  const [examples, setExamples] = useState<string[]>([]);
  // null = not touched: see tickedAtStart.
  const [tickedIds, setTickedIds] = useState<number[] | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [advancedSeen, setAdvancedSeen] = useState(false);
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [pickedRouting, setPickedRouting] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  // A create answered without its team: it probably exists, so a second click must not make another.
  const [maybeCreated, setMaybeCreated] = useState(false);
  const inFlight = useRef(false);

  const preset = presets.find((one) => presetKey(one) === choice) ?? null;
  const name = typedOr(typedName, preset?.name, NAME_MAX);
  const description = typedOr(typedDescription, preset?.description, DESCRIPTION_MAX);
  const trimmed = name.trim();
  const trimmedDescription = description.trim();
  const exampleMessages = cleanExamples(examples);
  const mailboxes = mailboxQuery.data?.mailboxes ?? [];
  const aiChoice = mailboxQuery.data?.aiChoice ?? null;
  const aiOn = aiPlacesNewMail(aiChoice);
  const aiOffText = aiChoiceOffText(aiChoice);
  // Without the AI, a second team on a single-team mailbox leaves unmatched mail waiting: the
  // admin ticks such a mailbox on purpose.
  const tickedAtStart = (one: MailboxOption): boolean =>
    one.enabled && (aiOn || one.activeTeams !== 1);
  const ticked = mailboxes
    .filter((one) => (tickedIds === null ? tickedAtStart(one) : tickedIds.includes(one.id)))
    .map((one) => one.id);
  const describes = trimmedDescription.length >= DESCRIPTION_MIN_TO_LINK;
  const hasRoutingRules = preset ? (preset.flowCounts.routing ?? 0) > 0 : pickedRouting.size > 0;
  const linkBlocked = ticked.length > 0 && !describes && !hasRoutingRules;

  /** Why Create cannot be pressed yet, said before the click. */
  const missing = (): string | null => {
    if (!trimmed) return 'Enter a team name.';
    if (mailboxQuery.isLoading) return 'The mailboxes are loading.';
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
    if (!typedName?.trim()) setTypedName(null);
    if (!typedDescription?.trim()) setTypedDescription(null);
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
      setError(getApiErrorMessage(err) ?? 'The team could not be created.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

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
            warning === NO_ROUTING_RULES && describes ? DESCRIPTION_ONLY_TEXT : warning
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
        slug: slugOf(trimmed),
        color,
        ...plainWords,
        ...(linkAtCreate ? { sourceLinks } : {}),
      });
      if (typeof team?.id !== 'number') throw new TeamNotReturnedError();
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
      const ids = [...picked];
      // The team exists from here on; the done screen waits for the answers (the button is busy).
      let result: ApplyResult | null = null;
      if (ids.length > 0) {
        try {
          result = await teamBuilderService.applyItems(team.id, ids);
        } catch (err) {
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
          const reason = getApiErrorMessage(err);
          setError(`${MAILBOXES_NOT_SAVED_TEXT}${reason ? ` ${sentence(reason)}` : ''}`);
        }
      }
      setCreated({ teamId: team.id, result, notice: null, warnings: [] });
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
    return (
      <div className="space-y-4" data-testid="new-team-done">
        {error && <Alert variant="danger">{error}</Alert>}
        {created.result && (
          <ApplyResultSummary
            result={created.result}
            // Every team made here is new: a reply without the notice (from scratch, a race) still
            // gets it, so the admin is never left reading an idle team as "the AI doesn't work".
            notice={created.notice ?? NEW_TEAM_NOTICE}
            warnings={created.warnings}
          />
        )}
        {!created.result && !error && !held && (
          <Alert variant="success" role="status">
            The team was created.
          </Alert>
        )}
        {/* No result = the team got no rules (none picked, or a race). The error above, when
            there is one, already says what to do; otherwise say the team is empty. */}
        {!created.result && !error && !held && (
          <Alert variant="info" role="status">
            {describes ? DESCRIPTION_ONLY_TEXT : NO_RULES_YET_TEXT}
          </Alert>
        )}
        {ticked.length === 0 && (
          <Alert variant="warning" role="status">
            No mailbox is linked, so this team gets no new mail.
          </Alert>
        )}
        <Button onClick={() => navigate(teamPagePath(created.teamId))}>Open the team</Button>
        {heldDialog}
      </div>
    );
  }

  const summary = preset
    ? `${rulesCount(preset.itemCount)} from ${preset.name}`
    : `${rulesCount(picked.size)} picked`;

  return (
    <div className="space-y-6">
      {aiOffText && (
        <Alert variant="info" role="status">
          {aiOffText}
        </Alert>
      )}

      <div>
        <Label htmlFor="new-team-name">Team name</Label>
        <Input
          id="new-team-name"
          value={name}
          maxLength={NAME_MAX}
          onChange={(event) => setTypedName(event.target.value)}
        />
      </div>

      <div className="space-y-1">
        <Label htmlFor="new-team-description">What does it handle?</Label>
        <Textarea
          id="new-team-description"
          aria-describedby="new-team-description-hint"
          rows={3}
          value={description}
          maxLength={DESCRIPTION_MAX}
          placeholder="For example: repairs, spare parts and warranty claims"
          onChange={(event) => setTypedDescription(event.target.value)}
        />
        <p id="new-team-description-hint" className="text-xs text-muted-foreground">
          Use plain words. The AI reads the first 400 characters. {description.length} of{' '}
          {DESCRIPTION_MAX} characters used.
        </p>
      </div>

      <ExampleEmails value={examples} onChange={setExamples} />

      <MailboxPicker
        mailboxes={mailboxes}
        ticked={ticked}
        aiOn={aiOn}
        onChange={setTickedIds}
        loading={mailboxQuery.isLoading}
        failed={mailboxQuery.isError && !mailboxQuery.data}
        onRetry={() => void mailboxQuery.refetch()}
      />

      <section className="space-y-2">
        <Select
          label="Start from"
          value={preset ? choice : BLANK}
          onChange={startFrom}
          options={[
            { value: BLANK, label: 'Blank' },
            ...presets.map((one) => ({ value: presetKey(one), label: one.name })),
          ]}
        />
        {isLoading && <Spinner />}
        {presetsFailed && (
          <Alert variant="danger">{getApiErrorMessage(presetsError) ?? PRESETS_FAILED_TEXT}</Alert>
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
          onChange={(event) => setColor(event.target.value)}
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
        note={
          preset || picked.size > 0
            ? "The new team's rules are not counted in a try, only its name, description and examples."
            : undefined
        }
      />

      <section className="space-y-3">
        <p className="text-sm">{summary}</p>
        {/* While the roles dialog is open it shows the error itself. */}
        {error && !held && <Alert variant="danger">{error}</Alert>}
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
  );
};
