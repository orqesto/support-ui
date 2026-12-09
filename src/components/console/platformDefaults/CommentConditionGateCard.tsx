import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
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

/** Collapsed list of the items the model got wrong in its newest run. */
const WrongItems = ({ run }: { run: GateRun }) => {
  const { wrong } = run;
  if (!wrong) return null;
  const total = WRONG_GROUPS.reduce((sum, [key]) => sum + wrong[key].count, 0);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">{`Wrong answers (${total})`}</summary>
      {WRONG_GROUPS.map(([key, label]) => (
        <div key={key} className="mt-2">
          <p className="font-medium">{groupTitle(label, wrong[key])}</p>
          <ul>
            {wrong[key].items.map((item) => (
              <li key={item.id} className="flex gap-2">
                <span className="font-mono">{item.id}</span>
                <span className="text-muted-foreground">{item.lang}</span>
                <span>{item.comment}</span>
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
  const isTrusted = (run: { provider: string; model: string }) =>
    Boolean(state?.trusted.some((entry) => sameModel(entry, run)));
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
          passes a fixed test (catches at least 97 % of conditions, wrongly cuts at most 8 % of
          other comments) and an admin switches it on. Models that are not trusted keep the current
          behaviour.
        </p>
        {query.isError && (
          <p className="text-sm text-destructive">The state could not be loaded.</p>
        )}
        {state && (
          <>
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
              {`Run test (≈${state.fixtureSize} calls on the platform AI)`}
            </Button>
            {runs.length > 0 && (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th>Model</th>
                    <th>Status</th>
                    <th>Caught</th>
                    <th>Wrongly cut</th>
                    <th>Errors</th>
                    <th>Tokens</th>
                    <th>Started</th>
                    <th>Trust</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => {
                    const offer =
                      newest.get(`${run.provider}/${run.model}`) === run && run.status === 'passed';
                    return (
                      <tr key={`${run.provider}/${run.model}/${run.startedAt}`}>
                        <td>{`${run.provider} / ${run.model}`}</td>
                        <td>{run.status}</td>
                        <td>{percent(run.caught)}</td>
                        <td>{percent(run.wronglyCut)}</td>
                        <td>{run.errors ?? '-'}</td>
                        <td>{run.tokens ?? '-'}</td>
                        <td>{new Date(run.startedAt).toLocaleString()}</td>
                        <td>
                          {offer && (
                            <Toggle
                              checked={isTrusted(run)}
                              disabled={trust.isPending}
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
                {run.wrong && <p className="text-sm">{`${run.provider} / ${run.model}`}</p>}
                <WrongItems run={run} />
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
                      <span>{`${entry.provider} / ${entry.model} - switched on by user ${entry.by} on ${new Date(entry.at).toLocaleString()}`}</span>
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
