import { LIFECYCLE_LABELS, QUEUE_LABELS, SLA_LABELS } from '@/lib/threadStateLabels';
import { useCallback, useEffect, useState, useRef } from 'react';
import { AlertTriangle, AlertCircle, CheckCircle, Timer, Archive } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Layout } from '@/components/layout/Layout';
import { PageHeader } from '@/components/shared/PageHeader';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { getApiErrorMessage, getErrorStatus } from '@/lib/errorMessages';
import { TeamPlanNotice } from '@/components/shared/TeamPlanNotice';
import { useDepartments } from '@/hooks/useDepartments';
import { useIsWorkspaceAdmin } from '@/hooks/useIsWorkspaceAdmin';
import { useUiFlags } from '@/hooks/useUiFlags';
import { useDepartmentContextKey } from '@/hooks/useDepartmentContextKey';
import { useEmailProcessing } from '@/hooks/useEmailProcessing';
import {
  useSystemHealth,
  useTelegramProcessing,
  ingestionService,
  ingestionStartNotice,
  START_NOT_REACHED,
  DashboardKBSection,
  DashboardQuickActions,
  DashboardSkeleton,
  DashboardSystemStatus,
  DashboardSLASection,
  DashboardStatusBarSection,
} from '@/features/dashboard';
import { subscribeToEvent, unsubscribeFromEvent } from '@/lib/socketManager';
import { useCoalescedRefresh } from '@/hooks/useCoalescedRefresh';
import { documentationService, kbService } from '@/features/kb/shell';
import { messageService } from '@/services/message.service';
import { SLA_DEFAULT_DAYS, slaService } from '@/features/statistics';
import { slaPerformancePath } from '@/lib/slaPerformancePath';
import { fetchTicketViewCounts, ticketService } from '@/features/tickets/shell';
import { useMessagesStore } from '@/features/messages/shell';
import { logger } from '@/lib/logger';
import { invalidateSharedFetch, sharedFetch } from '@/lib/sharedFetch';
import { useAuthStore } from '@/stores/authStore';
import { usePermissions } from '@/hooks/usePermissions';
import { MESSAGE_SOURCE_TYPES } from '@/types';
import { Permission } from '@/types/roles';
import { cn } from '@/lib/utils';

type Count = number | null;

interface DashboardStats {
  slaBreachCount: Count;
  slaAtRiskCount: Count;
  avgFirstResponseMins: number | null;
  avgFirstResponsePeriodDays: number | null;
  resolvedExclKB: Count;
  closedExclKB: Count;
  activeMessages: Count;
  clientReplied: Count;
  awaitingResponse: Count;
  suspiciousMessages: Count;
  notAnalysed: Count;
  resolvedMessages: Count;
  openTickets: Count;
  inProgressTickets: Count;
  pendingTickets: Count;
  kbQAPairs: Count;
  kbDocuments: Count;
  kbDocumentation: Count;
}

/** How long the tiles read on opening the dashboard are reused when it is opened again. */
const DASHBOARD_REUSE_MS = 30_000;

const UNKNOWN_STATS: DashboardStats = {
  slaBreachCount: null,
  slaAtRiskCount: null,
  avgFirstResponseMins: null,
  avgFirstResponsePeriodDays: null,
  resolvedExclKB: null,
  closedExclKB: null,
  activeMessages: null,
  clientReplied: null,
  awaitingResponse: null,
  suspiciousMessages: null,
  notAnalysed: null,
  resolvedMessages: null,
  openTickets: null,
  inProgressTickets: null,
  pendingTickets: null,
  kbQAPairs: null,
  kbDocuments: null,
  kbDocumentation: null,
};

/** Live dashboard numbers refresh at most this often while mail keeps arriving. */
const DASHBOARD_STATS_REFRESH_MS = 30_000;

/** What a tile shows for a count it does not know. */
export const UNKNOWN_COUNT = '—';

/**
 * One request, settled on its own: its value, or null when it failed. The failure is logged
 * with the tile's name, so a role that is refused a count leaves a trace instead of a zero.
 */
const settled = async <T,>(request: Promise<T>, what: string): Promise<T | null> => {
  try {
    return await request;
  } catch (error) {
    logger.warn(`Dashboard: ${what} could not be loaded`, error);
    return null;
  }
};

const pageTotal = async (
  request: Promise<{ success: boolean; pagination?: { total: number } }>,
  what: string
): Promise<Count> => {
  const res = await settled(request, what);
  return res?.success && typeof res.pagination?.total === 'number' ? res.pagination.total : null;
};

/**
 * The tiles' thread and ticket counts. Each group is ONE request — the board's counts
 * (`POST /threads/board`) and `POST /tickets/counts` — read exactly as one list read each. The
 * dashboard sent ten thread searches and three ticket lists for them: 40 requests per open on a
 * 130,000-thread workspace (staging, 2026-10-29), every one 1.2–2 s in the queue that made.
 */
const THREAD_COUNTS = [
  { id: 'slaBreach', what: 'SLA breaches', filters: { view: 'work_queue', slaBreached: 'true' } },
  { id: 'slaAtRisk', what: 'SLA at risk', filters: { view: 'work_queue', slaAtRisk: 'true' } },
  { id: 'resolvedExclKB', what: 'resolved', filters: { view: 'resolved', excludeKB: 'true' } },
  { id: 'closedExclKB', what: 'closed', filters: { view: 'active', processed: 'closed' } },
  { id: 'active', what: 'active', filters: { view: 'inbox', excludeNotAnalysed: 'true' } },
  {
    id: 'clientReplied',
    what: 'client replied',
    filters: { view: 'client_replied', excludeNotAnalysed: 'true' },
  },
  {
    id: 'awaiting',
    what: 'awaiting response',
    filters: { view: 'awaiting_response', excludeNotAnalysed: 'true' },
  },
  { id: 'suspicious', what: 'suspicious', filters: { view: 'suspicious' } },
  { id: 'notAnalysed', what: 'not analysed', filters: { view: 'not_analysed' } },
  { id: 'resolved', what: 'resolved messages', filters: { view: 'resolved' } },
] as const;
type ThreadCountId = (typeof THREAD_COUNTS)[number]['id'];

const TICKET_COUNTS = [
  { id: 'open', what: 'open tickets', filters: { status: 'open' } },
  { id: 'inProgress', what: 'in-progress tickets', filters: { status: 'in_progress' } },
  { id: 'pending', what: 'pending tickets', filters: { status: 'pending' } },
] as const;
type TicketCountId = (typeof TICKET_COUNTS)[number]['id'];

const nothingKnown = <K extends string>(ids: readonly { id: K }[]) =>
  Object.fromEntries(ids.map(({ id }) => [id, null])) as Record<K, Count>;

/**
 * Every thread tile's total in one board request. A backend without the route (`null`) gets one
 * search per tile, as before; a failed request leaves every thread tile unknown rather than
 * sending the ten searches it replaced.
 */
const threadTotals = async (): Promise<Record<ThreadCountId, Count>> => {
  try {
    const board = await messageService.getThreadBoard({
      filters: {},
      columns: [],
      counts: THREAD_COUNTS.map(({ id, filters }) => ({ id, filters: { ...filters } })),
    });
    if (board) {
      return Object.fromEntries(
        THREAD_COUNTS.map(({ id }) => [id, board.counts[id]?.pagination.total ?? null])
      ) as Record<ThreadCountId, Count>;
    }
  } catch (error) {
    logger.warn('Dashboard: thread counts could not be loaded', error);
    return nothingKnown(THREAD_COUNTS);
  }
  const each = await Promise.all(
    THREAD_COUNTS.map(({ filters, what }) =>
      pageTotal(messageService.getThreads({ ...filters }, 1, 1), what)
    )
  );
  return Object.fromEntries(THREAD_COUNTS.map(({ id }, at) => [id, each[at]])) as Record<
    ThreadCountId,
    Count
  >;
};

/** The ticket tiles' totals in one request, falling back to one list read each the same way. */
const ticketTotals = async (): Promise<Record<TicketCountId, Count>> => {
  try {
    const counts = await fetchTicketViewCounts(
      TICKET_COUNTS.map(({ id, filters }) => ({ id, filters: { ...filters } }))
    );
    if (counts) {
      return Object.fromEntries(
        TICKET_COUNTS.map(({ id }) => [id, typeof counts[id] === 'number' ? counts[id] : null])
      ) as Record<TicketCountId, Count>;
    }
  } catch (error) {
    logger.warn('Dashboard: ticket counts could not be loaded', error);
    return nothingKnown(TICKET_COUNTS);
  }
  const each = await Promise.all(
    TICKET_COUNTS.map(({ filters, what }) =>
      pageTotal(ticketService.getAll({ ...filters }, 1, 1), what)
    )
  );
  return Object.fromEntries(TICKET_COUNTS.map(({ id }, at) => [id, each[at]])) as Record<
    TicketCountId,
    Count
  >;
};

const kbTotal = async (
  request: Promise<{ success: boolean; data?: { pagination?: { total: number | string } } }>,
  what: string
): Promise<Count> => {
  const res = await settled(request, what);
  const total = Number(res?.data?.pagination?.total);
  return res?.success && Number.isFinite(total) ? total : null;
};

export const DashboardPage = () => {
  const { teamPlan } = useDepartments();
  const { isSurfaceEnabled } = useUiFlags();
  const navigate = useNavigate();

  // Onboarding entry redirect now lives in the shared app shell (Layout) so it
  // fires on every protected route, not just the dashboard (deep-link bypass fix).

  // Every count is `number | null`: null is "not known" — the request failed, or the role may
  // not make it — and renders as a dash. It was 0, which is a CLAIM about the inbox (D-H1, FE
  // audit 2026-09-29: one 403 on the documentation stats blanked all 17 tiles to zero for every
  // support and associate user, stamped "updated just now").
  const [stats, setStats] = useState<DashboardStats>(UNKNOWN_STATS);
  const { hasPermission } = usePermissions();
  // `/api/documentation/stats` needs VIEW_AI_SETTINGS; a role without it is not asked for it.
  const canReadDocumentationStats = hasPermission(Permission.VIEW_AI_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [ingesting, setIngesting] = useState<string | null>(null);
  const [hasIntegrations, setHasIntegrations] = useState(false);
  const [hasMessageSources, setHasMessageSources] = useState(false);
  const [hasEmailIntegrations, setHasEmailIntegrations] = useState(false);
  const [hasTelegramIntegrations, setHasTelegramIntegrations] = useState(false);

  const pollingIntervalRef = useRef<number | null>(null);
  const noNewMessagesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const fetchGenRef = useRef(0); // monotonic counter — stale responses are discarded on arrival
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    []
  );

  // Re-fetch dashboard stats when the dept-context checkboxes change.
  const selectedDeptKey = useDepartmentContextKey();

  const [noNewMessagesInfo, setNoNewMessagesInfo] = useState<{
    show: boolean;
    type: 'email' | 'telegram' | 'all' | null;
  }>({ show: false, type: null });

  const [alertDialog, setAlertDialog] = useState<{
    open: boolean;
    title: string;
    description: string;
    variant: 'success' | 'error' | 'warning' | 'info';
  }>({ open: false, title: '', description: '', variant: 'info' });

  const { health, isWebSocketConnected } = useSystemHealth(300000);
  const clearMessagesCache = useMessagesStore((state) => state.clearCache);

  const {
    status: processingStatus,
    stage: processingStage,
    processed: processedCount,
    isProcessing,
  } = useEmailProcessing(true);
  const prevProcessingStatus = useRef(processingStatus);

  const { isProcessing: isTelegramProcessing, totalProcessed: telegramProcessedCount } =
    useTelegramProcessing(true);
  const prevIsTelegramProcessing = useRef(isTelegramProcessing);

  const selectedOrganizationId = useAuthStore((state) => state.selectedOrganizationId);
  const userId = useAuthStore((state) => state.user?.id);
  // The Teams tab is for org and global admins of THIS workspace: the notice points there.
  // Behind the teams UI flag, like the Teams builder.
  const canSeeTeamPlan = useIsWorkspaceAdmin() && isSurfaceEnabled('ui.team_builder');

  /**
   * `reuse`: only the read on opening the page. Moving Dashboard → Threads → Dashboard re-sent all
   * ~8 tile requests each time (staging, 2026-11-06: 34 requests for two round trips in 20 s); a
   * snapshot under DASHBOARD_REUSE_MS old is shown instead. Every other caller — a socket
   * `stats:update`, a finished ingest run, the "check now" poll — asks the server again.
   */
  const fetchStats = useCallback(
    async (options?: { reuse?: boolean }) => {
      const gen = ++fetchGenRef.current;
      // Everything the answer depends on: the workspace, the person (their role picks the tiles),
      // the department scope (sent as a header) and whether the docs tile is asked for.
      const cacheKey = `dashboard-stats:${selectedOrganizationId ?? ''}:${userId ?? ''}:${selectedDeptKey}:${canReadDocumentationStats}`;
      if (!options?.reuse) invalidateSharedFetch(cacheKey);
      try {
        // Each request settles on its own: one failure (a 403 for this role, a timeout) leaves
        // ITS tile unknown and every other tile true. A shared `Promise.all` rejected them all.
        const [threadCounts, slaSummary, ticketCounts, kbQARes, kbDocRes, docStatsRes] =
          await sharedFetch(
            cacheKey,
            () =>
              Promise.all([
                threadTotals(),
                slaService.getSummary().catch(() => null),
                ticketTotals(),
                kbTotal(kbService.getAll({ type: 'qa_pair', limit: 1 }), 'KB Q&A'),
                kbTotal(kbService.getAll({ type: 'document', limit: 1 }), 'KB documents'),
                canReadDocumentationStats
                  ? settled(documentationService.getStats(), 'documentation stats').then((res) =>
                      res && typeof res.totalDocs === 'number' ? res.totalDocs : null
                    )
                  : Promise.resolve(null),
              ]),
            DASHBOARD_REUSE_MS
          );

        if (gen !== fetchGenRef.current) return; // newer fetch already in flight — discard stale response
        setStats({
          slaBreachCount: threadCounts.slaBreach,
          slaAtRiskCount: threadCounts.slaAtRisk,
          avgFirstResponseMins: slaSummary?.messages.avgResponseTime ?? null,
          avgFirstResponsePeriodDays: slaSummary?.messages.avgResponsePeriodDays ?? null,
          resolvedExclKB: threadCounts.resolvedExclKB,
          closedExclKB: threadCounts.closedExclKB,
          activeMessages: threadCounts.active,
          clientReplied: threadCounts.clientReplied,
          awaitingResponse: threadCounts.awaiting,
          suspiciousMessages: threadCounts.suspicious,
          notAnalysed: threadCounts.notAnalysed,
          resolvedMessages: threadCounts.resolved,
          openTickets: ticketCounts.open,
          inProgressTickets: ticketCounts.inProgress,
          pendingTickets: ticketCounts.pending,
          kbQAPairs: kbQARes,
          kbDocuments: kbDocRes,
          kbDocumentation: docStatsRes,
        });
      } catch (error) {
        logger.error('Failed to fetch stats:', error);
      } finally {
        setLoading(false);
        setLastUpdated(new Date());
      }
      // selectedDeptKey is a refresh trigger: read indirectly via the axios
      // interceptor (X-Department-Context header), so eslint's exhaustive-deps
      // can't see the link. Force callback identity to change on toggle so the
      // consumer useEffect re-runs.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [selectedDeptKey, canReadDocumentationStats, selectedOrganizationId, userId]
  );

  useEffect(() => {
    const wasNotComplete = prevProcessingStatus.current !== 'complete';
    const isNowComplete = processingStatus === 'complete';
    if (wasNotComplete && isNowComplete) {
      if (processedCount > 0) {
        clearMessagesCache();
        fetchStats().catch((error) => {
          logger.error('Failed to refresh stats after email processing:', error);
        });
      } else {
        if (noNewMessagesTimerRef.current) clearTimeout(noNewMessagesTimerRef.current);
        setNoNewMessagesInfo({ show: true, type: 'email' });
        noNewMessagesTimerRef.current = setTimeout(() => {
          if (mountedRef.current) setNoNewMessagesInfo({ show: false, type: null });
          noNewMessagesTimerRef.current = null;
        }, 5000);
      }
    }
    prevProcessingStatus.current = processingStatus;
  }, [processingStatus, processedCount, clearMessagesCache, fetchStats]);

  useEffect(() => {
    if (prevIsTelegramProcessing.current && !isTelegramProcessing) {
      if (telegramProcessedCount > 0) {
        clearMessagesCache();
        fetchStats().catch((error) => {
          logger.error('Failed to refresh stats after telegram processing:', error);
        });
      } else {
        if (noNewMessagesTimerRef.current) clearTimeout(noNewMessagesTimerRef.current);
        setNoNewMessagesInfo({ show: true, type: 'telegram' });
        noNewMessagesTimerRef.current = setTimeout(() => {
          if (mountedRef.current) setNoNewMessagesInfo({ show: false, type: null });
          noNewMessagesTimerRef.current = null;
        }, 5000);
      }
    }
    prevIsTelegramProcessing.current = isTelegramProcessing;
  }, [isTelegramProcessing, telegramProcessedCount, clearMessagesCache, fetchStats]);

  useEffect(() => {
    const checkIntegrations = async () => {
      try {
        // /api/messages/sources (VIEW_MESSAGES), not /api/integrations (VIEW_INTEGRATIONS): a
        // support user may run these checks (PROCESS_MESSAGES) but cannot read integrations,
        // and that 403 used to read as "No message sources configured".
        const sources = await messageService.getMessageSourcesForFilter();
        const active = sources.filter((src) => src.enabled);
        const emailInt = active.filter((src) => src.type === 'email' || src.type === 'gmail');
        const telegramInt = active.filter((src) => src.type === 'telegram');
        const msgSrc = active.filter((src) =>
          (MESSAGE_SOURCE_TYPES as readonly string[]).includes(src.type)
        );
        setHasIntegrations(active.length > 0);
        setHasMessageSources(msgSrc.length > 0);
        setHasEmailIntegrations(emailInt.length > 0);
        setHasTelegramIntegrations(telegramInt.length > 0);
      } catch (error) {
        logger.error('Failed to check integrations:', error);
        setHasIntegrations(false);
        setHasMessageSources(false);
        setHasEmailIntegrations(false);
        setHasTelegramIntegrations(false);
      }
    };
    checkIntegrations().catch((error) => {
      logger.error('Failed to check integrations:', error);
    });
  }, []);

  useEffect(() => {
    fetchStats({ reuse: true }).catch((error) => {
      logger.error('Failed to fetch stats:', error);
    });
  }, [fetchStats]);

  // `stats:update` arrives on every ingest pass, and each one re-ran all ~18 dashboard requests
  // (11 thread counts among them) at once. One refresh per window instead, however many arrive.
  const refreshStatsFromEvent = useCoalescedRefresh(() => {
    fetchStats().catch((error) => {
      logger.error('Failed to refresh stats on WS update:', error);
    });
  }, DASHBOARD_STATS_REFRESH_MS);
  useEffect(() => {
    subscribeToEvent('stats:update', refreshStatsFromEvent);
    return () => {
      unsubscribeFromEvent('stats:update', refreshStatsFromEvent);
    };
  }, [refreshStatsFromEvent]);

  useEffect(
    () => () => {
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
      if (noNewMessagesTimerRef.current) {
        clearTimeout(noNewMessagesTimerRef.current);
        noNewMessagesTimerRef.current = null;
      }
    },
    []
  );

  const handleIngestion = async (type: 'all' | 'email' | 'telegram') => {
    if (type === 'all' && !hasIntegrations) return;
    if (type === 'email' && !hasEmailIntegrations) {
      setAlertDialog({
        open: true,
        title: 'No Email Integration',
        description:
          'No email integrations configured for the current workspace. Please configure email integration in Settings.',
        variant: 'warning',
      });
      return;
    }
    if (type === 'telegram' && !hasTelegramIntegrations) {
      setAlertDialog({
        open: true,
        title: 'No Telegram Integration',
        description:
          'No Telegram integration configured for the current workspace. Please configure Telegram integration in Settings.',
        variant: 'warning',
      });
      return;
    }
    setIngesting(type);
    try {
      const response = await (type === 'all'
        ? ingestionService.startAll()
        : type === 'email'
          ? ingestionService.checkEmails()
          : ingestionService.startTelegram());
      // Each Telegram bot's state after the start: a bot that is down says why (#1483).
      const notice = type === 'email' ? null : ingestionStartNotice(type, response);
      if (notice) setAlertDialog({ open: true, ...notice });
      if (response.success) {
        clearMessagesCache();
        await fetchStats();
        if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
        let attempts = 0;
        pollingIntervalRef.current = setInterval(() => {
          if (!mountedRef.current) {
            clearInterval(pollingIntervalRef.current!);
            pollingIntervalRef.current = null;
            return;
          }
          attempts++;
          void fetchStats().finally(() => {
            if (attempts >= 12 && pollingIntervalRef.current) {
              clearInterval(pollingIntervalRef.current);
              pollingIntervalRef.current = null;
            }
          });
        }, 5000) as unknown as number;
      }
    } catch (error) {
      logger.error('Failed to start ingestion:', error);
      setAlertDialog({
        open: true,
        title: 'Ingestion Failed',
        // The API's own reason when it gave one (e.g. the start could not reach the worker).
        description:
          getApiErrorMessage(error) ??
          (getErrorStatus(error) === 503 ? START_NOT_REACHED : 'Failed to start ingestion'),
        variant: 'error',
      });
    } finally {
      setIngesting(null);
    }
  };

  const formatMinutes = (mins: number | null): string => {
    if (mins === null) return '—';
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
  };

  const slaCards = [
    {
      title: SLA_LABELS.breached,
      value: stats.slaBreachCount ?? UNKNOWN_COUNT,
      icon: AlertTriangle,
      color: 'text-destructive',
      bg: 'bg-destructive-muted',
      tone: 'destructive' as const,
      hint: 'Active breaches',
      onClick: () => navigate('/threads?slaBreached=true'),
      isClickable: true,
    },
    {
      title: SLA_LABELS.at_risk,
      value: stats.slaAtRiskCount ?? UNKNOWN_COUNT,
      icon: AlertCircle,
      color: 'text-warning',
      bg: 'bg-warning-muted',
      tone: 'warning' as const,
      hint: '>80% of deadline',
      onClick: () => navigate('/threads?slaAtRisk=true'),
      isClickable: true,
    },
    {
      title: 'Avg Response Time',
      value: formatMinutes(stats.avgFirstResponseMins),
      icon: Timer,
      color: 'text-primary',
      bg: 'bg-muted',
      tone: 'primary' as const,
      hint:
        stats.avgFirstResponsePeriodDays === null
          ? 'No data'
          : stats.avgFirstResponsePeriodDays === 1
            ? 'Last 24 hours'
            : stats.avgFirstResponsePeriodDays === 7
              ? 'Last 7 days'
              : stats.avgFirstResponsePeriodDays === 30
                ? 'Last 30 days'
                : 'Last year',
      // The one tile of fifteen that showed a number with nowhere to check it. The handler
      // was already written and `isClickable: false` kept it from ever being attached
      // (`DashboardStatCards` does `onClick={card.isClickable ? card.onClick : undefined}`).
      //
      // The window travels with the link (to Statistics → Performance). The page otherwise opens on its own default, and a
      // drill-down that lands on a different period than the number it came from is worse
      // than no drill-down — two figures that disagree and nothing saying why.
      onClick: () =>
        navigate(
          slaPerformancePath(
            `?days=${stats.avgFirstResponsePeriodDays ?? SLA_DEFAULT_DAYS}`,
            SLA_DEFAULT_DAYS
          )
        ),
      isClickable: stats.avgFirstResponseMins !== null,
    },
    {
      title: LIFECYCLE_LABELS.resolved,
      value: stats.resolvedExclKB ?? UNKNOWN_COUNT,
      icon: CheckCircle,
      color: 'text-success',
      bg: 'bg-success-muted',
      tone: 'success' as const,
      hint: 'Excl. KB processing',
      onClick: () => navigate('/threads?status=resolved'),
      isClickable: true,
    },
    {
      title: LIFECYCLE_LABELS.closed,
      value: stats.closedExclKB ?? UNKNOWN_COUNT,
      icon: Archive,
      color: 'text-muted-foreground',
      bg: 'bg-muted',
      tone: 'neutral' as const,
      hint: 'Excl. KB processing',
      onClick: () => navigate('/threads?threadStatus=closed'),
      isClickable: true,
    },
  ];

  const messageCards = [
    {
      // Not "Open": it counts every unfinished thread (new, open, pending, on hold, in progress;
      // statisticsController ACTIVE_STATUSES), a different set from the Open lifecycle.
      title: 'Active',
      value: stats.activeMessages,
      tone: 'primary' as const,
      onClick: () => navigate('/threads?status=active'),
    },
    {
      title: LIFECYCLE_LABELS.in_progress,
      value: stats.clientReplied,
      tone: 'attention' as const,
      onClick: () => navigate('/threads?status=client_replied'),
    },
    {
      title: LIFECYCLE_LABELS.awaiting,
      value: stats.awaitingResponse,
      tone: 'caution' as const,
      onClick: () => navigate('/threads?status=awaiting_response'),
    },
    {
      title: QUEUE_LABELS.suspicious,
      value: stats.suspiciousMessages,
      tone: 'warning' as const,
      onClick: () => navigate('/threads?status=suspicious'),
    },
    {
      title: QUEUE_LABELS.not_analysed,
      value: stats.notAnalysed,
      tone: 'destructive' as const,
      onClick: () => navigate('/threads?status=not_analysed'),
    },
    {
      title: LIFECYCLE_LABELS.resolved,
      value: stats.resolvedMessages,
      tone: 'success' as const,
      onClick: () => navigate('/threads?status=resolved'),
    },
  ];

  const ticketCards = [
    {
      title: 'Open',
      value: stats.openTickets,
      tone: 'primary' as const,
      onClick: () => navigate('/tickets?status=open'),
    },
    {
      title: 'In progress',
      value: stats.inProgressTickets,
      tone: 'caution' as const,
      onClick: () => navigate('/tickets?status=in_progress'),
    },
    {
      title: 'Pending',
      value: stats.pendingTickets,
      tone: 'pending' as const,
      onClick: () => navigate('/tickets?status=pending'),
    },
  ];

  const hasTickets = ticketCards.some((card) => (card.value ?? 0) > 0);

  return (
    <Layout>
      <div className="px-4 mx-auto space-y-4 w-full">
        {/* Header */}
        <PageHeader
          title="Dashboard"
          description="Real-time overview of your support operations"
          actions={
            lastUpdated && (
              <span className="text-sm text-muted-foreground">
                Last updated: {lastUpdated.toLocaleTimeString()}
              </span>
            )
          }
        />

        {canSeeTeamPlan && <TeamPlanNotice teamPlan={teamPlan} showTeamsLink />}

        {loading ? (
          <DashboardSkeleton />
        ) : (
          <div className="space-y-6">
            <DashboardSLASection cards={slaCards} />
            {/* Ingestion Controls */}
            <div className="grid gap-4 md:grid-cols-2">
              <DashboardQuickActions
                hasMessageSources={hasMessageSources}
                hasEmailIntegrations={hasEmailIntegrations}
                hasTelegramIntegrations={hasTelegramIntegrations}
                isProcessing={isProcessing}
                processingStatus={processingStatus}
                processingStage={processingStage}
                ingesting={ingesting}
                noNewMessagesInfo={noNewMessagesInfo}
                onIngest={handleIngestion}
              />

              <DashboardSystemStatus health={health} isWebSocketConnected={isWebSocketConnected} />
            </div>

            <div className={cn('grid gap-4', hasTickets ? 'lg:grid-cols-2' : 'lg:grid-cols-1')}>
              <DashboardStatusBarSection label="Threads by Status" cards={messageCards} />
              {hasTickets && (
                <DashboardStatusBarSection label="Tickets by Status" cards={ticketCards} />
              )}
            </div>

            <DashboardKBSection
              kbQAPairs={stats.kbQAPairs}
              kbDocuments={stats.kbDocuments}
              kbDocumentation={stats.kbDocumentation}
            />
          </div>
        )}
      </div>

      <AlertDialog
        open={alertDialog.open}
        onOpenChange={(open) => setAlertDialog({ ...alertDialog, open })}
        title={alertDialog.title}
        description={alertDialog.description}
        variant={alertDialog.variant}
      />
    </Layout>
  );
};
