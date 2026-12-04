import { useEffect, useState } from 'react';
import { JiraIntegrationCard } from '@/features/settings/components/integrations/JiraIntegrationCard';
import { HipaaOffConnections } from '@/features/settings/components/HipaaOffConnections';
import type { AlertState } from '@/features/settings/components/integrations/types';
import { useHipaaMode } from '@/hooks/useHipaaMode';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { integrationsService, type Integration } from '@/services/integrations.service';
import { logger } from '@/lib/logger';

export const TicketAutomationSettings = () => {
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [loading, setLoading] = useState(true);
  const hipaaMode = useHipaaMode();
  const [alertDialog, setAlertDialog] = useState<AlertState>({
    open: false,
    title: '',
    description: '',
    variant: 'info',
  });

  useEffect(() => {
    fetchIntegrations().catch((error) => {
      logger.error('Failed to fetch integrations:', error);
    });
  }, []);

  const fetchIntegrations = async () => {
    try {
      const response = await integrationsService.getAll();
      if (response.success && response.data) {
        setIntegrations(response.data.map((integration) => ({ ...integration })));
      } else {
        logger.error('Failed to fetch integrations:', response.error);
        throw new Error(response.error ?? 'Failed to fetch integrations');
      }
    } catch (error) {
      logger.error('Failed to fetch integrations:', error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-center">Loading automation settings...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="mb-4">
        <h2 className="font-display text-lg font-semibold text-foreground">Ticket Automation</h2>
        <p className="text-sm text-muted-foreground">
          Configure how tickets are integrated with external systems and automated workflows.
        </p>
      </div>

      {/* Jira Integration */}
      {hipaaMode ? (
        <HipaaOffConnections
          title="Jira"
          integrations={integrations.filter((integration) => integration.type === 'jira')}
          onRefresh={fetchIntegrations}
          onShowAlert={setAlertDialog}
        />
      ) : (
        <JiraIntegrationCard
          integrations={integrations}
          onRefresh={fetchIntegrations}
          onShowAlert={setAlertDialog}
        />
      )}

      <AlertDialog
        open={alertDialog.open}
        onOpenChange={(open) => setAlertDialog({ ...alertDialog, open })}
        title={alertDialog.title}
        description={alertDialog.description}
        variant={alertDialog.variant}
      />
    </div>
  );
};
