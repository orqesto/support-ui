/**
 * Platform Defaults → Mail import (2026-10-18): the import run budget and the two queue rates,
 * saved as a PARTIAL PUT /settings/ingestion. A backend without the block: no inputs, only why.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const puts: { url: string; body: unknown }[] = [];
let putError: Error | null = null;
const toastFailure = vi.fn<(scope: string, error: unknown) => void>();
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    put: (url: string, body: unknown) => {
      puts.push({ url, body });
      if (putError) return Promise.reject(putError);
      return Promise.resolve({ data: { success: true } });
    },
    get: () => new Promise(() => undefined),
  },
}));
vi.mock('@/lib/toast', () => ({
  toast: {
    failure: (scope: string, error: unknown) => toastFailure(scope, error),
    success: () => undefined,
  },
}));

const { IngestionCard, INGESTION_NOT_DEPLOYED } = await import('../IngestionCard');
const { normalizeIngestion } = await import('@/services/platformSettings.service');

const wrap = (node: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {node}
    </QueryClientProvider>
  );

const SETTING = {
  importRunBudgetMinutes: { value: 7, source: 'default' as const, min: 1, max: 30 },
  attachmentsPerMinute: { value: 30, source: 'db' as const, min: 5, max: 600 },
  kbMessagesPerMinute: { value: 40, source: 'default' as const, min: 5, max: 300 },
};
const GATE = {
  livePollCeilingUnits: { value: 6000, source: 'default' as const, min: 1500, max: 50000 },
  importPauseAtUnits: { value: 1500, source: 'default' as const, min: 300, max: 50000 },
  importResumeAtUnits: { value: 450, source: 'db' as const, min: 50, max: 49000 },
};
const ALL = { ...SETTING, ...GATE };
const pauseAt = () => screen.getByLabelText(/Pause imports at/);
const resumeAt = () => screen.getByLabelText(/Resume imports at/);
const ceiling = () => screen.getByLabelText(/New-mail checks pause at/);
const budget = () => screen.getByLabelText(/Import run budget/);
const attachments = () => screen.getByLabelText(/Attachments per minute/);
const kb = () => screen.getByLabelText(/Knowledge-base messages per minute/);
const save = () => screen.getByRole('button', { name: 'Save' });

beforeEach(() => {
  puts.length = 0;
  putError = null;
  toastFailure.mockReset();
});
afterEach(cleanup);

describe('IngestionCard', () => {
  it('shows the saved values and where each comes from', () => {
    wrap(<IngestionCard ingestion={SETTING} />);
    expect(budget()).toHaveValue(7);
    expect(attachments()).toHaveValue(30);
    expect(kb()).toHaveValue(40);
    expect(screen.getAllByText('Default')).toHaveLength(2);
    expect(screen.getAllByText('Console')).toHaveLength(1);
    expect(save()).toBeInactive();
  });

  it('saves only the field that changed, with PUT /settings/ingestion', async () => {
    wrap(<IngestionCard ingestion={SETTING} />);
    fireEvent.change(attachments(), { target: { value: '200' } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      url: '/api/admin/platform/settings/ingestion',
      body: { attachmentsPerMinute: 200 },
    });
  });

  it('two changed fields are sent together, the untouched one is not', async () => {
    wrap(<IngestionCard ingestion={SETTING} />);
    fireEvent.change(budget(), { target: { value: '10' } });
    fireEvent.change(kb(), { target: { value: '60' } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ importRunBudgetMinutes: 10, kbMessagesPerMinute: 60 });
  });

  it('a value outside the bounds, a fraction or blank: the bounds are said and nothing is sent', () => {
    wrap(<IngestionCard ingestion={SETTING} />);
    for (const bad of ['4', '601', '1.5', '']) {
      fireEvent.change(attachments(), { target: { value: bad } });
      expect(screen.getByText('Enter a whole number from 5 to 600.')).toBeInTheDocument();
      expect(save()).toBeInactive();
    }
    fireEvent.change(attachments(), { target: { value: '5' } });
    expect(screen.queryByText(/Enter a whole number/)).toBeNull();
    expect(save()).not.toBeInactive();
    expect(puts).toHaveLength(0);
  });

  it('a backend that has the budget but not the rates: only the budget is offered', () => {
    wrap(<IngestionCard ingestion={{ importRunBudgetMinutes: SETTING.importRunBudgetMinutes }} />);
    expect(budget()).toBeInTheDocument();
    expect(screen.queryByLabelText(/Attachments per minute/)).toBeNull();
    expect(screen.queryByLabelText(/Knowledge-base messages per minute/)).toBeNull();
  });

  it('no ingestion block (older backend): no inputs, says it arrives with the next release', () => {
    wrap(<IngestionCard ingestion={undefined} />);
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByText(INGESTION_NOT_DEPLOYED)).toBeInTheDocument();
  });
});

describe('IngestionCard — when imports pause', () => {
  it('shows all six fields under a sub-heading, with their values', () => {
    wrap(<IngestionCard ingestion={ALL} />);
    expect(screen.getByText('When imports pause')).toBeInTheDocument();
    expect(pauseAt()).toHaveValue(1500);
    expect(resumeAt()).toHaveValue(450);
    expect(ceiling()).toHaveValue(6000);
    expect(screen.getAllByRole('spinbutton')).toHaveLength(6);
  });

  it.each([
    ['pause', pauseAt, '2000', { importPauseAtUnits: 2000 }],
    ['resume', resumeAt, '400', { importResumeAtUnits: 400 }],
    ['ceiling', ceiling, '9000', { livePollCeilingUnits: 9000 }],
  ])('changing only %s sends only that field', async (_name, input, value, body) => {
    wrap(<IngestionCard ingestion={ALL} />);
    fireEvent.change(input(), { target: { value } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({ url: '/api/admin/platform/settings/ingestion', body });
  });

  it('resume at or above pause is said and blocked', () => {
    wrap(<IngestionCard ingestion={ALL} />);
    fireEvent.change(resumeAt(), { target: { value: '1500' } });
    expect(screen.getByText('Must be lower than the pause value.')).toBeInTheDocument();
    expect(save()).toBeInactive();
    fireEvent.change(pauseAt(), { target: { value: '1600' } });
    expect(screen.queryByText('Must be lower than the pause value.')).toBeNull();
    expect(save()).not.toBeInactive();
    expect(puts).toHaveLength(0);
  });

  it('ceiling below pause is said and blocked', () => {
    wrap(<IngestionCard ingestion={ALL} />);
    fireEvent.change(pauseAt(), { target: { value: '7000' } });
    expect(screen.getByText('Must not be lower than the pause value.')).toBeInTheDocument();
    expect(save()).toBeInactive();
    fireEvent.change(ceiling(), { target: { value: '7000' } });
    expect(screen.queryByText(/Must not be lower/)).toBeNull();
    expect(save()).not.toBeInactive();
  });

  it("the server's 400 sentence is shown, and clears on the next edit", async () => {
    putError = Object.assign(new Error('Request failed'), {
      status: 400,
      data: { success: false, error: 'Resume must stay below the saved pause value.' },
    });
    wrap(<IngestionCard ingestion={ALL} />);
    fireEvent.change(ceiling(), { target: { value: '9000' } });
    fireEvent.click(save());
    expect(
      await screen.findByText('Resume must stay below the saved pause value.')
    ).toBeInTheDocument();
    fireEvent.change(ceiling(), { target: { value: '9500' } });
    expect(screen.queryByText('Resume must stay below the saved pause value.')).toBeNull();
  });

  it('a backend without the new fields: only the old three, no heading, no crash', () => {
    wrap(<IngestionCard ingestion={SETTING} />);
    expect(screen.getAllByRole('spinbutton')).toHaveLength(3);
    expect(screen.queryByText('When imports pause')).toBeNull();
    expect(screen.queryByLabelText(/Pause imports at/)).toBeNull();
  });

  it('a backend with only the ceiling (live on staging first): it is offered alone', () => {
    wrap(
      <IngestionCard ingestion={{ ...SETTING, livePollCeilingUnits: GATE.livePollCeilingUnits }} />
    );
    expect(ceiling()).toHaveValue(6000);
    expect(screen.queryByLabelText(/Resume imports at/)).toBeNull();
    fireEvent.change(ceiling(), { target: { value: '8000' } });
    expect(save()).not.toBeInactive();
  });
});

describe('normalizeIngestion', () => {
  it('keeps the fields that are whole numbers with whole bounds', () => {
    expect(normalizeIngestion(SETTING)).toEqual(SETTING);
  });

  it('drops a malformed field, keeps the rest; nothing usable is absent', () => {
    expect(
      normalizeIngestion({ ...SETTING, attachmentsPerMinute: { value: '30', source: 'db' } })
    ).toEqual({
      importRunBudgetMinutes: SETTING.importRunBudgetMinutes,
      kbMessagesPerMinute: SETTING.kbMessagesPerMinute,
    });
    expect(
      normalizeIngestion({ attachmentsPerMinute: { value: 5, source: 'db' } })
    ).toBeUndefined();
    expect(normalizeIngestion({})).toBeUndefined();
    expect(normalizeIngestion(undefined)).toBeUndefined();
    expect(normalizeIngestion([])).toBeUndefined();
  });

  it('keeps the three pause fields when present', () => {
    expect(normalizeIngestion(ALL)).toEqual(ALL);
  });

  it('an unknown source reads as the default', () => {
    expect(
      normalizeIngestion({ kbMessagesPerMinute: { value: 40, source: 'x', min: 5, max: 300 } })
        ?.kbMessagesPerMinute?.source
    ).toBe('default');
  });
});

const GMAIL = {
  attachmentRefetchPerRun: { value: 20, source: 'default' as const, min: 0, max: 200 },
  pacedUnitsPerMinute: { value: 12000, source: 'default' as const, min: 1000, max: 14000 },
  burstUnits: { value: 2000, source: 'db' as const, min: 100, max: 5000 },
  cooldownSeconds: { value: 30, source: 'default' as const, min: 5, max: 300 },
  bulkFetchMax: { value: 15, source: 'default' as const, min: 1, max: 30 },
  pollFetchMax: { value: 8, source: 'default' as const, min: 1, max: 30 },
  pollMailboxesAtOnce: { value: 2, source: 'default' as const, min: 1, max: 10 },
};
const BACKGROUND = {
  backgroundWorkspacesAtOnce: { value: 1, source: 'default' as const, min: 1, max: 4 },
  bellFullPassMinutes: { value: 30, source: 'default' as const, min: 5, max: 120 },
};
const GMAIL_LABELS = [
  'Attachment refetch per check (Gmail and IMAP)',
  'Gmail units per minute',
  'Gmail burst units',
  'Gmail cooldown after a refusal (seconds)',
  'Parallel fetches — import',
  'Parallel fetches — new mail',
  'Mailboxes checked at the same time (Gmail and IMAP)',
];

describe('IngestionCard — Gmail', () => {
  it('shows the seven Gmail fields under a Gmail heading', () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...GMAIL }} />);
    expect(screen.getByRole('heading', { name: 'Gmail' })).toBeTruthy();
    for (const label of GMAIL_LABELS) expect(screen.getByLabelText(label)).toBeTruthy();
  });

  it.each(Object.keys(GMAIL) as (keyof typeof GMAIL)[])('%s alone is offered alone', (key) => {
    wrap(<IngestionCard ingestion={{ ...SETTING, [key]: GMAIL[key] }} />);
    expect(screen.getAllByRole('spinbutton').length).toBe(Object.keys(SETTING).length + 1);
  });

  it('an older backend without them shows no Gmail heading', () => {
    wrap(<IngestionCard ingestion={SETTING} />);
    expect(screen.queryByRole('heading', { name: 'Gmail' })).toBeNull();
  });

  it('saving sends only the changed Gmail field', async () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...GMAIL }} />);
    fireEvent.change(screen.getByLabelText('Gmail units per minute'), {
      target: { value: '1000' },
    });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ pacedUnitsPerMinute: 1000 });
  });

  it('saving the mailboxes-at-once value sends that field alone', async () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...GMAIL }} />);
    fireEvent.change(screen.getByLabelText('Mailboxes checked at the same time (Gmail and IMAP)'), {
      target: { value: '3' },
    });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ pollMailboxesAtOnce: 3 });
  });

  it('0 is allowed for the refetch (off)', async () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...GMAIL }} />);
    fireEvent.change(screen.getByLabelText('Attachment refetch per check (Gmail and IMAP)'), {
      target: { value: '0' },
    });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ attachmentRefetchPerRun: 0 });
  });

  it('units plus burst at or above 15,000 is said and blocked', () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...GMAIL }} />);
    fireEvent.change(screen.getByLabelText('Gmail burst units'), { target: { value: '3000' } });
    expect(screen.getAllByText(/must stay below 15,000/)).toHaveLength(2);
    expect(save()).toBeInactive();
  });

  it("the server's 400 sentence is shown", async () => {
    putError = Object.assign(new Error('Request failed'), {
      status: 400,
      data: { success: false, error: 'Units per minute plus burst must stay below 15000.' },
    });
    wrap(<IngestionCard ingestion={{ ...SETTING, ...GMAIL }} />);
    fireEvent.change(screen.getByLabelText('Parallel fetches — new mail'), {
      target: { value: '9' },
    });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(
      await screen.findByText('Units per minute plus burst must stay below 15000.')
    ).toBeInTheDocument();
  });
});

describe('normalizeIngestion — Gmail', () => {
  it('keeps the seven fields, and drops one that is not a whole number', () => {
    expect(normalizeIngestion(GMAIL)).toEqual(GMAIL);
    expect(
      normalizeIngestion({
        ...GMAIL,
        burstUnits: { value: 1.5, source: 'db', min: 100, max: 5000 },
      })?.burstUnits
    ).toBeUndefined();
  });
});

const AUTOREPLY = {
  autoReplyMaxMessageAgeHours: { value: 24, source: 'default' as const, min: 1, max: 720 },
};
const ageLimit = () => screen.getByLabelText('Auto-reply only to mail newer than (hours)');

describe('IngestionCard — automatic replies age limit', () => {
  it('shows the server value with its heading and help text', () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...AUTOREPLY }} />);
    expect(screen.getByRole('heading', { name: 'Automatic replies' })).toBeTruthy();
    expect(ageLimit()).toHaveValue(24);
    expect(screen.getByText(/No automatic reply \(acknowledgement, AI auto-reply/)).toBeTruthy();
    expect(save()).toBeInactive();
  });

  it('a saved console value is shown, not the default', () => {
    wrap(
      <IngestionCard
        ingestion={{ autoReplyMaxMessageAgeHours: { value: 72, source: 'db', min: 1, max: 720 } }}
      />
    );
    expect(ageLimit()).toHaveValue(72);
    expect(screen.getByText('Console')).toBeTruthy();
  });

  it('outside 1-720, a fraction or blank: the bounds are said and nothing is sent', () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...AUTOREPLY }} />);
    for (const bad of ['0', '721', '2.5', '']) {
      fireEvent.change(ageLimit(), { target: { value: bad } });
      expect(screen.getByText('Enter a whole number from 1 to 720.')).toBeInTheDocument();
      expect(save()).toBeInactive();
    }
    for (const edge of ['1', '720']) {
      fireEvent.change(ageLimit(), { target: { value: edge } });
      expect(screen.queryByText(/Enter a whole number/)).toBeNull();
      expect(save()).not.toBeInactive();
    }
    expect(puts).toHaveLength(0);
  });

  it('saving sends only the age limit, with PUT /settings/ingestion', async () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...AUTOREPLY }} />);
    fireEvent.change(ageLimit(), { target: { value: '48' } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      url: '/api/admin/platform/settings/ingestion',
      body: { autoReplyMaxMessageAgeHours: 48 },
    });
  });

  it('a backend without the field: no input, no heading, the rest still works', () => {
    wrap(<IngestionCard ingestion={SETTING} />);
    expect(screen.queryByLabelText(/Auto-reply only to mail newer than/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Automatic replies' })).toBeNull();
    expect(screen.getAllByRole('spinbutton')).toHaveLength(3);
  });

  it('normalizeIngestion keeps the field, and drops a bare number or a malformed one', () => {
    expect(normalizeIngestion({ ...SETTING, ...AUTOREPLY })).toEqual({ ...SETTING, ...AUTOREPLY });
    expect(
      normalizeIngestion({ ...SETTING, autoReplyMaxMessageAgeHours: 24 })
        ?.autoReplyMaxMessageAgeHours
    ).toBeUndefined();
    expect(
      normalizeIngestion({
        ...SETTING,
        autoReplyMaxMessageAgeHours: { value: 24, source: 'default' },
      })?.autoReplyMaxMessageAgeHours
    ).toBeUndefined();
  });
});

const TURN_LIMITS = {
  telegramBotRenewQuietHours: { value: 168, source: 'default' as const, min: 1, max: 720 },
  telegramFloodWaitingLimit: { value: 10, source: 'default' as const, min: 2, max: 100 },
  telegramTurnHangSeconds: { value: 90, source: 'db' as const, min: 60, max: 600 },
};
const quietHours = () => screen.getByLabelText('Telegram bot wakes after quiet (hours)');
const floodLimit = () =>
  screen.getByLabelText('Telegram flood limit (messages waiting in one chat)');
const hangLimit = () => screen.getByLabelText('Telegram hang limit (seconds)');

describe('IngestionCard — Telegram quiet hours, flood and hang limits', () => {
  it('shows the three Telegram values under Automatic replies, with their source', () => {
    wrap(<IngestionCard ingestion={TURN_LIMITS} />);
    expect(screen.getByRole('heading', { name: 'Automatic replies' })).toBeTruthy();
    expect(quietHours()).toHaveValue(168);
    expect(floodLimit()).toHaveValue(10);
    expect(hangLimit()).toHaveValue(90);
    expect(screen.getAllByText('Default')).toHaveLength(2);
    expect(screen.getAllByText('Console')).toHaveLength(1);
    expect(save()).toBeInactive();
  });

  it.each([
    ['quiet hours', quietHours, '24', { telegramBotRenewQuietHours: 24 }],
    ['flood limit', floodLimit, '25', { telegramFloodWaitingLimit: 25 }],
    ['hang limit', hangLimit, '120', { telegramTurnHangSeconds: 120 }],
  ])('changing only the %s sends only that field', async (_name, input, value, body) => {
    wrap(<IngestionCard ingestion={TURN_LIMITS} />);
    fireEvent.change(input(), { target: { value } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({ url: '/api/admin/platform/settings/ingestion', body });
  });

  it('flood and hang changed together are sent together', async () => {
    wrap(<IngestionCard ingestion={TURN_LIMITS} />);
    fireEvent.change(floodLimit(), { target: { value: '2' } });
    fireEvent.change(hangLimit(), { target: { value: '600' } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ telegramFloodWaitingLimit: 2, telegramTurnHangSeconds: 600 });
  });

  it('outside their bounds, a fraction or blank: the bounds are said and nothing is sent', () => {
    wrap(<IngestionCard ingestion={TURN_LIMITS} />);
    for (const bad of ['1', '101', '2.5', '']) {
      fireEvent.change(floodLimit(), { target: { value: bad } });
      expect(screen.getByText('Enter a whole number from 2 to 100.')).toBeInTheDocument();
      expect(save()).toBeInactive();
    }
    fireEvent.change(floodLimit(), { target: { value: '10' } });
    for (const bad of ['59', '601', '45.5', '']) {
      fireEvent.change(hangLimit(), { target: { value: bad } });
      expect(screen.getByText('Enter a whole number from 60 to 600.')).toBeInTheDocument();
      expect(save()).toBeInactive();
    }
    // CONTROL: the edges are allowed.
    fireEvent.change(hangLimit(), { target: { value: '60' } });
    expect(screen.queryByText(/Enter a whole number/)).toBeNull();
    expect(save()).not.toBeInactive();
    expect(puts).toHaveLength(0);
  });

  it('a backend with quiet hours but without the new limits: only quiet hours is offered', () => {
    wrap(
      <IngestionCard
        ingestion={{ telegramBotRenewQuietHours: TURN_LIMITS.telegramBotRenewQuietHours }}
      />
    );
    expect(quietHours()).toHaveValue(168);
    expect(screen.queryByLabelText(/Telegram flood limit/)).toBeNull();
    expect(screen.queryByLabelText(/Telegram hang limit/)).toBeNull();
  });

  it('normalizeIngestion keeps both new fields and drops a bare number', () => {
    expect(normalizeIngestion(TURN_LIMITS)).toEqual(TURN_LIMITS);
    expect(
      normalizeIngestion({ ...TURN_LIMITS, telegramTurnHangSeconds: 90 })?.telegramTurnHangSeconds
    ).toBeUndefined();
  });
});

const ENGLISH_COPY = {
  telegramEnglishRenderingBudgetSeconds: { value: 8, source: 'default' as const, min: 1, max: 30 },
};
const englishCopy = () =>
  screen.getByLabelText('Telegram: time limit for checking a reply against its sources (seconds)');

describe('IngestionCard — Telegram time limit for checking a reply', () => {
  it('shows the value and its source next to the other Telegram fields', () => {
    wrap(
      <IngestionCard
        ingestion={{
          ...TURN_LIMITS,
          telegramEnglishRenderingBudgetSeconds: {
            ...ENGLISH_COPY.telegramEnglishRenderingBudgetSeconds,
            value: 12,
            source: 'db',
          },
        }}
      />
    );
    expect(englishCopy()).toHaveValue(12);
    expect(
      screen.getByText(/checking its reply against the sources it was written from/)
    ).toBeInTheDocument();
    expect(screen.getAllByText('Console')).toHaveLength(2);
    expect(save()).toBeInactive();
  });

  it('saving sends only telegramEnglishRenderingBudgetSeconds', async () => {
    wrap(<IngestionCard ingestion={{ ...TURN_LIMITS, ...ENGLISH_COPY }} />);
    fireEvent.change(englishCopy(), { target: { value: '15' } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      url: '/api/admin/platform/settings/ingestion',
      body: { telegramEnglishRenderingBudgetSeconds: 15 },
    });
  });

  it('outside 1 to 30, a fraction or blank: the bounds are said and nothing is sent', () => {
    wrap(<IngestionCard ingestion={ENGLISH_COPY} />);
    for (const bad of ['0', '31', '2.5', '']) {
      fireEvent.change(englishCopy(), { target: { value: bad } });
      expect(screen.getByText('Enter a whole number from 1 to 30.')).toBeInTheDocument();
      expect(save()).toBeInactive();
    }
    // CONTROL: the edges are allowed.
    for (const edge of ['1', '30']) {
      fireEvent.change(englishCopy(), { target: { value: edge } });
      expect(screen.queryByText(/Enter a whole number/)).toBeNull();
      expect(save()).not.toBeInactive();
    }
    expect(puts).toHaveLength(0);
  });

  it('the bounds come from the server: with 2 to 10 it refuses 1 and 11 and accepts 2 and 10', () => {
    wrap(
      <IngestionCard
        ingestion={{
          telegramEnglishRenderingBudgetSeconds: { value: 5, source: 'db', min: 2, max: 10 },
        }}
      />
    );
    for (const bad of ['1', '11']) {
      fireEvent.change(englishCopy(), { target: { value: bad } });
      expect(screen.getByText('Enter a whole number from 2 to 10.')).toBeInTheDocument();
      expect(save()).toBeInactive();
    }
    for (const edge of ['2', '10']) {
      fireEvent.change(englishCopy(), { target: { value: edge } });
      expect(screen.queryByText(/Enter a whole number/)).toBeNull();
      expect(save()).not.toBeInactive();
    }
    expect(puts).toHaveLength(0);
  });

  it('an older backend without the field: the Telegram fields still show, this one does not', () => {
    wrap(<IngestionCard ingestion={TURN_LIMITS} />);
    expect(hangLimit()).toHaveValue(90);
    expect(screen.queryByLabelText(/checking a reply against its sources/)).toBeNull();
  });

  it('normalizeIngestion keeps the field and drops a bare number', () => {
    expect(normalizeIngestion(ENGLISH_COPY)).toEqual(ENGLISH_COPY);
    expect(
      normalizeIngestion({ ...TURN_LIMITS, telegramEnglishRenderingBudgetSeconds: 8 })
        ?.telegramEnglishRenderingBudgetSeconds
    ).toBeUndefined();
  });
});

const CACHE_TTL = {
  answerFlowCacheTtlSeconds: { value: 600, source: 'default' as const, min: 60, max: 86400 },
};
const cacheTtl = () => screen.getByLabelText('Answer cache lifetime (seconds)');

describe('IngestionCard — answer cache lifetime', () => {
  it('shows the value, its hint and its source', () => {
    wrap(
      <IngestionCard
        ingestion={{
          answerFlowCacheTtlSeconds: {
            ...CACHE_TTL.answerFlowCacheTtlSeconds,
            value: 900,
            source: 'db',
          },
        }}
      />
    );
    expect(cacheTtl()).toHaveValue(900);
    expect(screen.getByText(/bot answer to the same first question is reused/)).toBeInTheDocument();
    expect(screen.getByText('Console')).toBeInTheDocument();
    expect(save()).toBeInactive();
  });

  it('saving sends only answerFlowCacheTtlSeconds', async () => {
    wrap(<IngestionCard ingestion={CACHE_TTL} />);
    fireEvent.change(cacheTtl(), { target: { value: '1800' } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      url: '/api/admin/platform/settings/ingestion',
      body: { answerFlowCacheTtlSeconds: 1800 },
    });
  });

  it('outside 60 to 86400, a fraction or blank: the bounds are said and nothing is sent', () => {
    wrap(<IngestionCard ingestion={CACHE_TTL} />);
    for (const bad of ['59', '86401', '90.5', '']) {
      fireEvent.change(cacheTtl(), { target: { value: bad } });
      expect(screen.getByText('Enter a whole number from 60 to 86400.')).toBeInTheDocument();
      expect(save()).toBeInactive();
    }
    // CONTROL: the edges are allowed.
    for (const edge of ['60', '86400']) {
      fireEvent.change(cacheTtl(), { target: { value: edge } });
      expect(screen.queryByText(/Enter a whole number/)).toBeNull();
      expect(save()).not.toBeInactive();
    }
    expect(puts).toHaveLength(0);
  });

  it('an older backend without the field does not show it', () => {
    wrap(<IngestionCard ingestion={TURN_LIMITS} />);
    expect(screen.queryByLabelText('Answer cache lifetime (seconds)')).toBeNull();
  });

  it('normalizeIngestion keeps the field and drops a bare number', () => {
    expect(normalizeIngestion(CACHE_TTL)).toEqual(CACHE_TTL);
    expect(
      normalizeIngestion({ ...TURN_LIMITS, answerFlowCacheTtlSeconds: 600 })
        ?.answerFlowCacheTtlSeconds
    ).toBeUndefined();
  });
});

describe('IngestionCard — background jobs', () => {
  it('shows the two fields under a Background jobs heading, not under Gmail', () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...GMAIL, ...BACKGROUND }} />);
    expect(screen.getByRole('heading', { name: 'Background jobs' })).toBeTruthy();
    expect(screen.getByLabelText('Workspaces a background job works on at once')).toBeTruthy();
    expect(screen.getByLabelText('Full bell re-check (minutes)')).toBeTruthy();
  });

  it('an older backend without them shows no Background jobs heading', () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...GMAIL }} />);
    expect(screen.queryByRole('heading', { name: 'Background jobs' })).toBeNull();
  });

  it('saving the full bell re-check sends that field alone', async () => {
    wrap(<IngestionCard ingestion={{ ...SETTING, ...BACKGROUND }} />);
    fireEvent.change(screen.getByLabelText('Full bell re-check (minutes)'), {
      target: { value: '60' },
    });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ bellFullPassMinutes: 60 });
  });

  it('the normaliser keeps both fields', () => {
    expect(normalizeIngestion(BACKGROUND)).toEqual(BACKGROUND);
  });
});

describe('full check of background jobs', () => {
  const backstopWindowMinutes = { value: 60, source: 'default' as const, min: 15, max: 360 };
  const input = () => screen.getByLabelText(/Full check of background jobs/);

  it('is read from the answer, shown, and saved alone', async () => {
    const read = normalizeIngestion({ ...SETTING, backstopWindowMinutes });
    expect(read?.backstopWindowMinutes).toEqual(backstopWindowMinutes);
    wrap(<IngestionCard ingestion={read ?? undefined} />);
    expect(input()).toHaveValue(60);
    fireEvent.change(input(), { target: { value: '120' } });
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toEqual({ backstopWindowMinutes: 120 });
  });

  it.each(['14', '361', '15.5', ''])('%s is refused before it is sent', (value) => {
    wrap(<IngestionCard ingestion={{ ...SETTING, backstopWindowMinutes }} />);
    fireEvent.change(input(), { target: { value } });
    fireEvent.click(save());
    expect(puts).toHaveLength(0);
  });

  it('an older server without it: no field', () => {
    wrap(<IngestionCard ingestion={SETTING} />);
    expect(screen.queryByLabelText(/Full check of background jobs/)).toBeNull();
  });
});
