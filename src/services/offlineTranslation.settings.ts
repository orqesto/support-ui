import { apiClient } from '@/lib/api-client';

export type OfflineTranslationSettings = {
  enabled: boolean;
  memoryMb: number;
  minMemoryMb: number;
  maxMemoryMb: number;
  languages: string[];
};
export type OfflineTranslationInput = { enabled?: boolean; memoryMb?: number };
const URL = '/api/admin/platform/settings/offline-translation';

export const offlineTranslationSettings = {
  get: async (): Promise<OfflineTranslationSettings> => {
    const { data } = await apiClient.get<{ data: OfflineTranslationSettings }>(URL);
    return data.data;
  },
  update: async (input: OfflineTranslationInput): Promise<void> => {
    await apiClient.put(URL, input);
  },
};
