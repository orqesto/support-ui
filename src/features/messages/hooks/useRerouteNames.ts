import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { scopedLookup } from '@/lib/scopedLookup';
import type { ApiResponse, Category } from '@/types';
import { useDepartments } from '@/hooks/useDepartments';
import type { RerouteNames } from '../components/messageActivityTimeline';

/**
 * Team and category names for the history lines "Team/category re-decided" (the audit entry
 * stores ids). Both are read only when the thread has such an entry; both lists are the ones the
 * app already loads and caches.
 */
export const useRerouteNames = (needed: boolean): RerouteNames => {
  const { data: departments } = useDepartments({ includeInactive: true, enabled: needed });
  const categories = useQuery({
    queryKey: ['reroute-names', 'categories'],
    // Same lookup (and shared one-minute cache) as the tickets category service.
    queryFn: async () =>
      (
        await scopedLookup('categories', async () => {
          const response = await apiClient.get<ApiResponse<Category[]>>('/api/settings/categories');
          return response.data;
        })
      ).data ?? [],
    retry: false,
    enabled: needed,
    staleTime: 5 * 60 * 1000,
  });
  return useMemo(() => {
    const teamById = new Map((departments ?? []).map((dept) => [dept.id, dept.name]));
    const categoryById = new Map((categories.data ?? []).map((cat) => [cat.id, cat.name]));
    return {
      team: (id) => teamById.get(id),
      category: (id) => categoryById.get(id),
    };
  }, [departments, categories.data]);
};
