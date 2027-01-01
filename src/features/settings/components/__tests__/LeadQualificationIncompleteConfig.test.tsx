/**
 * Every field of the saved lead settings is optional on the server, so a workspace can hold a
 * config without some of them. The page read the lists directly and crashed on such a config.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeadQualificationSettings } from '../LeadQualificationSettings';

const updateLeadConfig = vi.fn((_data: unknown) => Promise.resolve({}));
let stored: Record<string, unknown> = {};

vi.mock('@/services/organization.service', () => ({
  organizationService: {
    getLeadConfig: () => Promise.resolve(stored),
    updateLeadConfig: (data: unknown) => updateLeadConfig(data),
  },
}));

vi.mock('@/hooks/useDepartments', () => ({
  useDepartments: () => ({
    data: [
      { id: 57, slug: 'sales', name: 'Sales', active: true },
      { id: 58, slug: 'support', name: 'Support', active: true },
    ],
  }),
}));

const saveAndRead = async () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LeadQualificationSettings />
    </QueryClientProvider>
  );
  await screen.findByText('Sales');
  fireEvent.click(screen.getByRole('button', { name: /save/i }));
  await waitFor(() => expect(updateLeadConfig).toHaveBeenCalledTimes(1));
  return updateLeadConfig.mock.calls[0][0];
};

afterEach(() => {
  cleanup();
  updateLeadConfig.mockClear();
});

const DEFAULTS = {
  departments: [],
  requiredContactFields: ['name', 'email'],
  autoMarkNewSenders: false,
  qualificationFields: [],
  categories: [],
};

describe('lead settings saved without some fields', () => {
  it.each(Object.keys(DEFAULTS))(
    'opens when `%s` is missing, and uses its default',
    async (key) => {
      stored = { ...DEFAULTS, departments: [57] };
      delete stored[key];
      expect(await saveAndRead()).toMatchObject({ [key]: DEFAULTS[key as keyof typeof DEFAULTS] });
    }
  );

  it('opens when every field is null', async () => {
    stored = Object.fromEntries(
      [...Object.keys(DEFAULTS), 'digestRecipients'].map((key) => [key, null])
    );
    expect(await saveAndRead()).toEqual({ ...DEFAULTS, digestRecipients: [] });
  });

  it('keeps what is saved, also an empty list', async () => {
    stored = { departments: [58], requiredContactFields: [], slowLeadThresholdMinutes: 30 };
    expect(await saveAndRead()).toMatchObject(stored);
  });
});
