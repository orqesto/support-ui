import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { departmentService, type Department, type TeamPlan } from '@/services/department.service';
import { useAuthStore } from '@/stores/authStore';

/**
 * Used only where no QueryClientProvider is mounted (an isolated component in a test): the
 * query is then disabled, nothing is fetched, and the teams state reads 'unknown' (= on), as
 * for a list that has not loaded. The app always has a provider.
 */
let noProviderClient: QueryClient | undefined;
// Created on first use, never at import: some tests mock the whole query module.
const getNoProviderClient = (): QueryClient => (noProviderClient ??= new QueryClient());

type DepartmentsQueryData = {
  departments: Department[];
  /** The list response's `teamsEnabled`; undefined on a backend that does not send it yet. */
  teamsEnabled: boolean | undefined;
  /** The list response's `teamPlan`; null = sent as null, undefined = a backend that does not send it. */
  teamPlan: TeamPlan | null | undefined;
};

/**
 * `includeInactive`: soft-deleted departments too (each carries `active: false`) — for a view
 * whose "all departments" is the server's, which counts them (the KB cases report).
 *
 * Besides the query result, returns `teamsEnabled` as the backend sent it (undefined on an
 * older backend, null while nothing is loaded). Read it through `useTeamsEnabled`, which derives a value when it is missing.
 */
export const useDepartments = ({
  includeInactive = false,
  enabled = true,
}: {
  includeInactive?: boolean;
  /** False: nothing is read (yet); a list already cached is still returned. */
  enabled?: boolean;
} = {}) => {
  // Departments are per-workspace, so the cache entry must be too — same shape as
  // `useNotificationCounts`. Keyed on `['departments']` alone, an
  // in-place org switch (the console's WorkspaceShell repoints the context on mount)
  // kept serving workspace A's list for the 5-minute staleTime, so workspace B's threads
  // wore A's department labels.
  const orgId = useAuthStore(
    (state) => state.selectedOrganizationId ?? state.user?.organizationId ?? null
  );
  const providedClient = useContext(QueryClientContext);
  const query = useQuery<DepartmentsQueryData>(
    {
      queryKey: includeInactive ? ['departments', orgId, 'with-inactive'] : ['departments', orgId],
      // Wrap in an arrow: getAll takes an optional `includeInactive` flag, and React Query
      // would otherwise pass its QueryFunctionContext as that argument.
      queryFn: async () => {
        let teamsEnabled: boolean | undefined;
        let teamPlan: TeamPlan | null | undefined;
        const departments = await departmentService.getAll(includeInactive, (value, plan) => {
          teamsEnabled = value;
          teamPlan = plan;
        });
        return { departments, teamsEnabled, teamPlan };
      },
      staleTime: 5 * 60 * 1000, // 5 min
      enabled: providedClient !== undefined && enabled,
    },
    providedClient ?? getNoProviderClient()
  );
  // `null` = not known (loading or failed): see `deriveTeamsMode`.
  return {
    ...query,
    data: query.data?.departments,
    teamsEnabled: query.data ? query.data.teamsEnabled : null,
    teamPlan: query.data?.teamPlan,
  };
};

export const useDepartmentById = (id: number | null | undefined): Department | undefined => {
  const { data } = useDepartments();
  if (id === null || id === undefined) return undefined;
  return data?.find((dept) => dept.id === id);
};
