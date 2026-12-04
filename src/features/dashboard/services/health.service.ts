import { apiClient } from '@/lib/api-client';

export type ServiceStatus = {
  /** `idle`: not checked, because nothing is using the database. Neither up nor down. */
  status: 'active' | 'inactive' | 'error' | 'idle';
  message?: string;
  lastCheck?: string;
};

export type HealthResponse = {
  success: boolean;
  timestamp: string;
  services: {
    database: ServiceStatus;
    email: ServiceStatus;
    telegram: ServiceStatus;
    websocket: ServiceStatus;
    ai: ServiceStatus;
  };
};

export type ApiResponse<T> = {
  success: boolean;
  data?: T;
  error?: string;
};

export const healthService = {
  getStatus: async (): Promise<ApiResponse<HealthResponse>> => {
    const response = await apiClient.get<HealthResponse>('/api/health/status');
    return { success: true, data: response.data };
  },
};
