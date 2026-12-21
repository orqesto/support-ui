/**
 * Workspace-specific filter options: assignees, teams, sources, labels, aliases.
 *
 * One fetch site for all of them, so the desktop bar and the mobile sheet cannot drift
 * onto different option sets — they render from the same object.
 */
import { QUEUE_LABELS } from '@/lib/threadStateLabels';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDepartmentContextKey } from '@/hooks/useDepartmentContextKey';
import { useDepartments } from '@/hooks/useDepartments';
import { useTeamsEnabled } from '@/hooks/useTeamsEnabled';
import { usePermissions } from '@/hooks/usePermissions';
import { assignmentService } from '@/services/assignment.service';
import { getMessageSourceOptions } from '@/features/messages/services/messageSourceOptions.service';
import { labelService, type Label } from '@/services/settings.service';
import { ReceivedAtOptionsError, describeReceivedAt } from '@/services/receivedAtOption';
import { messageService } from '@/services/message.service';
import { MICROSOFT_LABEL } from '@/lib/mailSource';
import { logger } from '@/lib/logger';
import { safeCssColor } from '@/lib/utils';
import { Permission } from '@/types/roles';
import { EMPTY_DYNAMIC_OPTIONS, type DynamicOptions, type FilterOption } from './filterSchema';
import { ALL_FILTER_SIGNALS, type FilterSignals } from '../aiStateOptions';
import { FILTER_SIGNALS_WAIT_MS } from '@/features/messages/hooks/readFilterSignals';
import { userFullName } from '@/lib/userName';

/** Channel headings for the source list — a bare list of mailbox names is unreadable. */
const CHANNEL_SECTION: Record<string, string> = {
  email: 'Email',
  gmail: 'Email',
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  slack: 'Slack',
  widget: 'Widget',
};

const MESSAGE_SOURCE_TYPES = Object.keys(CHANNEL_SECTION);

/** Resolved server-side, so they are available before any request completes. */
const STATIC_ASSIGNEES: FilterOption[] = [
  { value: 'me', label: 'Me' },
  { value: 'unassigned', label: 'Unassigned' },
];

export const useFilterOptions = (): DynamicOptions => {
  const { data: departments = [] } = useDepartments();
  const teamsEnabled = useTeamsEnabled();
  // Seeded, not empty: 'Me' and 'Unassigned' need no lookup, and a filter with zero
  // options is dropped from the schema entirely — so an empty initial value made the
  // whole Assignee filter blink out of existence until the fetch returned.
  const [assignees, setAssignees] = useState<FilterOption[]>(STATIC_ASSIGNEES);
  const [sources, setSources] = useState<FilterOption[]>([]);
  const [labels, setLabels] = useState<FilterOption[]>([]);
  const [aliases, setAliases] = useState<FilterOption[]>([]);
  // The list could not be read (timed out, failed): the filter stays and says so, with a retry.
  const [aliasesFailed, setAliasesFailed] = useState<{ timedOut: boolean } | null>(null);
  const [aliasesAttempt, setAliasesAttempt] = useState(0);
  // `undefined` until read; `null` on an older backend (a 2xx answer without `signals`); every
  // signal on for a failed read (getFilterSignals).
  const [signals, setSignals] = useState<FilterSignals | null | undefined>(undefined);
  // The read took longer than the list waits for it (FILTER_SIGNALS_WAIT_MS).
  const [signalsWaitedOut, setSignalsWaitedOut] = useState(false);
  const retryAliases = useCallback(() => setAliasesAttempt((attempt) => attempt + 1), []);
  // The backend scopes both the source list and the alias list by department, so a
  // department switch has to refetch or the picker offers rows this scope cannot see.
  const departmentKey = useDepartmentContextKey();
  const { hasPermission } = usePermissions();
  const canViewLabels = hasPermission(Permission.VIEW_LABELS);

  useEffect(() => {
    let cancelled = false;

    assignmentService
      .getAssignableUsers()
      .then((users) => {
        if (cancelled) return;
        setAssignees([
          ...STATIC_ASSIGNEES,
          ...users.map((user) => ({
            value: String(user.id),
            label: userFullName(user) || user.email,
          })),
        ]);
      })
      .catch((err: unknown) => logger.error('Filter options: assignees failed', err));

    getMessageSourceOptions()
      .then((rows) => {
        if (cancelled) return;
        setSources(
          rows
            .filter((row) => MESSAGE_SOURCE_TYPES.includes(row.type))
            .map((row) => ({
              value: String(row.id),
              label: row.name,
              section:
                row.emailProvider === 'microsoft' ? MICROSOFT_LABEL : CHANNEL_SECTION[row.type],
            }))
        );
      })
      .catch((err: unknown) => logger.error('Filter options: sources failed', err));

    // Labels need VIEW_LABELS (an associate has none): no filter rather than a refused request.
    if (!canViewLabels) setLabels([]);
    else
      labelService
        .getLabels()
        .then((rows: Label[]) => {
          if (cancelled) return;
          setLabels(
            rows.map((row) => ({
              value: String(row.id),
              label: row.name,
              dot: safeCssColor(row.color),
            }))
          );
        })
        .catch((err: unknown) => logger.error('Filter options: labels failed', err));

    return () => {
      cancelled = true;
    };
  }, [departmentKey, canViewLabels]);

  // Its own effect so "Retry" asks for the addresses alone, not every option list again.
  useEffect(() => {
    let cancelled = false;
    // The workspace's filter signals ride on the same shared answer as the addresses below
    // (messageService.getFilterSignals): one request for both. Never rejects.
    void messageService.getFilterSignals().then((read) => {
      if (!cancelled) setSignals(read);
    });
    const waited = setTimeout(() => {
      if (!cancelled) setSignalsWaitedOut(true);
    }, FILTER_SIGNALS_WAIT_MS);
    // Addresses mail actually arrived at — derived from traffic, not configuration,
    // because configuration does not know: a source stores one address and nobody
    // registers its aliases. Below two the filter separates nothing, and an empty list
    // is also how a backend without the route reports in (the service eats the 404), so
    // in both cases it yields no options and the schema drops the filter entirely.
    messageService
      .getReceivedAtOptions()
      .then((rows) => {
        if (cancelled) return;
        setAliasesFailed(null);
        if (rows.length < 2) {
          setAliases([]);
          return;
        }
        // Grouped, because the two halves of this list are not the same kind of thing.
        // Measured on a live workspace: 99 options, of which 11 were the mailbox's own
        // addresses and 88 were customers who had once been cc'd or written to. Both are
        // legitimately filterable; only one is what someone opening this menu is looking
        // for. The backend already leads with ours, so this only labels the boundary.
        setAliases(
          rows.map((row) => ({
            value: row.address,
            label: row.address,
            section: row.ours ? 'This mailbox' : 'Also seen',
            hint: describeReceivedAt(row),
          }))
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // Absent route / no permission resolve to [] in the service; anything here is a read
        // that failed — shown as such, not as an empty list.
        logger.error('Filter options: received-at failed', err);
        setAliases([]);
        setAliasesFailed({ timedOut: err instanceof ReceivedAtOptionsError && err.timedOut });
      });

    return () => {
      cancelled = true;
      clearTimeout(waited);
    };
  }, [departmentKey, aliasesAttempt]);

  // Teams off: no options, so the schema drops the Team filter entirely.
  const departmentOptions = useMemo<FilterOption[]>(
    () =>
      !teamsEnabled
        ? []
        : [
            { value: 'needs_routing', label: QUEUE_LABELS.needs_routing },
            ...departments
              .filter((dept) => dept.active !== false)
              .map((dept) => ({
                value: String(dept.id),
                label: dept.name,
                dot: dept.color ? safeCssColor(dept.color) : undefined,
              })),
          ],
    [departments, teamsEnabled]
  );

  return useMemo(
    () => ({
      ...EMPTY_DYNAMIC_OPTIONS,
      assignees,
      departments: departmentOptions,
      sources,
      labels,
      aliases,
      // Until the answer lands, every signal on: what the backend offers when unsure, and how a
      // link's several AI States show as tokens meanwhile. An older backend narrows them then.
      signals: signals === undefined ? ALL_FILTER_SIGNALS : signals,
      signalsState: signals !== undefined ? 'known' : signalsWaitedOut ? 'waited' : 'loading',
      aliasesError: aliasesFailed
        ? {
            message: aliasesFailed.timedOut
              ? "Couldn't load addresses — it took too long."
              : "Couldn't load addresses.",
            onRetry: retryAliases,
          }
        : undefined,
    }),
    [
      assignees,
      departmentOptions,
      sources,
      labels,
      aliases,
      signals,
      signalsWaitedOut,
      aliasesFailed,
      retryAliases,
    ]
  );
};
