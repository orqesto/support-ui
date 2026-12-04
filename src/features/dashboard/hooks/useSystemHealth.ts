import { useState, useEffect, useCallback } from 'react';
import { useEmailProcessing } from '@/hooks/useEmailProcessing';
import { useVisiblePolling } from '@/hooks/useVisiblePolling';
import { logger } from '@/lib/logger';
import { healthService, type HealthResponse } from '@/features/dashboard/services/health.service';

type SystemHealth = {
  health: HealthResponse | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  isWebSocketConnected: boolean;
};

export const useSystemHealth = (pollInterval = 10000): SystemHealth => {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Get WebSocket status from email processing hook (disabled to avoid unnecessary subscriptions)
  const { socket } = useEmailProcessing(false);
  const isWebSocketConnected = socket?.connected ?? false;

  const fetchHealth = useCallback(async () => {
    try {
      setError(null);
      const response = await healthService.getStatus();
      if (response.success && response.data) {
        setHealth(response.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch health status');
      logger.error('Health check failed:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial fetch
  useEffect(() => {
    fetchHealth().catch((error) => {
      logger.error('Failed to fetch health:', error);
    });
  }, [fetchHealth]);

  // Poll for updates (not while the tab is hidden or idle)
  const tick = useCallback(() => void fetchHealth(), [fetchHealth]);
  useVisiblePolling(tick, true, pollInterval, { immediate: false });

  return {
    health,
    loading,
    error,
    refresh: fetchHealth,
    isWebSocketConnected,
  };
};
