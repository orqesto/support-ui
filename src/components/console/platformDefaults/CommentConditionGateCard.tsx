import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Toggle } from '@/components/ui/Toggle';
import { toast } from '@/lib/toast';
import {
  gateKey,
  getGate,
  setGateTrust,
  startGateRun,
  type GateKind,
  type GateNotInUseReason,
  type GateRun,
  type GateTrusted,
  type GateWrong,
  type GateWrongGroup,
} from '@/services/commentConditionGate';

const POLL_MS = 10_000;
const percent = (share?: number): string =>
  share === undefined ? '-' : `${(share * 100).toFixed(1)} %`;
const sameModel = (
  left: { provider: string; model: string },
  right: { provider: string; model: string }
) => left.provider === right.provider && left.model === right.model;

type GroupKey = keyof GateWrong;

/** Per kind: the lists a run's wrong answers fall in, and the words the console uses for them. */
const WRONG_GROUPS: Record<GateKind, readonly (readonly [GroupKey, string])[]> = {
  comment_condition: [
    ['missed', 'Missed the condition'],
    ['wronglyCut', 'Cut without a condition'],
    ['unreadable', 'No answer'],
  ],
  note_split: [
    ['missed', 'Coaching not caught'],
    ['wronglyCut', 'Facts wrongly dropped'],
    ['sayCut', 'Say parts cut'],
    ['unreadable', 'No answer'],
  ],
  cc_recheck: [
    ['missed', 'Missed (draft kept)'],
    ['wronglyCut', 'Asked of us, judged not'],
    ['unreadable', 'No answer'],
  ],
  team_category_pick: [
    ['missed', 'No team or category given'],
    ['wronglyCut', 'Wrong team or category'],
    ['unreadable', 'No answer'],
  ],
};

/**
 * The bar line, per kind: the numbers the backend's gate enforces (gateKinds.ts *_BAR), so the card
 * never shows one kind's bar on another. A new kind must add its own line here.
 */
const BAR_TEXT: Record<GateKind, (fixture: string, heldout: string | null) => string> = {
  comment_condition: (fixture, heldout) =>
    `Bar: ${fixture} test comments: caught ≥ 97 %, cut ≤ 8 %` +
    (heldout ? ` · ${heldout} new comments: caught ≥ 97 %, cut ≤ 12 %` : ''),
  note_split: (fixture, heldout) =>
    `Bar: ${fixture} test notes${heldout ? ` and ${heldout} new notes` : ''}, each set on its own: 0 facts dropped, coaching caught ≥ 95 %, say parts kept ≥ 95 %`,
  cc_recheck: (fixture, heldout) =>
    `Bar: ${fixture} test emails: not-asked caught ≥ 90 %, drafts wrongly dropped ≤ 5 %` +
    (heldout ? ` · ${heldout} new emails: caught ≥ 85 %, dropped ≤ 10 %` : ''),
  team_category_pick: (fixture, heldout) =>
    `Bar: ${fixture} test emails: team and category right ≥ 95 %, wrong pick ≤ 3 %` +
    (heldout ? ` · ${heldout} new emails: right ≥ 92 %, wrong pick ≤ 4 %` : ''),
};

/** The table columns of the run rows, per kind: the same numbers, named for what they measure. */
const COLUMNS: Record<
  GateKind,
  { caught: string; cut: string; kept?: string; team?: string; hCaught: string; hCut: string }
> = {
  comment_condition: {
    caught: 'Caught',
    cut: 'Wrongly cut',
    hCaught: 'Held-out caught',
    hCut: 'Held-out cut',
  },
  note_split: {
    caught: 'Coaching caught',
    cut: 'Facts wrongly dropped',
    kept: 'Say parts kept',
    hCaught: 'Held-out coaching caught',
    hCut: 'Held-out facts wrongly dropped',
  },
  cc_recheck: {
    caught: 'Not-asked caught',
    cut: 'Drafts wrongly dropped',
    hCaught: 'Held-out not-asked caught',
    hCut: 'Held-out drafts wrongly dropped',
  },
  team_category_pick: {
    caught: 'Team and category right',
    cut: 'Wrong pick',
    team: 'Team right',
    hCaught: 'Held-out right',
    hCut: 'Held-out wrong pick',
  },
};

const DEFAULT_TITLE = 'Comment condition check';
const DEFAULT_DESCRIPTION =
  "A model is trusted to judge whether an agent's comment sets a condition only after it passes a fixed test and an admin switches it on. Models that are not trusted keep the current behaviour. Trust applies to the current prompt only: a prompt change needs a new passing run.";

/** The plain words for why the gate no longer uses a stored trust entry. */
const NOT_IN_USE_REASON: Record<Exclude<GateNotInUseReason, 'read_failed'>, string> = {
  no_recorded_effort: 'trusted before effort was recorded',
  effort_changed: 'the reasoning effort changed since the test',
  old_prompt: 'the prompt changed since the test',
};
const NOT_IN_USE = 'Not in use — run the test again';
/**
 * The state of the entry could not be read: a new test run does not fix that, a later read may
 * (review 3 NIT). Worded as the card's own load error.
 */
const NOT_IN_USE_READ_FAILED =
  'Not in use: the state could not be read. Reload the page or try later.';
/** Only an explicit false: an older backend sends no `inUse`, and its entries stay trusted. */
const notInUse = (entry: GateTrusted): boolean => entry.inUse === false;
const notInUseText = (entry: GateTrusted): string => {
  if (entry.notInUseReason === 'read_failed') return NOT_IN_USE_READ_FAILED;
  const reason = entry.notInUseReason
    ? (NOT_IN_USE_REASON as Partial<Record<string, string>>)[entry.notInUseReason]
    : undefined;
  return reason ? `${NOT_IN_USE} (${reason})` : NOT_IN_USE;
};

const groupTitle = (label: string, group: GateWrongGroup): string =>
  group.items.length < group.count
    ? `${label}: ${group.items.length} of ${group.count} shown`
    : `${label}: ${group.count}`;

const count = (size: number) => size.toLocaleString('en-US');

/** How long a finished run took ("4 min 1 s"); a dash while it runs or without an end time. */
const durationOf = (run: { startedAt: string; finishedAt?: string }): string => {
  if (!run.finishedAt) return '-';
  const ms = Date.parse(run.finishedAt) - Date.parse(run.startedAt);
  if (!Number.isFinite(ms) || ms < 0) return '-';
  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes} min ${seconds % 60} s` : `${seconds} s`;
};

/** Each item with a unique row key: an id can repeat in a stored list, so its occurrence counts. */
const keyedById = <T extends { id: string }>(items: T[]) => {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const occurrence = (seen.get(item.id) ?? 0) + 1;
    seen.set(item.id, occurrence);
    return { item, rowKey: `${item.id}#${occurrence}` };
  });
};

/** Collapsed list of the items the model got wrong in one set of its newest run. */
const WrongItems = ({
  wrong,
  title,
  kind,
}: {
  wrong?: GateWrong;
  title: string;
  kind: GateKind;
}) => {
  if (!wrong) return null;
  // A list this run did not write (sayCut on an older run) is left out, never shown as zero.
  const groups = WRONG_GROUPS[kind].flatMap(([key, label]) => {
    const group = wrong[key];
    return group ? [[key, label, group] as const] : [];
  });
  const total = groups.reduce((sum, [, , group]) => sum + group.count, 0);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">{`${title} (${total})`}</summary>
      {groups.map(([key, label, group]) => (
        <div key={key} className="mt-2">
          <p className="font-medium">{groupTitle(label, group)}</p>
          <ul>
            {keyedById(group.items).map(({ item, rowKey }) => (
              <li key={rowKey} className="flex gap-2">
                <span className="font-mono">{item.id}</span>
                <span className="text-muted-foreground">{item.lang}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{item.comment}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </details>
  );
};

export const CommentConditionGateCard = ({
  kind = 'comment_condition',
  title = DEFAULT_TITLE,
  description = DEFAULT_DESCRIPTION,
}: {
  kind?: GateKind;
  title?: string;
  description?: string;
}) => {
  const client = useQueryClient();
  const queryKey = gateKey(kind);
  const columns = COLUMNS[kind];
  const query = useQuery({
    queryKey,
    queryFn: () => getGate(kind),
    refetchInterval: (current) =>
      current.state.data?.runs.some((run) => run.status === 'running') ? POLL_MS : false,
  });
  const refresh = () => client.invalidateQueries({ queryKey });
  const start = useMutation({
    mutationFn: () => startGateRun(kind),
    onSuccess: refresh,
    onError: (error) => {
      toast.failure('start the test run', error);
      void refresh();
    },
  });
  const trust = useMutation({
    mutationFn: (input: { provider: string; model: string; trusted: boolean }) =>
      setGateTrust(kind, input),
    onSuccess: (state) => client.setQueryData(queryKey, state),
    onError: (error) => {
      toast.failure('change the trust switch', error);
      void refresh();
    },
  });
  const state = query.data;
  const runs: GateRun[] = state
    ? [...state.runs].sort(
        (first, second) => Date.parse(second.startedAt) - Date.parse(first.startedAt)
      )
    : [];
  const running = runs.some((run) => run.status === 'running');
  // The newest run of each model decides whether its switch is offered.
  const newest = new Map<string, GateRun>();
  for (const run of runs) {
    const key = `${run.provider}/${run.model}`;
    if (!newest.has(key)) newest.set(key, run);
  }
  // Without a version from the backend (older BE), nothing reads as older.
  const isOlder = (item: { promptVersion?: string }) =>
    Boolean(state?.promptVersion) && item.promptVersion !== state?.promptVersion;
  // The run the server judges a switch-on by: the newest FINISHED run of the model on the
  // current prompt (a running or stale run, or one of an older prompt, does not count).
  const judged = new Map<string, GateRun>();
  for (const run of runs) {
    const key = `${run.provider}/${run.model}`;
    const finished = run.status !== 'running' && run.status !== 'stale';
    if (finished && !isOlder(run) && !judged.has(key)) judged.set(key, run);
  }
  const isTrusted = (run: { provider: string; model: string }) =>
    Boolean(
      state?.trusted.some((entry) => sameModel(entry, run) && !isOlder(entry) && !notInUse(entry))
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{description}</p>
        {query.isError && (
          <p className="text-sm text-destructive">The state could not be loaded.</p>
        )}
        {state && (
          <>
            <p className="text-sm">
              {BAR_TEXT[kind](
                count(state.fixtureSize),
                state.heldoutSize > 0 ? count(state.heldoutSize) : null
              )}
            </p>
            <p className="text-sm">
              Platform model:{' '}
              {state.platformModel
                ? `${state.platformModel.provider} / ${state.platformModel.model}`
                : 'not configured'}
            </p>
            <Button
              disabled={running || start.isPending || !state.platformModel}
              onClick={() => start.mutate()}
            >
              {`Run test (≈${count(state.fixtureSize + state.heldoutSize)} calls on the platform AI)`}
            </Button>
            {runs.length > 0 && (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th>Model</th>
                    <th>Status</th>
                    <th>{columns.caught}</th>
                    <th>{columns.cut}</th>
                    {columns.kept && <th>{columns.kept}</th>}
                    {columns.team && <th>{columns.team}</th>}
                    <th>{columns.hCaught}</th>
                    <th>{columns.hCut}</th>
                    {columns.kept && <th>{`Held-out ${columns.kept.toLowerCase()}`}</th>}
                    <th>Errors</th>
                    <th>Tokens</th>
                    <th>Started</th>
                    <th>Duration</th>
                    <th>Trust</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => {
                    const key = `${run.provider}/${run.model}`;
                    const older = isOlder(run);
                    const passed = run.status === 'passed';
                    // Enabled where the server would allow trust; the newest run of an older
                    // prompt still shows its (disabled) switch, so the reason is visible.
                    const offer =
                      passed && (judged.get(key) === run || (older && newest.get(key) === run));
                    return (
                      <tr key={`${run.provider}/${run.model}/${run.startedAt}`}>
                        <td>{`${run.provider} / ${run.model}`}</td>
                        <td>
                          {run.status}
                          {older && (
                            <Badge variant="secondary" className="ml-2">
                              older prompt
                            </Badge>
                          )}
                        </td>
                        <td>{percent(run.caught)}</td>
                        <td>{percent(run.wronglyCut)}</td>
                        {columns.kept && <td>{percent(run.sayKept)}</td>}
                        {columns.team && <td>{percent(run.teamAccuracy)}</td>}
                        <td>{percent(run.heldout?.caught)}</td>
                        <td>{percent(run.heldout?.wronglyCut)}</td>
                        {columns.kept && <td>{percent(run.heldout?.sayKept)}</td>}
                        <td>{run.errors ?? '-'}</td>
                        <td>{run.tokens ?? '-'}</td>
                        <td>{new Date(run.startedAt).toLocaleString()}</td>
                        <td>{durationOf(run)}</td>
                        <td>
                          {offer && (
                            <Toggle
                              checked={isTrusted(run)}
                              // The server refuses trust from a run of an older prompt.
                              disabled={trust.isPending || older}
                              onChange={(trusted) =>
                                trust.mutate({ provider: run.provider, model: run.model, trusted })
                              }
                              // A stored entry the gate does not use reads "Not trusted" here; its
                              // reason is on the trusted list only: this row may be a fresh
                              // passed run that switching on would trust (review 2 LOW-A).
                              label={isTrusted(run) ? 'Trusted' : 'Not trusted'}
                              ariaLabel={`Trust ${run.model}`}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {[...newest.values()].map((run) => (
              <div key={`${run.provider}/${run.model}`} className="space-y-1">
                {(run.wrong ?? run.heldout?.wrong) && (
                  <p className="text-sm">{`${run.provider} / ${run.model}`}</p>
                )}
                <WrongItems kind={kind} wrong={run.wrong} title="Wrong answers" />
                <WrongItems kind={kind} wrong={run.heldout?.wrong} title="Held-out wrong answers" />
              </div>
            ))}
            <div>
              <h4 className="text-sm font-medium">Trusted models</h4>
              {state.trusted.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  None. Nothing is trusted by default.
                </p>
              ) : (
                <ul className="text-sm">
                  {state.trusted.map((entry) => (
                    <li
                      key={`${entry.provider}/${entry.model}`}
                      className="flex items-center gap-2"
                    >
                      <div>
                        <span>
                          {`${entry.provider} / ${entry.model} - switched on by user ${entry.by} on ${new Date(entry.at).toLocaleString()}`}
                          {notInUse(entry)
                            ? ` - ${notInUseText(entry)}`
                            : isOlder(entry) && ' (older prompt, not in use)'}
                        </span>
                        {entry.decisions && (
                          <p className="text-xs text-muted-foreground">
                            {`Since trust: ${count(entry.decisions.judged)} judge calls · condition found in ${count(entry.decisions.condition)} · no answer ${count(entry.decisions.noAnswer)}`}
                            {(entry.decisions.refused ?? 0) > 0 &&
                              ` · not sent (AI budget or claim error) ${count(entry.decisions.refused ?? 0)}`}
                          </p>
                        )}
                      </div>
                      {/* Switching off never depends on the newest run: a trusted model whose
                          latest run failed, errored or went stale must still be revocable. */}
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={trust.isPending}
                        aria-label={`Switch off ${entry.model}`}
                        onClick={() =>
                          trust.mutate({
                            provider: entry.provider,
                            model: entry.model,
                            trusted: false,
                          })
                        }
                      >
                        Switch off
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
};
