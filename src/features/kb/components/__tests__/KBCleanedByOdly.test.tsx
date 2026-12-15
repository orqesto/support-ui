/**
 * An entry saved as Odly's copy without personal data says so wherever a reviewer meets it: the
 * mobile card, the desktop table and the entry drawer (BE metadata.personalDataCleanedBy).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '@/lib/api-client';
import { installTransport, ok, routeAbsent } from '@/test/apiTransport';
import type { KBEntry } from '@/features/kb/services/kb.service';

vi.mock('@/components/admin/DepartmentBadge', () => ({ default: () => null }));

const { KBEntryCard } = await import('../KBEntryCard');
const { KBTableView } = await import('../KBTableView');
const { KBEntryDetail } = await import('../KBEntryDetail');

const entry = (metadata?: Record<string, unknown>): KBEntry => ({
  id: 7,
  type: 'qa_pair',
  title: 'Can I take 10 mg instead of 20 mg?',
  content: 'Question: Can I take 10 mg?\n\nAnswer: Yes.',
  category: 'support',
  departmentId: null,
  qualityScore: 0.7,
  approved: false,
  hidden: false,
  usageCount: 0,
  createdAt: '2026-12-15T09:00:00.000Z',
  typeData: { question: 'Can I take 10 mg?', answer: 'Yes.' },
  metadata,
});

const handlers = () => ({
  onView: vi.fn(),
  onApprove: vi.fn(),
  onHide: vi.fn(),
  onUnhide: vi.fn(),
  onReject: vi.fn(),
  onDelete: vi.fn(),
});

let current: KBEntry = entry();
let wire: ReturnType<typeof installTransport>;
beforeEach(() => {
  wire = installTransport(apiClient, (request) =>
    request.method === 'GET' && request.path === '/api/knowledge-base/entries/7'
      ? ok(current)
      : routeAbsent(request)
  );
});
afterEach(() => {
  wire.restore();
  cleanup();
});

const sites = {
  card: (value: KBEntry) =>
    render(
      <MemoryRouter>
        <KBEntryCard entry={value} canReview {...handlers()} />
      </MemoryRouter>
    ),
  table: (value: KBEntry) =>
    render(
      <MemoryRouter>
        <KBTableView entries={[value]} loading={false} canReview {...handlers()} />
      </MemoryRouter>
    ),
  drawer: (value: KBEntry) =>
    render(
      <MemoryRouter>
        <KBEntryDetail entry={value} onClose={vi.fn()} canReview {...handlers()} />
      </MemoryRouter>
    ),
};

describe.each(Object.entries(sites))('Cleaned by Odly badge — %s', (_site, show) => {
  it('shown when Odly removed the personal data', async () => {
    current = entry({ personalDataCleanedBy: 'odly' });
    show(current);
    expect(await screen.findByText('Cleaned by Odly')).toBeTruthy();
  });

  it('hidden otherwise (no metadata, another value)', async () => {
    current = entry(undefined);
    show(current);
    expect(await screen.findAllByText(/Can I take 10 mg/)).not.toHaveLength(0);
    expect(screen.queryByText('Cleaned by Odly')).toBeNull();
    cleanup();
    current = entry({ personalDataCleanedBy: 'someone' });
    show(current);
    expect(screen.queryByText('Cleaned by Odly')).toBeNull();
  });
});
