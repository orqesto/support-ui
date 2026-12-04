import { useEffect, useState } from 'react';
import { EmailIntegrationCard } from '@/features/settings/components/integrations/EmailIntegrationCard';
import { GmailRowCount } from '@/features/settings/components/integrations/GmailCountReview';
import { MICROSOFT_DEFAULT_DAYS } from '@/features/settings/components/integrations/ImapSyncRangeDialog';
import { MicrosoftCountReview } from '@/features/settings/components/integrations/MicrosoftCountReview';
import { MicrosoftForm } from '@/features/settings/components/integrations/MicrosoftForm';
import {
  PauseSyncDialog,
  type PauseTarget,
} from '@/features/settings/components/integrations/PauseSyncDialog';
import type { IntegrationCardProps } from '@/features/settings/components/integrations/types';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { useCreateSourceDepartments } from '@/features/settings/hooks/useCreateSourceDepartments';
import type { MicrosoftConnectRequest } from '@/features/settings/services/microsoft-oauth.service';
import {
  useMicrosoftConnectedRow,
  useMicrosoftConnectStore,
  type MicrosoftPhase,
} from '@/features/settings/stores/microsoftConnectStore';
import { detectBrowser, getPopupUnblockInstructions } from '@/lib/browserDetect';
import type { Integration } from '@/services/integrations.service';
import { sourceAddressLabel } from '@/services/sourceAddressLabel';
import { useAuthStore } from '@/stores/authStore';

const PHASE_TEXT: Record<Exclude<MicrosoftPhase, 'idle'>, string> = {
  signing_in:
    'Finish signing in in the Microsoft window. If you closed that window, cancel and start again.',
  leaving: 'Opening the Microsoft sign-in page.',
  finishing: 'Connecting the mailbox. This can take up to a minute.',
};

export const MicrosoftIntegrationCard = ({
  integrations,
  onRefresh,
  onShowAlert,
  canConnect,
}: IntegrationCardProps & {
  /** The server can sign in to Microsoft. Without it, connected mailboxes are still managed here. */
  canConnect: boolean;
}) => {
  const departments = useCreateSourceDepartments();
  const [showForm, setShowForm] = useState(false);
  const [isKnowledgeBase, setIsKnowledgeBase] = useState(false);
  const [bulkImportDays, setBulkImportDays] = useState(MICROSOFT_DEFAULT_DAYS);
  const [pauseTarget, setPauseTarget] = useState<PauseTarget | null>(null);
  const flow = useMicrosoftConnectStore();
  const organizationId = useAuthStore(
    (state) => state.selectedOrganizationId ?? state.user?.organizationId ?? null
  );
  const ownFlow = flow.organizationId === organizationId;
  const phase = ownFlow ? flow.phase : 'idle';
  const blocked = ownFlow ? flow.blocked : null;
  const reviewId = ownFlow ? flow.reviewId : null;
  const connectedRow = useMicrosoftConnectedRow(integrations);
  const { finishFullPage, takeOutcome, rereadConnectedRow, showReview } = flow;

  // With a team selected, the list may leave out the mailbox just connected: it is shown anyway.
  const rows = connectedRow ? [...integrations, connectedRow] : integrations;

  const refresh = async () => {
    await Promise.all([onRefresh(), rereadConnectedRow()]);
  };

  const teams = {
    departmentIds: departments.selectedIds,
    defaultDepartmentId: departments.defaultId,
  };
  const signIn = (request: MicrosoftConnectRequest) => flow.signIn(request, teams);
  const signInAgain = (integration: Integration) => signIn({ sourceId: integration.id });

  // A full-page sign-in that came back here. The store takes it once, also under StrictMode.
  useEffect(() => {
    void finishFullPage();
  }, [finishFullPage]);

  // A result is shown once, also one that came while the card was closed.
  const outcome = ownFlow ? flow.outcome : null;
  useEffect(() => {
    if (!outcome) return;
    const taken = takeOutcome();
    if (!taken) return;
    if (taken.closeForm) {
      setShowForm(false);
      setIsKnowledgeBase(false);
      setBulkImportDays(MICROSOFT_DEFAULT_DAYS);
    }
    const reread = taken.reread
      ? onRefresh().then(
          () => true,
          () => false
        )
      : Promise.resolve(true);
    void reread.then((listRead) =>
      onShowAlert(
        listRead
          ? taken.alert
          : {
              ...taken.alert,
              description: `${taken.alert.description}\n\nThe list could not be refreshed. Reload the page to see the change.`,
              variant: taken.alert.variant === 'success' ? 'warning' : taken.alert.variant,
            }
      )
    );
    // On the outcome's arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outcome]);

  return (
    <>
      <EmailIntegrationCard
        integrations={rows}
        onRefresh={refresh}
        onShowAlert={onShowAlert}
        provider="microsoft"
        microsoft={{
          canConnect,
          onAdd: () => setShowForm((shown) => !shown),
          onSignInAgain: signInAgain,
          onPause: (integration) =>
            setPauseTarget({
              id: integration.id,
              name: sourceAddressLabel(integration),
              type: 'email',
            }),
          rowExtra: (integration) => (
            <GmailRowCount
              integration={integration}
              open={reviewId === integration.id}
              autoStart={reviewId === integration.id && flow.autoStartId === integration.id}
              onOpen={() => showReview(integration.id)}
              onClose={() => showReview(null)}
              onRefresh={refresh}
              onShowAlert={onShowAlert}
              onReconnect={() => signInAgain(integration)}
              renderReview={(review) => (
                <MicrosoftCountReview
                  integration={integration}
                  {...review}
                  onAutoStartOver={() => flow.endAutoStart(integration.id)}
                />
              )}
            />
          ),
          panel: (
            <>
              {phase !== 'idle' && (
                <div
                  role="status"
                  className="flex flex-wrap gap-3 items-center p-4 rounded-lg border bg-muted/40"
                >
                  <Spinner size={20} className="text-muted-foreground" />
                  <p className="flex-1 min-w-48 text-sm">{PHASE_TEXT[phase]}</p>
                  {phase === 'signing_in' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={flow.cancel}
                    >
                      Cancel sign-in
                    </Button>
                  )}
                </div>
              )}
              {blocked && (
                <Alert variant="warning" className="p-3 space-y-2 text-sm">
                  <p className="font-medium">Your browser blocked the Microsoft window.</p>
                  <p>{getPopupUnblockInstructions(detectBrowser())}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => void signIn(blocked)}>
                      Try again
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void flow.signInFullPage(blocked, teams)}
                    >
                      Continue without a pop-up
                    </Button>
                  </div>
                  <p className="text-xs">Without a pop-up, this whole page goes to Microsoft.</p>
                </Alert>
              )}
              {showForm && canConnect && (
                <MicrosoftForm
                  isKnowledgeBase={isKnowledgeBase}
                  bulkImportDays={bulkImportDays}
                  busy={phase !== 'idle'}
                  departments={departments}
                  onKnowledgeBaseChange={setIsKnowledgeBase}
                  onDaysChange={setBulkImportDays}
                  onConnect={() =>
                    void signIn({
                      bulkImportDays,
                      startPaused: true,
                      ...(isKnowledgeBase ? { isKnowledgeBase: true as const } : {}),
                    })
                  }
                  onCancel={() => setShowForm(false)}
                />
              )}
            </>
          ),
        }}
      />
      <PauseSyncDialog
        target={pauseTarget}
        onClose={() => setPauseTarget(null)}
        onPaused={refresh}
        onShowAlert={onShowAlert}
      />
    </>
  );
};
