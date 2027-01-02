import { useHipaaMode } from '@/hooks/useHipaaMode';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { HipaaOffConnections } from '@/features/settings/components/HipaaOffConnections';
import { Bot } from 'lucide-react';
import { useState, useEffect, useCallback } from 'react';
import {
  AiProviderModeSwitch,
  modeSwitchErrorText,
} from '@/features/settings/components/AiProviderModeSwitch';
import {
  loadAiStatus,
  type AiStatus,
  AiUnavailableNotice,
  FREE_AI_ALLOWANCE_USED,
} from '@/features/subscription';
import { AIProviderHealthCheck } from '@/features/settings/components/AIProviderHealthCheck';
import { AckReplyPerSourceList } from '@/features/settings/components/AckReplyPerSourceList';
import { AINoProviderBanner } from '@/features/settings/components/AINoProviderBanner';
import { ProviderCostRatesCard } from '@/features/settings/components/ProviderCostRatesCard';
import { VisionSettings } from '@/features/settings/components/VisionSettings';
import { AnthropicProviderCard } from '@/features/settings/components/providers/AnthropicProviderCard';
import { BedrockProviderCard } from '@/features/settings/components/providers/BedrockProviderCard';
import { CustomProviderCard } from '@/features/settings/components/providers/CustomProviderCard';
import { DeepSeekProviderCard } from '@/features/settings/components/providers/DeepSeekProviderCard';
import { OpenAIProviderCard } from '@/features/settings/components/providers/OpenAIProviderCard';
import { PerplexityProviderCard } from '@/features/settings/components/providers/PerplexityProviderCard';
import { QwenProviderCard } from '@/features/settings/components/providers/QwenProviderCard';
import { OllamaProviderCard } from '@/features/settings/components/providers/OllamaProviderCard';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { Button } from '@/components/ui/Button';
import { aiService } from '@/services/ai.service';
import { onboardingService } from '@/services/onboarding.service';
import { organizationService } from '@/services/organization.service';
import { subscriptionService } from '@/services/subscription.service';
import { integrationsService, type Integration } from '@/services/integrations.service';
import { isAIProviderType, type AIModel, type AIProvider } from '@/types/aiProviders';
import { logger } from '@/lib/logger';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { subscribeToEvent, unsubscribeFromEvent } from '@/lib/socketManager';
import { settingsPath, settingsPathText } from '@/lib/settingsMap';

export const AIProvidersSettings = ({
  showModeSwitch = false,
  showCostRates = false,
}: {
  showModeSwitch?: boolean;
  /** Settings only — the onboarding wizard renders this page too, where rates are noise. */
  showCostRates?: boolean;
}) => {
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [testing, setTesting] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [toggling, setToggling] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showModels, setShowModels] = useState<Record<string, boolean>>({});

  // AI-mode switch (org_admin, Settings only — omitted in the onboarding wizard, which has
  // its own intent-based AiChoiceStep). Reflects the mode the workspace RUNS on (audit A-F1): an
  // unset choice is resolved by the backend, often to our AI.
  const [aiMode, setAiMode] = useState<'byo' | 'managed'>('byo');
  // The stored choice; undefined = none stored (then "Bring your own keys" still writes one).
  const [storedMode, setStoredMode] = useState<'byo' | 'managed' | undefined>(undefined);
  const [managedAvailable, setManagedAvailable] = useState(false);
  // `ai` of /api/usage/current: the Free starter allowance decides whether "Use our AI" can be
  // switched on; `unavailableReason` says why no AI runs (verify email, own key).
  const [aiStatus, setAiStatus] = useState<AiStatus | undefined>(undefined);
  const starter = aiStatus?.starterAllowance;
  // The mode switch was refused with FREE_AI_ALLOWANCE_USED: the card says so from then on.
  const [allowanceRefused, setAllowanceRefused] = useState(false);
  const [isFree, setIsFree] = useState(false);
  const [modeSaving, setModeSaving] = useState(false);
  const hipaaMode = useHipaaMode();

  const [openaiModels, setOpenaiModels] = useState<AIModel[]>([]);
  const [anthropicModels, setAnthropicModels] = useState<AIModel[]>([]);
  const [deepseekModels, setDeepseekModels] = useState<AIModel[]>([]);
  const [perplexityModels, setPerplexityModels] = useState<AIModel[]>([]);
  const [qwenModels, setQwenModels] = useState<AIModel[]>([]);
  const [ollamaModels, setOllamaModels] = useState<AIModel[]>([]);

  const [alertDialog, setAlertDialog] = useState<{
    open: boolean;
    title: string;
    description: string;
    variant: 'success' | 'error' | 'warning' | 'info';
  }>({ open: false, title: '', description: '', variant: 'info' });

  const [deleteConfirm, setDeleteConfirm] = useState<{
    id: number;
    name: string;
    type: string;
  } | null>(null);

  useEffect(() => {
    Promise.all([fetchIntegrations(), loadModels()]).catch((error) => {
      logger.error('Failed to initialize:', error);
    });
  }, []);

  useEffect(() => {
    if (!showModeSwitch) return undefined;
    // Answers that land after the page is gone are dropped: a late setState after unmount ran
    // after the test environment was torn down and failed CI ("window is not defined").
    let active = true;
    Promise.all([organizationService.getAiModeState(), onboardingService.getStatus()])
      .then(([mode, status]) => {
        if (!active) return;
        setAiMode(mode.resolved);
        setStoredMode(mode.stored);
        setManagedAvailable(status.managedAiAvailable ?? false);
      })
      .catch((error) => logger.error('Failed to load AI mode:', error));
    // Their own tries (neither throws): an older backend or a failure leaves them unknown.
    void loadAiStatus().then((status) => {
      if (active) setAiStatus(status);
    });
    void subscriptionService.getPlanName().then((name) => {
      if (active) setIsFree(name === 'free');
    });
    return () => {
      active = false;
    };
  }, [showModeSwitch]);

  const handleProviderDisabled = useCallback((data: unknown) => {
    const event = data as { name?: string; provider?: string; reason?: string };
    const label = event.name ?? event.provider ?? 'An AI provider';
    fetchIntegrations().catch((err) => logger.error('Failed to refresh integrations:', err));
    setAlertDialog({
      open: true,
      title: 'AI Provider Disabled',
      description: `${label} was automatically disabled due to a health check failure${event.reason ? `: ${event.reason}` : '.'} Please review and re-enable it once the issue is resolved.`,
      variant: 'warning',
    });
  }, []);

  useEffect(() => {
    subscribeToEvent('provider_disabled', handleProviderDisabled);
    return () => unsubscribeFromEvent('provider_disabled', handleProviderDisabled);
  }, [handleProviderDisabled]);

  const fetchIntegrations = async () => {
    try {
      const response = await integrationsService.getAll();
      if (response.success && response.data) {
        setIntegrations(
          response.data.filter(
            (integ) => isAIProviderType(integ.type) || integ.type === 'local_embeddings'
          )
        );
      }
    } catch (error) {
      logger.error('Failed to fetch integrations:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadModels = async () => {
    // HIPAA mode: no card of these providers is shown, and their model lists are refused.
    if (useHipaaModeStore.getState().hipaaMode) return;
    try {
      const [openaiRes, anthropicRes, deepseekRes, perplexityRes, qwenRes, ollamaRes] =
        await Promise.all([
          aiService.getModels('openai'),
          aiService.getModels('anthropic'),
          aiService.getModels('deepseek'),
          aiService.getModels('perplexity'),
          aiService.getModels('qwen'),
          aiService.getModels('ollama'),
        ]);

      if (openaiRes.success) setOpenaiModels(openaiRes.data.all);
      if (anthropicRes.success) setAnthropicModels(anthropicRes.data.all);
      if (deepseekRes.success) setDeepseekModels(deepseekRes.data.all);
      if (perplexityRes.success) setPerplexityModels(perplexityRes.data.all);
      if (qwenRes.success) setQwenModels(qwenRes.data.all);
      if (ollamaRes.success) setOllamaModels(ollamaRes.data.all);
    } catch (error) {
      logger.error('Failed to load AI models:', error);
    }
  };

  const handleSelectMode = async (next: 'byo' | 'managed') => {
    // Nothing stored yet: "Bring your own keys" is written even when it is what runs now, so a
    // later email verification does not move the workspace onto our AI (audit A-F1).
    const pinUnsetByo = next === 'byo' && storedMode === undefined;
    if ((next === aiMode && !pinUnsetByo) || modeSaving) return;
    setModeSaving(true);
    try {
      await organizationService.setAiModeSelf(next);
      setAiMode(next);
      setStoredMode(next);
      setAlertDialog({
        open: true,
        title: next === 'managed' ? 'Managed AI enabled' : 'Your own provider enabled',
        description:
          next === 'managed'
            ? 'We now handle the AI for this workspace. Your own provider keys are kept but not used while managed AI is on.'
            : 'AI now uses your own provider. Configure a provider below to turn AI features on.',
        variant: 'success',
      });
    } catch (error) {
      // apiClient rejects with an Error carrying `.data` (the 403 body incl. `code`).
      const err = error as { data?: { code?: string; message?: string }; message?: string };
      const code = err.data?.code;
      if (code === FREE_AI_ALLOWANCE_USED) {
        setAllowanceRefused(true);
        void loadAiStatus().then(setAiStatus);
      }
      const description = modeSwitchErrorText(code, err.data?.message ?? err.message);
      setAlertDialog({ open: true, title: 'Could not switch AI mode', description, variant: 'error' });
    } finally {
      setModeSaving(false);
    }
  };

  const saveIntegration = async (
    name: string,
    type: AIProvider,
    config: Record<string, string | number | boolean>
  ): Promise<boolean> => {
    setSaving(type);
    try {
      const response = await integrationsService.upsert({
        name,
        type,
        enabled: true,
        config,
      });

      if (response.success) {
        await fetchIntegrations();
        setEditingId(null);
        setAlertDialog({
          open: true,
          title: 'Success',
          description: `${name} integration saved successfully!`,
          variant: 'success',
        });
        return true;
      }
      // Answered, but not saved: the form stays open, so say that nothing was stored.
      setAlertDialog({
        open: true,
        title: 'Error',
        description: `Failed to save ${name} integration`,
        variant: 'error',
      });
      return false;
    } catch (error) {
      logger.error(`Failed to save ${name} integration:`, error);
      setAlertDialog({
        open: true,
        title: 'Error',
        // A refusal carries the server's own sentence ("An API key is required for …"); a server
        // failure does not, and gets ours.
        description: getApiErrorMessage(error) ?? `Failed to save ${name} integration`,
        variant: 'error',
      });
      // The card keeps its form open with what was typed: the admin corrects it and saves again.
      return false;
    } finally {
      setSaving(null);
    }
  };

  const handleDeleteClick = (id: number, name: string, type: string) => {
    setDeleteConfirm({ id, name, type });
  };

  const confirmDelete = async () => {
    if (!deleteConfirm) return;

    const { id, name, type } = deleteConfirm;
    setDeleting(id);
    setDeleteConfirm(null);

    try {
      const response = await integrationsService.delete(id, type);

      if (response.success) {
        await fetchIntegrations();
      } else {
        setAlertDialog({
          open: true,
          title: 'Error',
          description: `Failed to delete ${name}: ${response.error ?? 'Unknown error'}`,
          variant: 'error',
        });
      }
    } catch (error) {
      logger.error(`Failed to delete ${name}:`, error);
      setAlertDialog({
        open: true,
        title: 'Error',
        description: `Failed to delete ${name}. Check console for details.`,
        variant: 'error',
      });
    } finally {
      setDeleting(null);
    }
  };

  const cancelDelete = () => {
    setDeleteConfirm(null);
  };

  const toggleEnabled = async (id: number, currentEnabled: boolean, name: string, type: string) => {
    setToggling(id);
    const isEnabling = !currentEnabled;

    setIntegrations((prevIntegrations) =>
      prevIntegrations.map((integration) => {
        if (integration.id === id) {
          return { ...integration, enabled: isEnabling };
        }
        if (isEnabling && isAIProviderType(integration.type)) {
          return { ...integration, enabled: false };
        }
        return integration;
      })
    );

    try {
      const updatePayload: { type: string } & Partial<{
        name: string;
        enabled: boolean;
        config: Record<string, unknown>;
      }> & { disableOtherAIProviders?: boolean } = {
        enabled: isEnabling,
        type,
        disableOtherAIProviders: isEnabling,
      };

      const response = await integrationsService.update(id, updatePayload);
      if (response.success) {
        await fetchIntegrations();
        const successMessage = isEnabling
          ? `${name} enabled successfully! Other AI providers have been disabled.`
          : `${name} disabled successfully!`;
        setAlertDialog({
          open: true,
          title: 'Success',
          description: successMessage,
          variant: 'success',
        });
      } else {
        setIntegrations((prevIntegrations) =>
          prevIntegrations.map((integration) =>
            integration.id === id ? { ...integration, enabled: currentEnabled } : integration
          )
        );
        setAlertDialog({
          open: true,
          title: 'Error',
          description:
            response.error ?? `Failed to ${!currentEnabled ? 'enable' : 'disable'} ${name}`,
          variant: 'error',
        });
        // Switching one on had shown every other provider as off: the server changed none.
        await fetchIntegrations();
      }
    } catch (error) {
      setIntegrations((prevIntegrations) =>
        prevIntegrations.map((integration) =>
          integration.id === id ? { ...integration, enabled: currentEnabled } : integration
        )
      );
      logger.error(`Failed to toggle ${name}:`, error);
      setAlertDialog({
        open: true,
        title: 'Error',
        description:
          getApiErrorMessage(error) ?? `Failed to ${!currentEnabled ? 'enable' : 'disable'} ${name}`,
        variant: 'error',
      });
      // Switching one on had shown every other provider as off: a refusal changed none of them.
      await fetchIntegrations().catch(() => undefined);
    } finally {
      setToggling(null);
    }
  };

  const testConnection = async (id: number, name: string, type: string) => {
    setTesting(id);
    try {
      const response = await integrationsService.test(id, type);
      if (response.success) {
        setAlertDialog({
          open: true,
          title: 'Test Successful',
          description: `${name} connection test successful!`,
          variant: 'success',
        });
      } else {
        setAlertDialog({
          open: true,
          title: 'Test Failed',
          description: `${name} connection test failed: ${response.message}`,
          variant: 'error',
        });
      }
    } catch (error) {
      logger.error(`Failed to test ${name} connection:`, error);
      setAlertDialog({
        open: true,
        title: 'Test Failed',
        description: `Failed to test ${name} connection`,
        variant: 'error',
      });
    } finally {
      setTesting(null);
    }
  };

  const toggleModels = (integrationId: number) => {
    setShowModels((prev) => ({
      ...prev,
      [integrationId]: !prev[integrationId],
    }));
  };

  if (loading) {
    return <div className="py-12 text-center">Loading AI providers...</div>;
  }

  const openaiIntegrations = integrations.filter((integ) => integ.type === 'openai');
  const anthropicIntegrations = integrations.filter((integ) => integ.type === 'anthropic');
  const deepseekIntegrations = integrations.filter((integ) => integ.type === 'deepseek');
  const perplexityIntegrations = integrations.filter((integ) => integ.type === 'perplexity');
  const qwenIntegrations = integrations.filter((integ) => integ.type === 'qwen');
  const ollamaIntegrations = integrations.filter((integ) => integ.type === 'ollama');
  const bedrockIntegrations = integrations.filter((integ) => integ.type === 'bedrock');
  const customIntegrations = integrations.filter((integ) => integ.type === 'custom');

  const hasAnyProvider =
    openaiIntegrations.length > 0 ||
    anthropicIntegrations.length > 0 ||
    deepseekIntegrations.length > 0 ||
    perplexityIntegrations.length > 0 ||
    qwenIntegrations.length > 0 ||
    ollamaIntegrations.length > 0 ||
    bedrockIntegrations.length > 0 ||
    customIntegrations.length > 0;

  const commonProviderProps = {
    showModels,
    testing,
    deleting,
    saving,
    toggling,
    editingId,
    onToggleModels: toggleModels,
    onTest: testConnection,
    onDelete: handleDeleteClick,
    onToggleEnabled: toggleEnabled,
    onCancel: () => setEditingId(null),
  };

  // HIPAA mode: our AI is off, so the own provider (Bedrock) must be reachable whatever is stored.
  const isManaged = showModeSwitch && aiMode === 'managed' && !hipaaMode;

  // Orientation banner: two things answer a new email on their own, but only the receipt
  // confirmation is configured here (keyword rules and AI replies live under Settings → AI →
  // Automatic replies). Shown on managed AI too: the receipt confirmation list is there as well.
  const repliesBanner = (
    <div className="px-4 py-3 text-xs rounded-md border bg-muted/30 text-muted-foreground">
      <p className="leading-relaxed">
        <strong className="text-foreground">Two things can answer a new email on their own.</strong>{' '}
        The <strong>receipt confirmation</strong> (below, per mailbox) is a fixed &quot;we got
        your message&quot; text with a tracking link; it is off until you enable it.{' '}
        <strong>Keyword rules and AI replies</strong> are set under{' '}
        {/* A hash on this page, as before: this card is also shown in onboarding, outside a router link's reach. */}
        <a
          href={settingsPath('replies', 'auto-reply').replace('/settings', '')}
          className="font-medium underline text-foreground"
        >
          {settingsPathText('replies', 'auto-reply')}
        </a>
        . The two have separate switches, so a customer can receive both.
      </p>
    </div>
  );

  return (
    <div className="space-y-6">
      {showModeSwitch && (
        <AiProviderModeSwitch
          mode={aiMode}
          managedAvailable={managedAvailable}
          managedOff={hipaaMode}
          saving={modeSaving}
          onSelect={handleSelectMode}
          starter={starter}
          isFree={isFree}
          allowanceUsed={allowanceRefused}
        />
      )}

      {/* Why no AI runs (verify your email — with Resend — or add a key), on any plan. */}
      {showModeSwitch && <AiUnavailableNotice ai={aiStatus} isAdmin />}

      {isManaged && (
        <>
          {/* Managed mode has no `ai_providers` row, so `hasAnyProvider` is false and this
              panel — the only thing on the page that says whether the AI actually WORKS —
              never mounted. "Nothing to configure" is not the same statement as "this is
              healthy", and an admin opening this tab is asking the second question. The
              backend reports a platform entry for exactly this case. */}
          <AIProviderHealthCheck />
          <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 p-4">
            <Bot className="mt-0.5 h-4 w-4 shrink-0 text-ai" />
            <p className="text-sm text-muted-foreground">
              Managed AI is on — we handle model access for this workspace, so there&apos;s nothing
              to configure here. Switch to <strong>Bring your own keys</strong> above to use your
              own provider.
            </p>
          </div>
          {repliesBanner}
          <AckReplyPerSourceList onShowAlert={setAlertDialog} />
          {/* Managed AI has no provider row of its own, but image analysis still runs (on the
              platform's vision model): its switches must be reachable here too (#1489). */}
          <VisionSettings managed />
        </>
      )}

      {!isManaged && (
        <>
          {hasAnyProvider && <AIProviderHealthCheck />}

      {repliesBanner}

      {!hasAnyProvider && <AINoProviderBanner />}

      <AckReplyPerSourceList onShowAlert={setAlertDialog} />

      {hasAnyProvider && <VisionSettings />}

      {showCostRates && hasAnyProvider && (
        <ProviderCostRatesCard
          integrations={integrations.filter((integ) => isAIProviderType(integ.type))}
          onSaved={(id, rates) =>
            setIntegrations((prev) =>
              prev.map((integ) => (integ.id === id ? { ...integ, ...rates } : integ))
            )
          }
        />
      )}

      {!hipaaMode && (
        <>
      <OpenAIProviderCard
        {...commonProviderProps}
        integrations={openaiIntegrations}
        models={openaiModels}
        onEdit={(integration) => setEditingId(integration.id)}
        onSave={(config) =>
          saveIntegration('OpenAI', 'openai', config as Record<string, string | number | boolean>)
        }
      />

      <AnthropicProviderCard
        {...commonProviderProps}
        integrations={anthropicIntegrations}
        models={anthropicModels}
        onEdit={(integration) => setEditingId(integration.id)}
        onSave={(config) =>
          saveIntegration(
            'Anthropic',
            'anthropic',
            config as Record<string, string | number | boolean>
          )
        }
      />

      <DeepSeekProviderCard
        {...commonProviderProps}
        integrations={deepseekIntegrations}
        models={deepseekModels}
        onEdit={(integration) => setEditingId(integration.id)}
        onSave={(config) =>
          saveIntegration(
            'DeepSeek',
            'deepseek',
            config as Record<string, string | number | boolean>
          )
        }
      />

      <PerplexityProviderCard
        {...commonProviderProps}
        integrations={perplexityIntegrations}
        models={perplexityModels}
        onEdit={(integration) => setEditingId(integration.id)}
        onSave={(config) =>
          saveIntegration(
            'Perplexity',
            'perplexity',
            config as Record<string, string | number | boolean>
          )
        }
      />

      <QwenProviderCard
        {...commonProviderProps}
        integrations={qwenIntegrations}
        models={qwenModels}
        onEdit={(integration) => setEditingId(integration.id)}
        onSave={(config) =>
          saveIntegration('Qwen', 'qwen', config as Record<string, string | number | boolean>)
        }
      />

      <OllamaProviderCard
        {...commonProviderProps}
        integrations={ollamaIntegrations}
        models={ollamaModels}
        onEdit={(integration) => setEditingId(integration.id)}
        onSave={(config) =>
          saveIntegration('Ollama', 'ollama', config as Record<string, string | number | boolean>)
        }
      />
        </>
      )}

      <BedrockProviderCard
        integrations={bedrockIntegrations}
        showModels={showModels}
        deleting={deleting}
        saving={saving}
        toggling={toggling}
        editingId={editingId}
        onToggleModels={toggleModels}
        onDelete={handleDeleteClick}
        onToggleEnabled={toggleEnabled}
        onEdit={(integration) => setEditingId(integration.id)}
        onCancel={() => setEditingId(null)}
        onSave={(config) =>
          saveIntegration(
            'Bedrock',
            'bedrock',
            config as unknown as Record<string, string | number | boolean>
          )
        }
      />

      {hipaaMode ? (
        <HipaaOffConnections
          title="Other AI providers"
          integrations={integrations.filter(
            (integ) => isAIProviderType(integ.type) && integ.type !== 'bedrock'
          )}
          onRefresh={fetchIntegrations}
          onShowAlert={setAlertDialog}
        />
      ) : (
      <CustomProviderCard
        integrations={customIntegrations}
        showModels={showModels}
        testing={testing}
        deleting={deleting}
        saving={saving}
        toggling={toggling}
        editingId={editingId}
        onToggleModels={toggleModels}
        onTest={testConnection}
        onDelete={handleDeleteClick}
        onToggleEnabled={toggleEnabled}
        onEdit={(integration) => setEditingId(integration.id)}
        onCancel={() => setEditingId(null)}
        onSave={(config) =>
          saveIntegration(
            'Custom',
            'custom',
            config as unknown as Record<string, string | number | boolean>
          )
        }
      />
      )}

        </>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirm && (
        <div className="flex fixed inset-0 z-50 justify-center items-center bg-black bg-opacity-50">
          <div className="p-6 mx-4 w-full max-w-md rounded-lg shadow-xl bg-card">
            <h3 className="font-display mb-2 text-lg font-semibold">Delete AI Provider?</h3>
            <p className="mb-4 text-muted-foreground">
              Are you sure you want to delete <strong>{deleteConfirm.name}</strong>?
            </p>
            <p className="mb-6 text-sm text-destructive">This action cannot be undone.</p>
            <div className="flex gap-3 justify-end">
              <Button
                variant="outline"
                onClick={cancelDelete}
                disabled={deleting === deleteConfirm.id}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={confirmDelete}
                isLoading={deleting === deleteConfirm.id}
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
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
