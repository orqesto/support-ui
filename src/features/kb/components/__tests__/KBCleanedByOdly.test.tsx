/** An entry saved as Odly's copy without personal data says so on its card (BE metadata.personalDataCleanedBy). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { KBEntryCard } from '../KBEntryCard';
import type { KBEntry } from '@/features/kb/services/kb.service';

afterEach(cleanup);

const entry = (metadata?: Record<string, unknown>): KBEntry => ({
  id: 7,
  type: 'qa_pair',
  title: 'Can I take 10 mg instead of 20 mg?',
  content: 'Q: … A: …',
  category: 'support',
  departmentId: null,
  qualityScore: 0.7,
  approved: false,
  hidden: false,
  usageCount: 0,
  createdAt: '2026-12-15T09:00:00.000Z',
  metadata,
});

const noop = () => undefined;
const card = (value: KBEntry) =>
  render(
    <KBEntryCard
      entry={value}
      canReview
      onView={noop}
      onApprove={noop}
      onHide={noop}
      onUnhide={noop}
      onReject={noop}
      onDelete={noop}
    />
  );

describe('Cleaned by Odly badge', () => {
  it('shown when Odly removed the personal data', () => {
    card(entry({ personalDataCleanedBy: 'odly' }));
    expect(screen.getByText('Cleaned by Odly')).toBeTruthy();
  });

  it('hidden otherwise (no metadata, another value)', () => {
    card(entry(undefined));
    expect(screen.queryByText('Cleaned by Odly')).toBeNull();
    cleanup();
    card(entry({ personalDataCleanedBy: 'someone' }));
    expect(screen.queryByText('Cleaned by Odly')).toBeNull();
  });
});
