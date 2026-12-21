import { QUEUE_LABELS } from '@/lib/threadStateLabels';
import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { GitBranch, RefreshCw, ArrowRight, AlertCircle, Ban } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { SearchInput } from '@/components/ui/SearchInput';
import { ALL_SOURCES, MessageSourceFilter } from '@/components/shared/MessageSourceFilter';
import { RoutingBarScorecard } from '@/components/routing/RoutingBarScorecard';
import { usePermissions } from '@/hooks/usePermissions';
import { Permission } from '@/types/roles';
import { useDepartments } from '@/hooks/useDepartments';
import { apiClient } from '@/lib/api-client';
import { messageService } from '@/services/message.service';
import { formatDate } from '@/lib/utils';
import type { Message } from '@/types';
import { logger } from '@/lib/logger';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { showRouteLearningNote } from '@/lib/routingCopy';
import { NOTIFICATION_COUNTS_KEY } from '@/hooks/useNotificationCounts';
import { useListWritingGuard, usePresenceSummary } from '@/features/messages';
import { senderLabel } from '@/lib/visitorEmail';

const PAGE_SIZE = 50;

// Local sort presets — Needs routing sorts on sender/subject/received (distinct from
// the inbox's time/priority/SLA presets), so it keeps its own list rather than sharing.
const SORT_OPTIONS = [
  { value: 'received_desc', label: 'Received (newest)' },
  { value: 'received_asc', label: 'Received (oldest)' },
  { value: 'sender_asc', label: 'Sender (A–Z)' },
  { value: 'sender_desc', label: 'Sender (Z–A)' },
  { value: 'subject_asc', label: 'Subject (A–Z)' },
  { value: 'subject_desc', label: 'Subject (Z–A)' },
];
const DEFAULT_SORT = 'received_desc';

const parseSort = (value: string): { sortBy: string; sortOrder: 'asc' | 'desc' } => {
  const idx = value.lastIndexOf('_');
  const sortBy = value.slice(0, idx);
  const sortOrder = value.slice(idx + 1) === 'asc' ? 'asc' : 'desc';
  return { sortBy, sortOrder };
};

export const NeedsRoutingPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Who is writing a reply on which thread (the inbox rows' presence summary), for the confirm
  // before a move or a spam decision. Unavailable ⇒ nothing asks.
  usePresenceSummary();
  const writingGuard = useListWritingGuard();
  const { data: departments = [] } = useDepartments();
  // Same gate the replay endpoint enforces, so a non-admin never renders a card that can
  // only 403.
  const { hasPermission } = usePermissions();
  const canTuneRouting = hasPermission(Permission.MANAGE_ROUTING_RULES);

  const [messages, setMessages] = useState<Message[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Filters / sort. `search` is the APPLIED term (Enter/blur); `searchText` is the
  // in-progress field value so we don't refetch on every keystroke.
  const [sourceId, setSourceId] = useState<string>(ALL_SOURCES);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [sortValue, setSortValue] = useState<string>(DEFAULT_SORT);

  const hasActiveFilters = sourceId !== ALL_SOURCES || search.trim() !== '';
  const [routingId, setRoutingId] = useState<number | null>(null);
  const [spamId, setSpamId] = useState<number | null>(null);
  const [selectedDept, setSelectedDept] = useState<Record<number, number>>({});
  const [routeError, setRouteError] = useState<string | null>(null);

  const activeDepts = departments.filter((dept) => dept.active);
  const deptOptions = activeDepts.map((dept) => ({ value: String(dept.id), label: dept.name }));

  const load = useCallback(
    async (pageNum: number) => {
      setIsLoading(true);
      setError(null);
      try {
        const { sortBy, sortOrder } = parseSort(sortValue);
        const params = new URLSearchParams({
          view: 'needs_routing',
          page: pageNum.toString(),
          limit: PAGE_SIZE.toString(),
          sortBy,
          sortOrder,
        });
        if (sourceId !== ALL_SOURCES) params.set('messageSourceId', sourceId);
        if (search.trim()) params.set('search', search.trim());
        const response = await apiClient.get<{
          success: boolean;
          data: Message[];
          pagination: { total: number };
        }>(`/api/messages?${params.toString()}`);
        setMessages(response.data.data);
        setTotal(response.data.pagination?.total ?? response.data.data.length);
      } catch (err) {
        logger.error('Failed to load needs_routing queue:', err);
        setError(getApiErrorMessage(err) ?? 'Failed to load the routing queue. Please try again.');
      } finally {
        setIsLoading(false);
      }
    },
    [sourceId, search, sortValue]
  );

  useEffect(() => {
    void load(page);
  }, [load, page]);

  // Filter/sort changes reset to page 1. Because `load`'s identity also changes with
  // these, the effect above refetches once with the new params (React batches the
  // two setState calls into a single render).
  const handleSourceChange = (value: string) => {
    setSourceId(value);
    setPage(1);
  };
  const handleSortChange = (value: string) => {
    setSortValue(value);
    setPage(1);
  };
  const applySearch = () => {
    if (searchText.trim() === search.trim()) return;
    setSearch(searchText);
    setPage(1);
  };
  const clearFilters = () => {
    setSourceId(ALL_SOURCES);
    setSearchText('');
    setSearch('');
    setPage(1);
  };

  // Thread presence (§5.5): a move or a spam decision asks first while a colleague writes a reply.
  const handleRoute = (id: number) => {
    const deptId = selectedDept[id];
    if (!deptId) return;
    writingGuard.confirmIfWriting('move', () => void routeTo(id, deptId), undefined, id);
  };

  const routeTo = async (id: number, deptId: number) => {
    setRoutingId(id);
    setRouteError(null);
    try {
      // Every route is learning evidence on the backend (spec §4.1); the note only shows when
      // the backend says it recorded it, so an older backend never claims learning.
      const result = await messageService.manualRoute(id, deptId);
      showRouteLearningNote(result);
      // Refresh the sidebar count badge so it doesn't lag behind by up to 60s
      void queryClient.invalidateQueries({ queryKey: NOTIFICATION_COUNTS_KEY });
      // Drop the row optimistically; if it was the last row on a page > 1,
      // step back so the user doesn't sit on an empty page.
      const remaining = messages.filter((msg) => msg.id !== id);
      const nextTotal = Math.max(total - 1, 0);
      // Drop the routed message's picker selection so the state map doesn't
      // accumulate entries for messages no longer in the list.
      setSelectedDept((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (remaining.length === 0 && page > 1) {
        setPage((prev) => prev - 1);
      } else {
        setMessages(remaining);
        setTotal(nextTotal);
        // If we have remaining capacity AND there were more rows beyond this page,
        // refresh to pull in the next item so the table doesn't visibly shrink.
        if (remaining.length < PAGE_SIZE && nextTotal > remaining.length + (page - 1) * PAGE_SIZE) {
          void load(page);
        }
      }
    } catch (err) {
      logger.error('Failed to manually route message:', err);
      setRouteError('Failed to route the thread. Please try again.');
    } finally {
      setRoutingId(null);
    }
  };

  // Resolve as spam, for messages that reached needs_routing but the admin recognises as spam on
  // sight (e.g. a sophisticated phishing attempt that passed spam check). A person's decision, so
  // it is CONFIRMED spam (owner, 2026-09-22: filters bin = unconfirmed, an agent = confirmed).
  // Mirrors handleRoute's optimistic-removal + badge-invalidate flow.
  const handleMarkSpam = (id: number) => {
    writingGuard.confirmIfWriting('mark as spam', () => void markSpam(id), undefined, id);
  };

  const markSpam = async (id: number) => {
    setSpamId(id);
    setRouteError(null);
    try {
      await messageService.classify(id, 'move_to_spam', undefined, undefined, true);
      void queryClient.invalidateQueries({ queryKey: NOTIFICATION_COUNTS_KEY });
      const remaining = messages.filter((msg) => msg.id !== id);
      const nextTotal = Math.max(total - 1, 0);
      setSelectedDept((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (remaining.length === 0 && page > 1) {
        setPage((prev) => prev - 1);
      } else {
        setMessages(remaining);
        setTotal(nextTotal);
        if (remaining.length < PAGE_SIZE && nextTotal > remaining.length + (page - 1) * PAGE_SIZE) {
          void load(page);
        }
      }
    } catch (err) {
      logger.error('Failed to mark message as spam:', err);
      setRouteError('Failed to move the thread to spam. Please try again.');
    } finally {
      setSpamId(null);
    }
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <>
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <div>
            <h1 className="font-display text-2xl font-bold flex items-center gap-2">
              <GitBranch className="w-6 h-6" />
              {QUEUE_LABELS.needs_routing}
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Threads the routing engine couldn't assign to a team
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" onClick={() => void load(page)} disabled={isLoading}>
              <RefreshCw className={`w-4 h-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>

        {routeError && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-destructive border border-destructive/30 bg-destructive/10">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            {routeError}
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-destructive border border-destructive/30 bg-destructive/10">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            {error}
          </div>
        )}

        {canTuneRouting && <RoutingBarScorecard />}

        {/* Filters + sort. Always rendered (even when the list is empty) so an active
            filter can always be changed or cleared. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-48">
            {/* md: the row's search box is 40px (Input md); the selects match it. */}
            <MessageSourceFilter value={sourceId} onChange={handleSourceChange} size="md" />
          </div>
          <div className="w-48">
            <Select
              value={sortValue}
              onChange={handleSortChange}
              options={SORT_OPTIONS}
              aria-label="Sort threads"
            />
          </div>
          <div className="flex-1 min-w-[200px]">
            <SearchInput
              value={searchText}
              onChange={setSearchText}
              onSearch={applySearch}
              onBlur={applySearch}
              placeholder="Search sender or subject…"
              showSearchButton
            />
          </div>
          {hasActiveFilters && (
            <Button variant="outline" size="sm" onClick={clearFilters}>
              Clear
            </Button>
          )}
        </div>

        {isLoading ? (
          <Card>
            <CardContent className="py-12 text-center text-muted-foreground">
              Loading routing queue...
            </CardContent>
          </Card>
        ) : messages.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <GitBranch className="w-8 h-8 mx-auto mb-3 text-muted-foreground" />
              {hasActiveFilters ? (
                <>
                  <p className="text-muted-foreground font-medium">
                    No threads match your filters
                  </p>
                  <p className="text-sm text-muted-foreground mt-1">
                    Try a different source or search term.
                  </p>
                  <Button variant="outline" size="sm" className="mt-4" onClick={clearFilters}>
                    Clear filters
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-muted-foreground font-medium">No threads need routing</p>
                  <p className="text-sm text-muted-foreground mt-1">
                    All incoming threads have been assigned to a team
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {total} thread{total === 1 ? '' : 's'} awaiting assignment
            </p>

            {/* Desktop table */}
            <div className="hidden lg:block overflow-x-auto rounded-lg border">
              <table className="min-w-full divide-y divide-border">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="font-display px-4 py-3 text-xs font-medium uppercase tracking-[0.09em] text-left text-muted-foreground">
                      Sender
                    </th>
                    <th className="font-display px-4 py-3 text-xs font-medium uppercase tracking-[0.09em] text-left text-muted-foreground">
                      Subject
                    </th>
                    <th className="font-display px-4 py-3 text-xs font-medium uppercase tracking-[0.09em] text-left text-muted-foreground">
                      Received
                    </th>
                    <th className="font-display px-4 py-3 text-xs font-medium uppercase tracking-[0.09em] text-left text-muted-foreground">
                      Route to
                    </th>
                    <th className="font-display px-4 py-3 text-xs font-medium uppercase tracking-[0.09em] text-right text-muted-foreground">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y bg-background divide-border">
                  {messages.map((msg) => (
                    // Whole-row click opens the full conversation thread.
                    // Action cells (dept select, Route, Spam) stop propagation so they
                    // don't accidentally navigate when the agent is triaging in place.
                    <tr
                      key={msg.id}
                      className="hover:bg-muted/50 cursor-pointer"
                      onClick={() => navigate(`/threads/${msg.id}`)}
                    >
                      <td className="px-4 py-3">
                        <p className="text-sm font-medium truncate max-w-[200px]">{senderLabel(msg.sender)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-sm text-left truncate max-w-[300px] hover:underline text-foreground">
                          {msg.subject ?? '(no subject)'}
                        </span>
                      </td>
                      <td className="font-mono px-4 py-3 text-sm text-muted-foreground whitespace-nowrap">
                        {formatDate(msg.createdAt)}
                      </td>
                      <td className="px-4 py-3" onClick={(ev) => ev.stopPropagation()}>
                        <Select
                          value={String(selectedDept[msg.id] ?? '')}
                          onChange={(value) =>
                            setSelectedDept((prev) => ({
                              ...prev,
                              [msg.id]: Number(value),
                            }))
                          }
                          options={deptOptions}
                          placeholder="Select team…"
                          aria-label="Team to route to"
                          // sm: sits in a table row beside the row's small buttons.
                          size="sm"
                          className="min-w-[12rem]"
                        />
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(ev) => ev.stopPropagation()}
                      >
                        <div className="flex gap-2 justify-end">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleMarkSpam(msg.id)}
                            disabled={spamId === msg.id || routingId === msg.id}
                            aria-label="Resolve & move to spam"
                            title="Resolve & move to spam"
                          >
                            {spamId === msg.id ? (
                              '…'
                            ) : (
                              <>
                                <Ban className="w-3.5 h-3.5 mr-1" />
                                Resolve &amp; move to spam
                              </>
                            )}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => handleRoute(msg.id)}
                            disabled={
                              !selectedDept[msg.id] || routingId === msg.id || spamId === msg.id
                            }
                            aria-label="Route to the selected team"
                          >
                            {routingId === msg.id ? (
                              'Routing…'
                            ) : (
                              <>
                                <ArrowRight className="w-3.5 h-3.5 mr-1" />
                                Route
                              </>
                            )}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="lg:hidden space-y-3">
              {messages.map((msg) => (
                <Card
                  key={msg.id}
                  className="cursor-pointer"
                  onClick={() => navigate(`/threads/${msg.id}`)}
                >
                  <CardContent className="p-4 space-y-3">
                    <div>
                      <p className="text-sm font-medium">{senderLabel(msg.sender)}</p>
                      <p className="text-sm text-left text-muted-foreground hover:underline truncate w-full">
                        {msg.subject ?? '(no subject)'}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground mt-0.5">
                        {formatDate(msg.createdAt)}
                      </p>
                    </div>
                    {/* Action row — each control stops propagation individually so triaging
                        in place doesn't bubble up to the Card's open-thread handler. */}
                    <div className="flex flex-wrap gap-2 items-end">
                      {/* The wrapper stops the click: the menu renders in a portal, but React
                          still bubbles its clicks up the component tree to the Card. */}
                      <div className="flex-1" onClick={(ev) => ev.stopPropagation()}>
                        <Select
                          value={String(selectedDept[msg.id] ?? '')}
                          onChange={(value) =>
                            setSelectedDept((prev) => ({
                              ...prev,
                              [msg.id]: Number(value),
                            }))
                          }
                          options={deptOptions}
                          placeholder="Select team…"
                          aria-label="Team to route to"
                        />
                      </div>
                      <Button
                        size="sm"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handleRoute(msg.id);
                        }}
                        disabled={
                          !selectedDept[msg.id] || routingId === msg.id || spamId === msg.id
                        }
                        aria-label="Route to the selected team"
                        title="Route to the selected team"
                      >
                        {routingId === msg.id ? (
                          '…'
                        ) : (
                          <>
                            <ArrowRight className="mr-1 w-4 h-4" />
                            Route
                          </>
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handleMarkSpam(msg.id);
                        }}
                        disabled={spamId === msg.id || routingId === msg.id}
                        aria-label="Resolve & move to spam"
                        title="Resolve & move to spam"
                      >
                        {spamId === msg.id ? (
                          '…'
                        ) : (
                          <>
                            <Ban className="mr-1 w-4 h-4" />
                            Resolve &amp; move to spam
                          </>
                        )}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            {totalPages > 1 && (
              <Pagination
                currentPage={page}
                totalPages={totalPages}
                total={total}
                limit={PAGE_SIZE}
                onPageChange={setPage}
                loading={isLoading}
              />
            )}
          </>
        )}
      </div>
      {writingGuard.dialog}
    </>
  );
};
