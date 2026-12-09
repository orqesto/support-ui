/**
 * An entry saved while no AI was set up (BE `personalDataWaiting`) shows "Not yet checked" beside
 * its state; one the check then held for personal data (BE `personalData`, hidden, not approved)
 * shows "Contains personal data" with the kinds in words instead of a plain "Hidden". An older
 * backend that sends neither keeps today's badges.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { KBStatusBadge } from '../KBStatusBadge';
import type { KBEntry } from '@/features/kb/services/kb.service';

const base = {
  id: 7,
  type: 'qa_pair',
  title: 'Q',
  content: '',
  category: '',
  departmentId: null,
  qualityScore: 0,
  usageCount: 0,
  createdAt: '',
  approved: true,
  hidden: false,
  rejectedAt: null,
};
const show = (fields: Record<string, unknown>, compact = false) =>
  render(
    <MemoryRouter>
      <KBStatusBadge
        entry={{ ...base, ...fields } as unknown as KBEntry}
        withProvenance={false}
        compact={compact}
      />
    </MemoryRouter>
  );

describe('KBStatusBadge personal data', () => {
  it('held for personal data: its own badge with the kinds, not "Hidden"', () => {
    show({
      approved: false,
      hidden: true,
      personalData: { kinds: ['healthDetails', 'dateOfBirth'], checkedAt: '2026-12-09T10:00:00Z' },
    });
    const badge = screen.getByText(/Contains personal data/);
    expect(badge).toHaveTextContent('Contains personal data (health details, date of birth)');
    const title = badge.closest('[title]')?.getAttribute('title') ?? '';
    expect(title).toContain(
      'Not used in answers: it contains health details, date of birth about an identifiable person (checked on '
    );
    expect(title).toContain(new Date('2026-12-09T10:00:00Z').toLocaleString());
    expect(title).toContain('Edit it out, then approve it.');
    expect(screen.queryByText('Hidden')).toBeNull();
  });

  it('held, in the narrow table column: a short label, the kinds in the title', () => {
    show(
      { approved: false, hidden: true, personalData: { kinds: ['memberId'], checkedAt: '' } },
      true
    );
    const badge = screen.getByText('Personal data');
    expect(badge.closest('[title]')?.getAttribute('title')).toContain('member ID');
  });

  it('CONTROL: personalData on an entry a person has since shown again reads by its own state', () => {
    show({ hidden: false, personalData: { kinds: ['memberId'], checkedAt: '' } });
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.queryByText(/personal data/i)).toBeNull();
  });

  it.each([
    ['Live', { approved: true, hidden: false }],
    ['Not live yet', { approved: false, hidden: false }],
    ['Hidden', { approved: false, hidden: true }],
  ])('saved with no AI set up: "%s" plus "Not yet checked"', (state, fields) => {
    show({ ...fields, personalDataWaiting: true });
    expect(screen.getByText(state)).toBeInTheDocument();
    expect(screen.getByText('Not yet checked')).toHaveAttribute(
      'title',
      expect.stringContaining('checked automatically once AI is set up')
    );
  });

  it('held because the check could not run: "Could not be checked yet", not "Hidden", with the next try', () => {
    show({
      approved: false,
      hidden: true,
      personalDataUnchecked: { held: true, retryAt: '2026-12-09T12:00:00Z' },
    });
    const badge = screen.getByText('Could not be checked yet');
    const title = badge.closest('[title]')?.getAttribute('title') ?? '';
    expect(title).toContain('out of answers until a retry checks it');
    expect(title).toContain(new Date('2026-12-09T12:00:00Z').toLocaleString());
    expect(screen.queryByText('Hidden')).toBeNull();
  });

  it('CONTROL: a held record on an entry shown again reads by its own state (Live) plus the chip', () => {
    show({ hidden: false, personalDataUnchecked: { held: true, retryAt: null } });
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText('Could not be checked yet')).toBeInTheDocument();
  });

  it('not held (a person hid it): "Hidden" plus a "Could not be checked yet" chip', () => {
    show({
      approved: false,
      hidden: true,
      personalDataUnchecked: { held: false, retryAt: null },
    });
    expect(screen.getByText('Hidden')).toBeInTheDocument();
    expect(screen.getByText('Could not be checked yet')).toHaveAttribute(
      'title',
      'The personal-data check could not run yet: the AI did not answer. It is retried automatically.'
    );
  });

  it("CONTROL: an older backend (neither field): today's badges only", () => {
    show({ approved: false, hidden: true });
    expect(screen.getByText('Hidden')).toBeInTheDocument();
    expect(screen.queryByText('Not yet checked')).toBeNull();
    expect(screen.queryByText(/personal data/i)).toBeNull();
  });
});
