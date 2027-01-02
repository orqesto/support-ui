import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import type { PlatformSettings, SecretStatus } from '@/services/platformSettings.service';
import { chooseOption, listOptions } from '@/test/chooseOption';

const UNSET: SecretStatus = { configured: false, source: 'none', last4: null };

const SAMPLE: PlatformSettings = {
  ai: {
    provider: { value: 'openai', source: 'default' },
    defaultModel: { value: 'gpt-5-mini', source: 'default' },
    strongModel: { value: 'gpt-5-custom', source: 'db' },
    visionModel: { value: 'gpt-4o-mini', source: 'env' },
    defaultCostPer1k: { value: null, source: 'default' },
    strongCostPer1k: { value: 0.01, source: 'db' },
    visionCostPer1k: { value: null, source: 'default' },
    baseUrl: { value: 'https://api.openai.com/v1', source: 'default' },
    organization: { value: null, source: 'default' },
    bedrockRegion: { value: null, source: 'default' },
    bedrockRoleArn: { value: null, source: 'default' },
    bedrockExternalId: { value: null, source: 'default' },
    bedrockUseInstanceProfile: { value: null, source: 'default' },
    bedrockInferenceProfileArn: { value: null, source: 'default' },
    keySlot: 'ai.openai_api_key',
    baseUrlEditable: false,
    apiKey: UNSET,
    bedrockAccessKeyId: UNSET,
    bedrockSecretAccessKey: UNSET,
  },
  storage: {
    driver: { value: 's3', source: 'db' },
    effectiveDriver: 's3',
    envS3Configured: false,
    endpoint: { value: 'https://s3.example.com', source: 'db' },
    region: { value: 'eu-central-1', source: 'env' },
    bucket: { value: 'odly', source: 'db' },
    prefix: { value: null, source: 'default' },
    forcePathStyle: { value: false, source: 'env' },
    roleArn: { value: null, source: 'default' },
    externalId: { value: null, source: 'default' },
    accessKeyId: { configured: true, source: 'env', last4: 'ABCD' },
    secretAccessKey: UNSET,
  },
  secrets: {
    'ai.openai_api_key': UNSET,
    'ai.anthropic_api_key': UNSET,
    'ai.deepseek_api_key': UNSET,
    'ai.perplexity_api_key': UNSET,
    'ai.qwen_api_key': UNSET,
    'ai.custom_api_key': UNSET,
    'ai.bedrock_access_key_id': UNSET,
    'ai.bedrock_secret_access_key': UNSET,
    'storage.s3_access_key_id': { configured: true, source: 'env', last4: 'ABCD' },
    'storage.s3_secret_access_key': UNSET,
    'slack.client_id': UNSET,
    'slack.client_secret': UNSET,
    'slack.platform_bot_token': UNSET,
  },
};

let settings: PlatformSettings = SAMPLE;
// mutateAsync too: the fact check and "No reply needed" save through it (a promise per save).
const noopMutation = {
  mutate: vi.fn(),
  mutateAsync: vi.fn(() => Promise.resolve()),
  isPending: false,
};
vi.mock('@/components/console/platformDefaults/OfflineTranslationCard', () => ({
  OfflineTranslationCard: () => null,
}));
vi.mock('@/components/console/platformDefaults/CommentConditionGateCard', () => ({
  CommentConditionGateCard: () => <p>Model check card</p>,
}));
vi.mock('@/hooks/useBackendVersion', () => ({
  useBackendVersion: () => ({ data: { bedrockInstanceProfile: false }, isLoading: false }),
}));
// The embedding-threads card reads the live value from queue-status; no backend here.
vi.mock('@/hooks/usePlatformAdmin', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePlatformQueueStatus: () => ({ data: undefined }),
}));
// The skill pattern catalogue loads its own list; an older backend (null) here.
vi.mock('@/services/skillPatternPresets.service', () => ({
  skillPatternPresetsService: { get: () => Promise.resolve(null), save: vi.fn() },
}));
vi.mock('@/hooks/usePlatformSettings', () => ({
  usePlatformSettings: () => ({
    isLoading: false,
    isError: false,
    data: settings,
    refetch: vi.fn(),
  }),
  usePlatformBedrockModels: () => ({ data: undefined, isLoading: false }),
  useRefetchPlatformSettings: () => () => Promise.resolve(),
  usePlatformFreeStarter: () => ({ data: null, isLoading: false, isError: false }),
  useUpdatePlatformFreeStarter: () => noopMutation,
  usePlatformAiModels: () => ({ data: undefined, isLoading: false }),
  useUpdatePlatformAi: () => noopMutation,
  useUpdatePlatformStorage: () => noopMutation,
  useSetPlatformSecret: () => noopMutation,
  useClearPlatformSecret: () => noopMutation,
  useTestPlatformStorage: () => noopMutation,
  useUpdatePlatformReasoning: () => noopMutation,
  useIsSavingPlatformReasoning: () => false,
  useUpdatePlatformKb: () => noopMutation,
  useUpdatePlatformCustomApi: () => noopMutation,
  useUpdateConfluenceRemovalHold: () => noopMutation,
  useUpdatePlatformIngestion: () => noopMutation,
  useUpdatePlatformAnalysisHourly: () => noopMutation,
  useUpdatePlatformSearchDeadline: () => noopMutation,
  useUpdatePlatformDrafts: () => noopMutation,
  useUpdatePlatformRouting: () => noopMutation,
}));

const { PlatformDefaults } = await import('../PlatformDefaults');

afterEach(cleanup);
beforeEach(() => {
  settings = SAMPLE;
  noopMutation.mutate.mockClear();
});

describe('PlatformDefaults', () => {
  it('shows the four model checks, but not in HIPAA mode (the platform model is off)', () => {
    render(<PlatformDefaults />);
    expect(screen.getAllByText('Model check card')).toHaveLength(4);
    cleanup();
    useHipaaModeStore.setState({ hipaaMode: true });
    try {
      render(<PlatformDefaults />);
      expect(screen.queryByText('Model check card')).toBeNull();
      expect(screen.getByText('AI drafts')).toBeInTheDocument();
    } finally {
      cleanup();
      useHipaaModeStore.setState({ hipaaMode: false });
    }
  });

  it('shows the knowledge-base capture setting (absent from this backend: says so)', () => {
    render(<PlatformDefaults />);
    expect(screen.getByText('Rewrite captured questions with AI')).toBeInTheDocument();
    // Cards that say so on this backend: knowledge base, AI drafts, custom API health, mail import, embedding threads, hourly AI calls, Free KB allowance, thread presence, routing proposals, AI team choice, matching rules by meaning, skill pattern caps, search time limit, AI drafts reading attached files, Confluence removals.
    expect(screen.getAllByText(/arrive?s? with the next backend release/)).toHaveLength(15);
    // The AI drafts card, absent from this backend: no inputs (FE ahead of BE must not white-screen).
    expect(screen.getByText('AI drafts')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Similarity to draft from one KB entry/)).toBeNull();
  });

  it('shows the mail import card (absent from this backend: no inputs)', () => {
    render(<PlatformDefaults />);
    expect(screen.getByText('Mail import')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Attachments per minute/)).toBeNull();
  });

  it('shows the custom API health card (absent from this backend: no inputs)', () => {
    render(<PlatformDefaults />);
    expect(screen.getByText('Custom API health')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Nothing found in a row/)).toBeNull();
  });

  it('shows the routing proposals card, with its seven inputs when the backend has them', () => {
    const field = (value: number) => ({ value, source: 'default' as const });
    settings = {
      ...SAMPLE,
      routing: {
        proposalMinConversations: field(3),
        rerouteUndoMinutes: field(10),
        dormantArchiveDays: field(90),
        autoacceptMinConversations: field(5),
        autoacceptMinDays: field(5),
        autoacceptMinReplayRatio: field(0.9),
        replayMinMatches: field(5),
      },
    };
    render(<PlatformDefaults />);
    expect(screen.getByText('Routing proposals')).toBeInTheDocument();
    for (const label of [
      'Threads before a rule is proposed',
      'Same-agent re-route window (minutes)',
      'Archive an idle proposed rule after (days)',
      'Auto-accept: threads needed',
      'Auto-accept: days of support needed',
      'Auto-accept: share of past mail that must match',
      'Minimum past-mail matches for an estimate',
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Save routing settings' })).toBeInTheDocument();
  });

  it('renders both cards with secret status, and says where each value came from', () => {
    render(<PlatformDefaults />);
    expect(screen.getByText('Managed AI Defaults')).toBeInTheDocument();
    expect(screen.getByText('Default Storage')).toBeInTheDocument();
    // Unset secrets (AI key + S3 secret) show a "Not set" badge in every state.
    expect(screen.getAllByText('Not set').length).toBeGreaterThanOrEqual(2);
    // An env-set access key shows its masked last4, never the value.
    expect(screen.getByText(/····ABCD/)).toBeInTheDocument();
    // Provenance survives the read-only view — "gpt-5-custom, set here" and
    // "gpt-4o-mini, from environment" are different facts, and only one of them is
    // undone by clearing this form.
    const ai = within(cardFor('Managed AI Defaults'));
    expect(ai.getAllByText(/set here/i).length).toBeGreaterThan(0);
    expect(ai.getAllByText(/from environment/i).length).toBeGreaterThan(0);
  });

  it('keeps the source badges on the fields once the editor is open', () => {
    render(<PlatformDefaults />);
    openAiEditor();
    expect(screen.getAllByText('Console').length).toBeGreaterThan(0); // db-sourced fields
    expect(screen.getAllByText('Environment').length).toBeGreaterThan(0); // env-sourced fields
  });

  /**
   * Both cards open read-only; each form exists only in that card's editing state. With more
   * than one ConfigCard on the screen "the Edit button" is ambiguous, so each is addressed
   * through its own card rather than by document order.
   */
  const cardFor = (title: string): HTMLElement => {
    const card = document.querySelector<HTMLElement>(`[data-config-card="${title}"]`);
    if (!card) throw new Error(`no ConfigCard titled ${title}`);
    return card;
  };
  const openEditor = (title: string) =>
    fireEvent.click(within(cardFor(title)).getByRole('button', { name: /^(edit|configure)/i }));
  const openStorageEditor = () => openEditor('Default Storage');
  const openAiEditor = () => openEditor('Managed AI Defaults');

  it('offers local disk LAST and labels it a fallback', async () => {
    // Ordering is the point: a managed platform should land on S3, not on the
    // node-local disk that dies with the container.
    render(<PlatformDefaults />);
    openStorageEditor();
    const options = (await listOptions(screen.getByLabelText('Storage backend'))).filter((label) =>
      /S3|Local disk/.test(label)
    );
    expect(options[0]).toMatch(/S3/);
    expect(options[options.length - 1]).toMatch(/Local disk/);
    expect(options[options.length - 1]).toMatch(/fallback/i);
  });

  it('offers the environment S3 target only when the environment provides one', async () => {
    render(<PlatformDefaults />);
    openStorageEditor();
    const without = await listOptions(screen.getByLabelText('Storage backend'));
    expect(without.some((label) => /use the environment/i.test(label))).toBe(false);
    cleanup();

    settings = {
      ...SAMPLE,
      storage: { ...SAMPLE.storage, envS3Configured: true },
    };
    render(<PlatformDefaults />);
    openStorageEditor();
    const withEnv = await listOptions(screen.getByLabelText('Storage backend'));
    expect(withEnv.some((label) => /use the environment/i.test(label))).toBe(true);
  });

  it('warns when env S3 is present but files still go to local disk', () => {
    settings = {
      ...SAMPLE,
      storage: {
        ...SAMPLE.storage,
        driver: { value: 's3', source: 'env' },
        effectiveDriver: 'local',
        envS3Configured: true,
      },
    };
    render(<PlatformDefaults />);
    expect(screen.getByText(/still being written to local disk/i)).toBeInTheDocument();
  });

  it('gates S3 Save behind a successful connection test', () => {
    render(<PlatformDefaults />);
    openStorageEditor();
    expect(screen.getByText(/Run a successful connection test/i)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: /save storage default/i });
    expect(save).toBeInactive();
    fireEvent.click(save);
    expect(noopMutation.mutate).not.toHaveBeenCalled();
  });

  it('lists every supported AI provider', async () => {
    render(<PlatformDefaults />);
    openAiEditor();
    const providerLabels = await listOptions(screen.getByRole('combobox', { name: 'Provider' }));
    [
      'OpenAI',
      'Anthropic',
      'DeepSeek',
      'Perplexity',
      'Qwen',
      'Ollama',
      'Bedrock',
      'Custom',
    ].forEach((name) => {
      expect(providerLabels.some((label) => label.includes(name))).toBe(true);
    });
  });

  it('does not offer a base URL field for a hosted provider', () => {
    // Repointing a hosted provider is exactly the SSRF hole managed traffic is
    // kept out of, so the endpoint is shown as fixed rather than editable.
    render(<PlatformDefaults />);
    openAiEditor();
    expect(screen.getByText(/endpoint is fixed for hosted providers/i)).toBeInTheDocument();
  });
  it('opens read-only, so a typed draft can never be mistaken for stored config', () => {
    render(<PlatformDefaults />);
    const ai = within(cardFor('Managed AI Defaults'));
    // Nothing to type into until you say you are editing.
    expect(ai.queryByRole('combobox')).not.toBeInTheDocument();
    openAiEditor();
    expect(ai.getByRole('combobox', { name: 'Provider' })).toBeInTheDocument();
  });

  it('discards the draft on Cancel and returns to what the server holds', async () => {
    render(<PlatformDefaults />);
    openAiEditor();
    const ai = within(cardFor('Managed AI Defaults'));
    // The text the provider picker shows for its current value.
    const shownProvider = () =>
      (
        within(cardFor('Managed AI Defaults'))
          .getByRole('combobox', { name: 'Provider' })
          .closest('[class*="control"]') as HTMLElement
      ).textContent;
    await chooseOption(ai.getByRole('combobox', { name: 'Provider' }), 'Anthropic (Claude)');
    expect(shownProvider()).toBe('Anthropic (Claude)');

    fireEvent.click(ai.getByRole('button', { name: /^cancel$/i }));
    openAiEditor();
    // Re-opened on the stored provider, not on the abandoned draft.
    expect(shownProvider()).toBe('OpenAI');
  });
});

describe('PlatformDefaults on a backend without reasoning settings', () => {
  it('renders the page with the reasoning card saying it is not available', () => {
    // SAMPLE carries no `reasoning` block — what an older backend answers.
    render(<PlatformDefaults />);
    expect(screen.getByText('Managed AI Defaults')).toBeInTheDocument();
    expect(screen.getByText(/not available on this server/i)).toBeInTheDocument();
  });
});

describe('HIPAA mode', () => {
  afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));
  it.each([true, false])('mode %s: the note about our AI', (on) => {
    useHipaaModeStore.setState({ hipaaMode: on, settled: true });
    render(<PlatformDefaults />);
    expect(screen.queryByText('Odly AI: Off in HIPAA mode') !== null).toBe(on);
    expect(screen.getByText('Managed AI Defaults')).toBeInTheDocument();
  });
});
