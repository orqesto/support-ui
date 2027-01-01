import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type ColumnDef } from '@/components/ui/DataTable';
import { Toggle } from '@/components/ui/Toggle';
import { teamBuilderService, type TeamRuleRow } from '../../services/teamBuilder.service';
import { canSwitchRules, switchTeamRule } from './teamRuleSwitch';
import { RULE_TOGGLE_FAILED_MESSAGE } from '@/features/settings/ruleMessages';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { toast } from '@/lib/toast';
import { settingsPath } from '@/lib/settingsMap';
import { SLAConfigSettings } from '../SLAConfigSettings';
import { teamFilterPath } from '@/lib/teamFilterLink';

const PAGE_SIZE = 50;
const SYSTEM_TEXT = 'These rules are managed by the system.';

/**
 * Where each flow's rules are edited, from the Settings map so a moved section moves the link.
 * response and contradiction have no page.
 */
const SETTINGS_LINKS: Record<string, string> = {
  spam: settingsPath('rules', 'spam'),
  detection: settingsPath('rules', 'detection'),
  routing: settingsPath('rules', 'routing'),
  priority: settingsPath('rules', 'priority'),
  categories: settingsPath('organization', 'categories'),
  sla: settingsPath('organization', 'sla-config'),
  prompts: settingsPath('ai', 'prompts'),
};

/** The lists that can open filtered to one team (their rows say which team a rule belongs to). */
const TEAM_FILTERED = new Set(['spam', 'detection', 'routing']);

const linkOf = (flow: string, teamId: number): string | undefined => {
  const path = SETTINGS_LINKS[flow];
  return path && TEAM_FILTERED.has(flow) ? teamFilterPath(path, teamId) : path;
};

const dateOf = (iso: string | null): string => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString() : 'unknown';
};

const firedText = (row: TeamRuleRow): string => {
  if (row.matchCount === null) return 'Not recorded';
  if (row.matchCount === 0) return 'Never';
  return `${row.matchCount} times, last ${dateOf(row.lastMatchedAt)}`;
};

/** What the On/off column needs to switch a rule; absent for a flow that cannot be switched here. */
type RuleSwitch = { busyId: number | null; onSwitch: (row: TeamRuleRow, on: boolean) => void };

const stateCell = (row: TeamRuleRow, ruleSwitch: RuleSwitch | null) => {
  if (row.active === null) return '—';
  if (!ruleSwitch) {
    return (
      <Badge variant={row.active ? 'success' : 'secondary'}>{row.active ? 'On' : 'Off'}</Badge>
    );
  }
  return (
    <Toggle
      checked={row.active}
      onChange={(next) => ruleSwitch.onSwitch(row, next)}
      // One switch at a time: the list is read again after each.
      disabled={ruleSwitch.busyId !== null}
      label={row.active ? 'On' : 'Off'}
      ariaLabel={row.label}
    />
  );
};

const columnsOf = (ruleSwitch: RuleSwitch | null): ColumnDef<TeamRuleRow>[] => [
  { id: 'rule', header: 'Rule', cell: (row) => row.label },
  { id: 'active', header: 'On/off', cell: (row) => stateCell(row, ruleSwitch) },
  { id: 'fired', header: 'Fired', cell: firedText },
  { id: 'added', header: 'Added', cell: (row) => (row.createdAt ? dateOf(row.createdAt) : '—') },
];

type Props = { teamId: number; flow: string; counted: boolean };

/** A team's own SLA targets, edited here: the same editor as the workspace's, on the team's rows. */
const TeamSlaTab = ({ teamId }: { teamId: number }) => {
  const queryClient = useQueryClient();
  return (
    <div data-testid="team-rules-sla">
      <SLAConfigSettings
        teamId={teamId}
        onStored={() =>
          void queryClient.invalidateQueries({ queryKey: ['team-rule-summary', teamId] })
        }
      />
    </div>
  );
};

/** One flow's rules on a team. SLA targets are edited in place; the rest are listed. */
export const TeamRulesTab = (props: Props) =>
  props.flow === 'sla' ? <TeamSlaTab teamId={props.teamId} /> : <TeamRulesList {...props} />;

/** One flow's rules on a team, with an optional "Never fired" filter and paging. */
const TeamRulesList = ({ teamId, flow, counted }: Props) => {
  const [neverFired, setNeverFired] = useState(false);
  const [page, setPage] = useState(1);
  const filter = counted && neverFired;
  const { data, isError, isLoading, refetch } = useQuery({
    queryKey: ['team-rules', teamId, flow, filter, page],
    queryFn: () =>
      teamBuilderService.teamRules(teamId, {
        flow,
        ...(filter ? { neverFired: true } : {}),
        page,
        pageSize: PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
  });
  const link = linkOf(flow, teamId);
  const total = data?.total ?? 0;
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<number | null>(null);
  const onSwitch = (row: TeamRuleRow, on: boolean) => {
    if (busyId !== null) return;
    setBusyId(row.id);
    void switchTeamRule(flow, row.id, on)
      .catch((error: unknown) => {
        // The server says why when it refuses (a routing rule another team already holds, …).
        toast.error(getApiErrorMessage(error) ?? RULE_TOGGLE_FAILED_MESSAGE);
      })
      // Read again either way: a refused switch can still have changed the rule.
      .then(() =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: ['team-rules', teamId] }),
          queryClient.invalidateQueries({ queryKey: ['team-rule-summary', teamId] }),
        ])
      )
      .finally(() => setBusyId(null));
  };
  const columns = columnsOf(canSwitchRules(flow) ? { busyId, onSwitch } : null);
  return (
    <div className="space-y-3" data-testid={`team-rules-${flow}`}>
      {link ? (
        <Link to={link} className="text-sm text-primary underline">
          Edit these rules in Settings
        </Link>
      ) : (
        <Alert variant="info">{SYSTEM_TEXT}</Alert>
      )}
      <DataTable
        rows={data?.items ?? []}
        rowKey={(row) => row.id}
        columns={columns}
        isError={isError}
        onRetry={() => void refetch()}
        // Before the first answer there is nothing to say "no rules" about.
        empty={{ message: isLoading ? 'Loading rules…' : 'No rules in this flow.' }}
        toolbarStart={
          counted ? (
            <Toggle
              checked={neverFired}
              onChange={(next) => {
                setNeverFired(next);
                setPage(1);
              }}
              label="Never fired"
              ariaLabel="Never fired"
            />
          ) : undefined
        }
        pagination={{
          mode: 'server',
          page,
          totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
          total,
          limit: PAGE_SIZE,
          onPageChange: setPage,
        }}
      />
    </div>
  );
};
