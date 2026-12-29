/** HIPAA mode in Settings > Integrations: blocked cards, with an "off" control. Invented data. */
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

const api = vi.hoisted(() => ({
  rows: [] as unknown[],
  update: vi.fn((..._args: unknown[]) => Promise.resolve({ success: true })),
  remove: vi.fn((..._args: unknown[]) => Promise.resolve({ success: true })),
  getModels: vi.fn((_name: string) => Promise.resolve({ success: false })),
  widgets: [] as unknown[],
  widgetUpdate: vi.fn((..._args: unknown[]) => Promise.resolve({ success: true })),
  customUpdate: vi.fn((..._args: unknown[]) => Promise.resolve({})),
}));
vi.mock('@/services/integrations.service', async (original) => ({
  ...(await original<object>()),
  integrationsService: {
    getAll: () => Promise.resolve({ success: true, data: api.rows }),
    update: api.update,
    delete: api.remove,
  },
}));
vi.mock('@/services/organization.service', () => ({
  organizationService: {
    getAiModeState: () => Promise.resolve({ resolved: 'managed', stored: 'managed' }),
  },
}));
vi.mock('@/services/onboarding.service', () => ({
  onboardingService: { getStatus: () => Promise.resolve({ managedAiAvailable: true }) },
}));
vi.mock('@/services/ai.service', () => ({ aiService: { getModels: api.getModels } }));
vi.mock('@/lib/socketManager', () => ({
  subscribeToEvent: vi.fn(),
  unsubscribeFromEvent: vi.fn(),
}));
const blank = vi.hoisted(() => () => null);
vi.mock('@/features/settings/components/AckReplyPerSourceList', () => ({
  AckReplyPerSourceList: blank,
}));
vi.mock('@/features/settings/components/VisionSettings', () => ({ VisionSettings: blank }));
vi.mock('@/features/settings/components/AIProviderHealthCheck', () => ({
  AIProviderHealthCheck: blank,
}));
vi.mock('@/features/settings/components/integrations/EmailIntegrationCard', () => ({
  EmailIntegrationCard: () => <p>Email card</p>,
}));
vi.mock('@/features/settings/hooks/useGmailOAuthAvailability', () => ({
  useGmailOAuthAvailability: () => true,
}));
vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: false, resolved: true }),
}));
for (const name of ['Gmail', 'Telegram', 'Slack', 'WhatsApp', 'Confluence', 'Jira'])
  vi.doMock(`@/features/settings/components/integrations/${name}IntegrationCard`, () => ({
    [`${name}IntegrationCard`]: () => <p>{name} card</p>,
  }));
vi.mock('@/features/settings/services/chatWidget.service', () => ({
  chatWidgetService: {
    getAll: () => Promise.resolve({ success: true, data: api.widgets }),
    update: api.widgetUpdate,
  },
}));
vi.mock('@/features/custom-api/shell', async (original) => ({
  ...(await original<object>()),
  customApiService: {
    list: () =>
      Promise.resolve([
        {
          id: 3,
          name: 'Shop',
          baseUrl: 'https://shop.example',
          enabled: true,
          hasCredential: true,
          scopeMode: 'all',
          departmentIds: [],
          endpoints: [],
        },
      ]),
    update: api.customUpdate,
  },
}));

const { MessageSourcesSettings } = await import('../MessageSourcesSettings');
const { TicketAutomationSettings } = await import('../TicketAutomationSettings');
const { AIProvidersSettings } = await import('../AIProvidersSettings');
const { ChatWidgetSettings } = await import('../ChatWidgetSettings');
const { CustomApiSection } = await import('../customApi/CustomApiSection');

const row = (id: number, type: string, config: object = {}) => ({
  id,
  type,
  name: `My ${type}`,
  enabled: true,
  organizationId: 1,
  createdAt: '',
  updatedAt: '',
  config,
});
const show = (element: ReactElement) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>
  ).container;
const hipaa = (on: boolean) => useHipaaModeStore.setState({ hipaaMode: on, settled: true });

beforeEach(() => {
  vi.clearAllMocks();
  api.rows = [];
  api.widgets = [];
});
afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

const CHANNELS = ['Gmail', 'Telegram', 'Slack', 'WhatsApp', 'Confluence'];

describe('message sources', () => {
  it('on: mail stays, the other cards are off, and a saved one can be switched off and deleted', async () => {
    hipaa(true);
    api.rows = [row(5, 'telegram', { botToken: 'SECRET-TOKEN', baseUrl: 'https://bot.example' })];
    const root = show(<MessageSourcesSettings />);
    expect(await screen.findByText('Email card')).toBeInTheDocument();
    for (const name of CHANNELS) expect(screen.queryByText(`${name} card`)).toBeNull();
    expect(screen.getAllByText('Off in HIPAA mode')).toHaveLength(CHANNELS.length);
    expect(root.textContent).toContain('https://bot.example');
    expect(root.textContent).not.toContain('SECRET-TOKEN');
    fireEvent.click(screen.getByRole('button', { name: 'Switch off My telegram' }));
    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith(5, { type: 'telegram', enabled: false })
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Delete My telegram' })).not.toBeInactive()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete My telegram' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' })
    );
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith(5, 'telegram'));
  });
  it('off: every card as before', async () => {
    hipaa(false);
    show(<MessageSourcesSettings />);
    await screen.findByText('Email card');
    for (const name of CHANNELS) expect(screen.getByText(`${name} card`)).toBeInTheDocument();
    expect(screen.queryByText('Off in HIPAA mode')).toBeNull();
  });
});

describe('Jira', () => {
  it.each([true, false])('mode %s', async (on) => {
    hipaa(on);
    show(<TicketAutomationSettings />);
    expect(await screen.findByText(on ? 'Off in HIPAA mode' : 'Jira card')).toBeInTheDocument();
    expect(screen.queryByText(on ? 'Jira card' : 'Off in HIPAA mode')).toBeNull();
  });
});

describe('AI providers', () => {
  it('on: our AI is off, only Bedrock can be set up, and no model list is asked for', async () => {
    hipaa(true);
    api.rows = [row(8, 'openai', { apiKey: 'SECRET-KEY', defaultChatModel: 'model-x' })];
    const root = show(<AIProvidersSettings showModeSwitch />);
    expect(await screen.findByText('Use our AI: Off in HIPAA mode')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add OpenAI/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Add .*Bedrock/ })).toBeInTheDocument();
    expect(root.textContent).toContain('model-x');
    expect(root.textContent).not.toContain('SECRET-KEY');
    expect(screen.getByRole('button', { name: 'Delete My openai' })).toBeInTheDocument();
    expect(api.getModels).not.toHaveBeenCalled();
  });
  it('off: managed AI and the model lists as before', async () => {
    hipaa(false);
    show(<AIProvidersSettings showModeSwitch />);
    expect(await screen.findByText(/Managed AI is on/)).toBeInTheDocument();
    expect(api.getModels).toHaveBeenCalledWith('openai');
    expect(screen.queryByText(/Off in HIPAA mode/)).toBeNull();
  });
});

describe('chat widgets', () => {
  const widget = {
    id: 4,
    name: 'Site',
    enabled: true,
    widgetKey: 'wk',
    position: 'bottom-right',
    primaryColor: '#000000',
    allowedDomains: [],
    aiAnswersEnabled: true,
  };
  it('on: chats, switch off and delete only', async () => {
    hipaa(true);
    api.widgets = [widget];
    show(<ChatWidgetSettings />);
    await screen.findByText('Site');
    for (const name of [/Create Widget/, /Embed Code/, 'Edit widget', 'Copy widget key'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByRole('button', { name: /Chats/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete widget' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enable or pause this widget' }));
    await waitFor(() => expect(api.widgetUpdate).toHaveBeenCalledWith(4, { enabled: false }));
  });
  it('on: a widget that is off cannot be switched on', async () => {
    hipaa(true);
    api.widgets = [{ ...widget, enabled: false }];
    show(<ChatWidgetSettings />);
    await screen.findByText('Site');
    expect(screen.queryByRole('button', { name: 'Enable or pause this widget' })).toBeNull();
  });
  it('off: everything is offered', async () => {
    hipaa(false);
    api.widgets = [widget];
    show(<ChatWidgetSettings />);
    await screen.findByText('Site');
    for (const name of [/Create Widget/, /Embed Code/, 'Edit widget', 'Copy widget key'])
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.queryByText('Off in HIPAA mode')).toBeNull();
  });
});

describe('custom APIs', () => {
  it('on: nothing can be added; a connection can be switched off or removed', async () => {
    hipaa(true);
    show(<CustomApiSection canManageVendors />);
    await screen.findByText('Shop');
    for (const name of ['Connect a system', 'Manage', 'Add a lookup', 'Start from a template'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(api.customUpdate).toHaveBeenCalledWith(3, { enabled: false }));
  });
  it('off: as before', async () => {
    hipaa(false);
    show(<CustomApiSection canManageVendors />);
    await screen.findByText('Shop');
    for (const name of ['Connect a system', 'Manage', 'Add a lookup'])
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Switch off' })).toBeNull();
  });
});
