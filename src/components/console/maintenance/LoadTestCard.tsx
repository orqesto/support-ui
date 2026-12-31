import { useId, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Gauge } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Disclosure } from '@/components/ui/Disclosure';
import { Input } from '@/components/ui/Input';
import { Progress } from '@/components/ui/Progress';
import { Select } from '@/components/ui/Select';
import { apiErrorMessage, isRouteAbsent } from '@/lib/apiError';
import {
  apiAddress,
  LOAD_TOOLS,
  loadTestService,
  type LoadTestAction,
  type LoadTestCardState,
  type LoadTool,
  type RunStatus,
} from '@/services/loadTest.service';
import {
  dataText,
  documentText,
  jobText,
  numberIn,
  serverText,
  STATUS_BADGE,
  toolText,
} from './loadTestText';

/**
 * Console → Maintenance › Load test: generated test data, load tools and their results on a TEST
 * deployment, with nobody on its server. One worker process of the backend does the work and
 * decides what may start; it sends the reason for each button that is off, and the card shows it.
 */

const LOAD_TEST_KEY = ['platform', 'maintenance', 'load-test'] as const;
const BUSY_MS = 5_000;
const IDLE_MS = 60_000;

/** Something moves by itself, or is expected back soon: a worker that restarts, a slow database. */
const isBusy = ({ refusal, owner, workspaces, state }: LoadTestCardState): boolean =>
  (refusal === null && (owner === null || workspaces === null)) ||
  [state.job, state.documentCheck, ...LOAD_TOOLS.map((tool) => state.tools[tool])].some(
    (run) => run?.status === 'running'
  ) ||
  state.mock.status === 'starting' ||
  state.sessions.status === 'working';

type ActionButton = {
  label: string;
  /** Why it is off; null = it may be pressed. */
  off: string | null;
  onPress: () => void;
  variant?: 'outline' | 'destructive';
};

/** One part of the test: its state, its buttons, and below them why a button is off. */
const Part = ({
  title,
  does,
  status,
  error,
  buttons,
  busy,
  children,
}: {
  title: string;
  does: string;
  status?: RunStatus | null;
  error?: string | null;
  buttons: ActionButton[];
  busy: boolean;
  children?: ReactNode;
}) => {
  const badge = status ? STATUS_BADGE[status] : null;
  const id = useId();
  const reasons = [...new Set(buttons.map(({ off }) => off).filter((off) => off !== null))];
  return (
    <li className="py-3 space-y-2 border-b border-border last:border-b-0" aria-label={title}>
      <div className="flex flex-wrap gap-3 justify-between items-start">
        <div className="min-w-0 flex-1 basis-64">
          <p className="flex flex-wrap gap-2 items-center font-medium text-foreground">
            {title}
            {badge && (
              <Badge variant={badge.variant} size="sm">
                {badge.label}
              </Badge>
            )}
          </p>
          <p className="text-sm text-muted-foreground">{does}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {buttons.map(({ label, off, onPress, variant = 'outline' }) => (
            <Button
              key={label}
              size="sm"
              variant={variant}
              disabled={busy || off !== null}
              onClick={onPress}
              aria-label={`${label}: ${title}`}
              aria-describedby={off === null ? undefined : `${id}-${reasons.indexOf(off)}`}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {children}
      {error && (
        <Alert variant="danger" role="status">
          {error}
        </Alert>
      )}
      {reasons.map((reason, index) => (
        <p key={reason} id={`${id}-${index}`} className="text-sm text-muted-foreground">
          {reason}.
        </p>
      ))}
    </li>
  );
};

const Log = ({ lines }: { lines: string[] }) =>
  lines.length === 0 ? null : (
    <Disclosure title="Last output" summary={lines[lines.length - 1] ?? ''}>
      <pre className="overflow-x-auto max-h-64 text-xs whitespace-pre-wrap break-words text-muted-foreground">
        {lines.join('\n')}
      </pre>
    </Disclosure>
  );

type Question = { title: string; text: string; confirm: string; request: LoadTestAction };

const LoadTestParts = ({ card }: { card: LoadTestCardState }) => {
  const queryClient = useQueryClient();
  const [siteAddress, setSiteAddress] = useState('');
  const [perMinute, setPerMinute] = useState('10');
  const [liveMinutes, setLiveMinutes] = useState('60');
  const [samplerMinutes, setSamplerMinutes] = useState('90');
  const [workspace, setWorkspace] = useState('');
  const [messages, setMessages] = useState('1000');
  const [question, setQuestion] = useState<Question | null>(null);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: LOAD_TEST_KEY });
  const action = useMutation({
    mutationFn: (request: LoadTestAction) => loadTestService.run(request),
    onSuccess: async (next) => {
      // A read that began before this request would put the old card back.
      await queryClient.cancelQueries({ queryKey: LOAD_TEST_KEY });
      if (next) queryClient.setQueryData(LOAD_TEST_KEY, next);
      else refresh();
    },
    onError: (error) => {
      toast.error(apiErrorMessage(error, 'The load test did not take this request.'));
      refresh();
    },
  });
  const download = useMutation({
    mutationFn: (what: LoadTool | 'sessions') =>
      what === 'sessions'
        ? loadTestService.downloadSessions()
        : loadTestService.downloadResult(what),
    onSuccess: async (_data, what) => {
      if (what !== 'sessions') return;
      await queryClient.cancelQueries({ queryKey: LOAD_TEST_KEY });
      queryClient.setQueryData<LoadTestCardState | null>(LOAD_TEST_KEY, (shown) =>
        shown ? { ...shown, sessionsFile: false } : shown
      );
    },
    onError: (error) => {
      toast.error(apiErrorMessage(error, 'The file could not be downloaded.'));
      refresh();
    },
  });

  const { state, refusals } = card;
  const workspaces = card.workspaces ?? [];
  if (!refusals) return null;
  const busy = action.isPending || download.isPending;
  const now = Date.now();
  const run = (request: LoadTestAction) => action.mutate(request);
  const button = (
    label: string,
    off: string | null,
    request: LoadTestAction,
    variant?: ActionButton['variant']
  ): ActionButton => ({ label, off, variant, onPress: () => run(request) });
  const ask = (
    label: string,
    off: string | null,
    next: Question,
    variant?: ActionButton['variant']
  ): ActionButton => ({ label, off, variant, onPress: () => setQuestion(next) });

  // ── test data ──
  const { job, data, documentCheck, sessions, mock, tools } = state;
  const jobRuns = job?.status === 'running';
  const typed = siteAddress.trim();
  const withAddress = (off: string | null) =>
    off ?? (typed === '' ? 'Type the address of this site first' : null);
  const removeLabel = data?.phase === 'removing' ? 'Continue removing' : 'Remove';
  const dataButtons: ActionButton[] = jobRuns
    ? [
        button('Stop', null, { action: 'stop', what: 'job' }),
        ...(job.waiting?.for === 'queue'
          ? [
              ask(
                'Remove anyway',
                refusals.removeAnyway,
                {
                  title: 'Remove while jobs are still queued?',
                  text: 'A queued job whose message is gone is skipped, so nothing breaks. The queue may show some skipped jobs.',
                  confirm: 'Remove anyway',
                  request: { action: 'remove-anyway' },
                },
                'destructive'
              ),
            ]
          : []),
      ]
    : [
        ...(card.workspaces?.length === 0 && data?.phase !== 'removing'
          ? [
              button('Create trial (2%)', withAddress(refusals.createTrial), {
                action: 'create',
                scale: 'trial',
                siteAddress: typed,
              }),
              button('Create full size', withAddress(refusals.createFull), {
                action: 'create',
                scale: 'full',
                siteAddress: typed,
              }),
            ]
          : []),
        ...(data?.phase === 'creating'
          ? [
              button('Continue', withAddress(refusals.continue), {
                action: 'continue',
                siteAddress: typed,
              }),
            ]
          : []),
        ...(workspaces.length > 0 || data !== null
          ? [
              ask(
                removeLabel,
                withAddress(refusals.remove),
                {
                  title: 'Remove the test data?',
                  text: 'The seven generated test workspaces and everything in them are deleted. Their test agents stay in the user list, disabled and in no workspace. No other workspace is touched.',
                  confirm: 'Remove',
                  request: { action: 'remove', siteAddress: typed },
                },
                'destructive'
              ),
            ]
          : []),
      ];
  const jobLine = job ? jobText(job, now) : null;

  // ── sessions ──
  const ready = sessions.status === 'ready' && card.sessionsFile;
  const ENDS_RUN = 'This ends a load run in progress: its agents are signed out.';
  const sessionButtons: ActionButton[] = [
    ...(ready
      ? [{ label: 'Download', off: null, onPress: () => download.mutate('sessions') }]
      : []),
    ask('New sessions', refusals.sessions, {
      title: 'Make new test sessions?',
      text: `The sessions made before are ended first. ${ENDS_RUN}`,
      confirm: 'Make new sessions',
      request: { action: 'sessions', base: apiAddress() },
    }),
    ask('End sessions', refusals.sessionsRevoke, {
      title: 'End the test sessions?',
      text: ENDS_RUN,
      confirm: 'End sessions',
      request: { action: 'sessions-revoke' },
    }),
  ];
  const sessionText = {
    none: 'No file is ready.',
    working: 'Working…',
    ready: ready
      ? `${sessions.agents} agents. Download the file before ${
          sessions.expiresAt ? new Date(sessions.expiresAt).toLocaleTimeString() : 'it expires'
        }; it can be taken once.`
      : 'The file was downloaded.',
    failed: 'The last request failed.',
  }[sessions.status];

  // ── tools ──
  const toolButtons = (
    tool: LoadTool,
    off: string | null,
    offAnyway: string | null,
    request: LoadTestAction | null,
    /** What to fill in while there is no request. */
    missing: string
  ): ActionButton[] => {
    const buttons: ActionButton[] = [];
    if (tools[tool]?.status === 'running') {
      buttons.push(button('Stop', null, { action: 'stop', what: tool }));
    } else if (!request) {
      buttons.push({ label: 'Start', off: offAnyway ?? missing, onPress: () => {} });
    } else {
      buttons.push(button('Start', off, request));
      if (off !== null && offAnyway === null) {
        buttons.push(
          button('Start anyway', null, { ...request, startAnyway: true } as LoadTestAction)
        );
      }
    }
    if (card.results.includes(tool)) {
      buttons.push({ label: 'Download result', off: null, onPress: () => download.mutate(tool) });
    }
    return buttons;
  };
  const rate = numberIn(perMinute, 0.1, 600, false);
  const liveFor = numberIn(liveMinutes, 1, 720);
  const sampleFor = numberIn(samplerMinutes, 1, 720);
  const count = numberIn(messages, 1, 200_000);
  const toolDetails = (tool: LoadTool) => {
    const record = tools[tool];
    return record ? (
      <>
        <p className="text-sm text-muted-foreground">{toolText(record, now)}</p>
        <Log lines={record.log} />
      </>
    ) : null;
  };
  const numberField = (label: string, value: string, onChange: (text: string) => void) => (
    <div className="w-40">
      <Input
        label={label}
        size="sm"
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );

  return (
    <>
      <p className="text-sm text-muted-foreground">{serverText(card)}</p>
      <ul>
        <Part
          title="Mock AI"
          does="Answers the test workspaces in place of a real AI, so a test costs nothing. Everything below needs it."
          status={card.mockAnswers ? 'running' : mock.status === 'failed' ? 'failed' : null}
          error={mock.error}
          busy={busy}
          buttons={
            // Where API and workers are separate it is a service of its own, started on the server.
            !card.owner || card.owner.split
              ? []
              : card.mockAnswers || mock.status === 'starting'
                ? [button('Stop', refusals.mockStop, { action: 'mock-stop' })]
                : [button('Start', refusals.mockStart, { action: 'mock-start' })]
          }
        >
          {!card.mockAnswers && card.owner?.split && (
            <p className="text-sm text-muted-foreground">
              It does not answer. Here it is a service of its own: start mock-llm on the server.
            </p>
          )}
        </Part>

        <Part
          title="Test data"
          does={dataText(card)}
          status={job?.status}
          error={job?.error}
          busy={busy}
          buttons={dataButtons}
        >
          {!jobRuns && (
            <div className="max-w-sm">
              <Input
                label="Address of this site"
                size="sm"
                value={siteAddress}
                onChange={(event) => setSiteAddress(event.target.value)}
                placeholder="stage.example.com"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          )}
          {jobLine && <p className="text-sm text-foreground">{jobLine}</p>}
          {jobRuns && job.progress && !job.waiting && (
            <Progress
              value={job.progress.done}
              max={Math.max(1, job.progress.total)}
              aria-label="Progress of this step"
            />
          )}
          {job && <Log lines={job.log} />}
        </Part>

        <Part
          title="Document check"
          does={documentText(documentCheck)}
          status={documentCheck?.status}
          error={documentCheck?.error}
          busy={busy}
          buttons={
            documentCheck?.status === 'running'
              ? [button('Stop', null, { action: 'stop', what: 'document-check' })]
              : [button('Start', refusals.documentCheck, { action: 'document-check' })]
          }
        />

        <Part
          title="Test sessions"
          does={`The file the load runner signs in with. ${sessionText}`}
          status={null}
          error={sessions.error}
          busy={busy}
          buttons={sessionButtons}
        />

        <Part
          title="Sampler"
          does="Writes down the load on the database and the backend every minute. Start it before the load."
          status={tools.sampler?.status}
          error={tools.sampler?.error}
          busy={busy}
          buttons={toolButtons(
            'sampler',
            refusals.sampler,
            refusals.sampler,
            sampleFor === null ? null : { action: 'sampler', minutes: sampleFor },
            'Type the minutes: a whole number from 1 to 720'
          )}
        >
          {numberField('Minutes (1–720)', samplerMinutes, setSamplerMinutes)}
          {toolDetails('sampler')}
        </Part>

        <Part
          title="Live mail"
          does="New messages arrive in every test workspace."
          status={tools.live?.status}
          error={tools.live?.error}
          busy={busy}
          buttons={toolButtons(
            'live',
            refusals.live,
            refusals.liveAnyway,
            rate === null || liveFor === null
              ? null
              : { action: 'live', perMinute: rate, minutes: liveFor },
            rate === null
              ? 'Type the messages per minute: from 0.1 to 600'
              : 'Type the minutes: a whole number from 1 to 720'
          )}
        >
          <div className="flex flex-wrap gap-3">
            {numberField('Messages per minute', perMinute, setPerMinute)}
            {numberField('Minutes (1–720)', liveMinutes, setLiveMinutes)}
          </div>
          {toolDetails('live')}
        </Part>

        <Part
          title="Import"
          does="Many messages arrive in one test workspace at once, as when a mailbox is connected."
          status={tools.import?.status}
          error={tools.import?.error}
          busy={busy}
          buttons={toolButtons(
            'import',
            refusals.import,
            refusals.importAnyway,
            count === null || workspace === ''
              ? null
              : { action: 'import', workspace, messages: count },
            workspace === ''
              ? 'Choose the test workspace first'
              : 'Type the number of messages: a whole number from 1 to 200,000'
          )}
        >
          <div className="flex flex-wrap gap-3 items-end">
            <div className="w-48">
              <Select
                aria-label="Test workspace of the import"
                size="sm"
                value={workspace}
                onChange={setWorkspace}
                options={workspaces.map(({ slug }) => ({ value: slug, label: slug }))}
                placeholder="Test workspace"
              />
            </div>
            {numberField('Messages', messages, setMessages)}
          </div>
          {toolDetails('import')}
        </Part>
      </ul>
      <ConfirmDialog
        open={question !== null}
        onOpenChange={(open) => {
          if (!open) setQuestion(null);
        }}
        variant="danger"
        title={question?.title ?? ''}
        description={question?.text ?? ''}
        confirmText={question?.confirm}
        onConfirm={() => {
          if (question) run(question.request);
        }}
      />
    </>
  );
};

export const LoadTestCard = () => {
  const query = useQuery({
    queryKey: LOAD_TEST_KEY,
    queryFn: () => loadTestService.get(),
    refetchInterval: ({ state }) => {
      // A backend without the card, or not a test one: that does not change while the page is open.
      if (state.data === null || state.data?.refusal || (state.error && isRouteAbsent(state.error)))
        return false;
      return state.data && isBusy(state.data) ? BUSY_MS : IDLE_MS;
    },
    refetchOnWindowFocus: false,
    retry: false,
  });
  const card = query.data;
  if (query.isPending || (query.isError && !card && isRouteAbsent(query.error))) return null;
  // A backend from before the card.
  if (!query.isError && !card) return null;
  // Not a test deployment: the owner decided that a production console does not show the card.
  if (card?.refusal) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex gap-2 items-center">
          <Gauge className="w-5 h-5 text-muted-foreground" />
          Load test
        </CardTitle>
        <CardDescription>
          For a test server only. Makes seven generated workspaces, puts load on them, and removes
          them again. Real workspaces are never touched, and no real mail or AI is used.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {query.isError && (
          <Alert variant="danger" role="status">
            {apiErrorMessage(query.error, 'Could not load the load test.')}
          </Alert>
        )}
        {card && !card.owner && (
          <Alert variant="info" role="status">
            The worker process does not answer. It may be restarting; this card looks again every
            few seconds.
          </Alert>
        )}
        {card && <LoadTestParts card={card} />}
      </CardContent>
    </Card>
  );
};
