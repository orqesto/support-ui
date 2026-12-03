import { apiClient } from '@/lib/api-client';

/** `GET /api/admin/platform/hipaa`: global admins only, read only, no secrets. */
export type PlatformHipaa = {
  enabled: boolean;
  allowedHosts: string[];
  awsRegions: string[];
  /** Names of settings the server could not read; never their values. */
  invalidSettings: string[];
  blockedFeatures: string[];
};

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

export const platformHipaaService = {
  get: async (): Promise<PlatformHipaa> => {
    const { data } = await apiClient.get<{ data?: Record<string, unknown> }>(
      '/api/admin/platform/hipaa'
    );
    // Without a plain true or false the page must not say the mode is off.
    if (typeof data.data?.enabled !== 'boolean') throw new Error('Unreadable HIPAA mode answer');
    return {
      enabled: data.data.enabled,
      allowedHosts: strings(data.data.allowedHosts),
      awsRegions: strings(data.data.awsRegions),
      invalidSettings: strings(data.data.invalidSettings),
      blockedFeatures: strings(data.data.blockedFeatures),
    };
  },
};
