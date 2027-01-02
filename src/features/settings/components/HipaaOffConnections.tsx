import { useState } from 'react';
import { HipaaOffNote } from '@/components/shared/HipaaOffNote';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { logger } from '@/lib/logger';
import { integrationsService, type Integration } from '@/services/integrations.service';
import type { AlertState } from '@/types/alert';

/** The saved settings a person may read here. A fixed list: a key or token is never in it. */
const READABLE: ReadonlyArray<[key: string, label: string]> = [
  ['displayName', 'Name'],
  ['apiUrl', 'Address'],
  ['baseUrl', 'Address'],
  ['email', 'Account'],
  ['projectKey', 'Project'],
  ['spaceKeys', 'Spaces'],
  ['phoneNumberId', 'Phone number id'],
  ['wabaId', 'Business account id'],
  ['searchQuery', 'Search'],
  ['aliases', 'Aliases'],
  ['defaultChatModel', 'Model'],
  ['defaultModel', 'Model'],
];

const readable = (integration: Integration): string[] => {
  const config = ((integration as { config?: unknown }).config ?? {}) as Record<string, unknown>;
  const lines = READABLE.flatMap(([key, label]) => {
    const value = config[key];
    const text = Array.isArray(value) ? value.join(', ') : value;
    return typeof text === 'string' && text !== '' ? [`${label}: ${text}`] : [];
  });
  return integration.mailboxAddress ? [`Mailbox: ${integration.mailboxAddress}`, ...lines] : lines;
};

/**
 * A connection type HIPAA mode switches off: what is saved stays readable, and each connection can
 * be switched off or deleted. Nothing can be added, edited, tested or switched on.
 */
export const HipaaOffConnections = ({
  title,
  integrations,
  onRefresh,
  onShowAlert,
}: {
  title: string;
  /** Only the connections of this kind. */
  integrations: Integration[];
  onRefresh: () => Promise<void>;
  onShowAlert: (alert: AlertState) => void;
}) => {
  const [busy, setBusy] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Integration | null>(null);

  const act = async (id: number, action: () => Promise<unknown>, failure: string) => {
    setBusy(id);
    try {
      await action();
      await onRefresh();
    } catch (error) {
      logger.error(failure, error);
      onShowAlert({
        open: true,
        title: 'Error',
        description: getApiErrorMessage(error) ?? failure,
        variant: 'error',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <HipaaOffNote />
        {integrations.map((integration) => (
          <div
            key={integration.id}
            className="flex flex-wrap gap-3 justify-between items-start p-3 rounded-md border"
          >
            <div className="min-w-0">
              <p className="flex gap-2 items-center text-sm font-medium">
                {integration.name}
                <Badge variant="secondary">{integration.enabled ? 'Saved as on' : 'Off'}</Badge>
              </p>
              {readable(integration).map((line) => (
                <p key={line} className="text-xs text-muted-foreground break-words">
                  {line}
                </p>
              ))}
            </div>
            <div className="flex gap-2">
              {integration.enabled && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  aria-label={`Switch off ${integration.name}`}
                  onClick={() =>
                    void act(
                      integration.id,
                      () =>
                        integrationsService.update(integration.id, {
                          type: integration.type,
                          enabled: false,
                        }),
                      `Could not switch off ${integration.name}`
                    )
                  }
                >
                  Switch off
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                aria-label={`Delete ${integration.name}`}
                onClick={() => setDeleting(integration)}
              >
                Delete
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Delete ${deleting?.name ?? 'connection'}?`}
        description="The connection and its saved settings are deleted. This cannot be undone."
        confirmText="Delete"
        onConfirm={() => {
          if (!deleting) return;
          void act(
            deleting.id,
            () => integrationsService.delete(deleting.id, deleting.type),
            `Could not delete ${deleting.name}`
          );
        }}
      />
    </Card>
  );
};
