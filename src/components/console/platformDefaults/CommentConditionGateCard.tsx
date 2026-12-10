import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Toggle } from '@/components/ui/Toggle';
import { toast } from '@/lib/toast';
import {
  commentConditionGateKey,
  getCommentConditionGate,
  setCommentConditionTrust,
  startCommentConditionRun,
  type GateRun,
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

const WRONG_GROUPS = [
  ['missed', 'Missed the condition'],
  ['wronglyCut', 'Cut without a condition'],
  ['unreadable', 'No answer'],
] as const;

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
const WrongItems = ({ wrong, title }: { wrong?: GateWrong; title: string }) => {
  if (!wrong) return null;
  const total = WRONG_GROUPS.reduce((sum, [key]) => sum + wrong[key].count, 0);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">{`${title} (${total})`}</summary>
      {WRONG_GROUPS.map(([key, label]) => (
        <div key={key} className="mt-2">
          <p className="font-medium">{groupTitle(label, wrong[key])}</p>
          <ul>
            {keyedById(wrong[key].items).map(({ item, rowKey }) => (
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

export const CommentConditionGateCard = () => {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: commentConditionGateKey,
    queryFn: getCommentConditionGate,
    refetchInterval: (current) =>
      current.state.data?.runs.some((run) => run.status === 'running') ? POLL_MS : false,
  });
  const refresh = () => client.invalidateQueries({ queryKey: commentConditionGateKey });
  const start = useMutation({
    mutationFn: startCommentConditionRun,
    onSuccess: refresh,
    onError: (error) => {
      toast.failure('start the test run', error);
      void refresh();
    },
  });
  const trust = useMutation({
    mutationFn: setCommentConditionTrust,
    onSuccess: (state) => client.setQueryData(commentConditionGateKey, state),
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
    Boolean(state?.trusted.some((entry) => sameModel(entry, run) && !isOlder(entry)));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" />
          Comment condition check
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          A model is trusted to judge whether an agent&apos;s comment sets a condition only after it
          passes a fixed test and an admin switches it on. Models that are not trusted keep the
          current behaviour. Trust applies to the current prompt only: a prompt change needs a new
          passing run.
        </p>
        {query.isError && (
          <p className="text-sm text-destructive">The state could not be loaded.</p>
        )}
        {state && (
          <>
            <p className="text-sm">
              {`Bar: ${count(state.fixtureSize)} test comments: caught ≥ 97 %, cut ≤ 8 %`}
              {state.heldoutSize > 0 &&
                ` · ${count(state.heldoutSize)} new comments: caught ≥ 97 %, cut ≤ 12 %`}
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
                    <th>Caught</th>
                    <th>Wrongly cut</th>
                    <th>Held-out caught</th>
                    <th>Held-out cut</th>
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
                        <td>{percent(run.heldout?.caught)}</td>
                        <td>{percent(run.heldout?.wronglyCut)}</td>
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
                <WrongItems wrong={run.wrong} title="Wrong answers" />
                <WrongItems wrong={run.heldout?.wrong} title="Held-out wrong answers" />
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
                      <span>
                        {`${entry.provider} / ${entry.model} - switched on by user ${entry.by} on ${new Date(entry.at).toLocaleString()}`}
                        {isOlder(entry) && ' (older prompt, not in use)'}
                      </span>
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
