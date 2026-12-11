/**
 * An entry saved while no AI was set up (BE `personalDataWaiting`) shows "Not yet checked" beside
 * its state; one the check then held for personal data (BE `personalData`, hidden, not approved)
 * shows "Contains personal data" with the kinds in words instead of a plain "Hidden". An older
 * backend that sends neither keeps today's badges.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { KBStatusBadge } from '../KBStatusBadge';
import {
  couldNotCheckNote,
  heldForPersonalDataNote,
  personalDataNoteOf,
} from '@/features/kb/lib/personalDataNotes';
import { personalDataKindsText, personalDataReasonText } from '@/features/kb/lib/personalDataKinds';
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
afterEach(() => vi.useRealTimers());
/** A badge's explanation: the one screen-reader note beside it (round 20: no title, read once). */
const noteOf = (badge: HTMLElement): string =>
  badge.parentElement?.querySelector(':scope > .sr-only')?.textContent ?? '';
const cleanupAndShow = (fields: Record<string, unknown>) => {
  document.body.innerHTML = '';
  return show(fields);
};
const show = (fields: Record<string, unknown>, compact = false, withoutKinds = false) =>
  render(
    <MemoryRouter>
      <KBStatusBadge
        entry={{ ...base, ...fields } as unknown as KBEntry}
        withProvenance={false}
        compact={compact}
        personalDataWithoutKinds={withoutKinds}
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
    const title = noteOf(badge);
    expect(title).toContain(
      'Not used in answers: it contains health details, date of birth about an identifiable person (checked on '
    );
    expect(title).toContain(new Date('2026-12-09T10:00:00Z').toLocaleString());
    // The real steps: a hidden entry comes back with Unhide; one that was pending needs Approve.
    expect(title).toContain(
      'To use it again, edit that out, then Unhide it. An entry that was not live before it was held then needs Approve too.'
    );
    expect(title).not.toContain('then approve it');
    expect(screen.queryByText('Hidden')).toBeNull();
    // Round 20: the words are read ONCE — the note beside the badge, no title on it as well.
    expect(badge).not.toHaveAttribute('title');
    expect(badge).not.toHaveTextContent(title);
  });

  it('held, in the narrow table column: a short label, the kinds in the title', () => {
    show(
      { approved: false, hidden: true, personalData: { kinds: ['memberId'], checkedAt: '' } },
      true
    );
    const badge = screen.getByText('Personal data');
    expect(noteOf(badge)).toContain('member ID');
  });

  it('only "unreadable": says it could not be checked, never "Contains personal data"', () => {
    const unreadable = { kinds: ['unreadable'], checkedAt: '2026-12-09T10:00:00Z' };
    for (const compact of [false, true]) {
      document.body.innerHTML = '';
      show({ approved: false, hidden: true, personalData: unreadable }, compact);
      const badge = screen.getByText(/Could not be checked/);
      // Round 21: the explanation is keyboard-reachable on the card and table too.
      expect(badge.tagName).toBe('BUTTON');
      expect(badge).not.toHaveTextContent(/Personal data|Contains/);
      expect(noteOf(badge)).toContain(
        'Not used in answers: the text could not be checked for personal data. Shorten or simplify it and try again'
      );
    }
  });

  it('CONTROL: "unreadable" beside a real kind still says personal data, with that kind', () => {
    show({
      approved: false,
      hidden: true,
      personalData: { kinds: ['unreadable', 'dateOfBirth'], checkedAt: '' },
    });
    expect(screen.getByText(/Contains personal data/)).toHaveTextContent(
      'Contains personal data (date of birth)'
    );
    expect(screen.queryByText(/Could not be checked/)).toBeNull();
  });

  it('held AND detached from its case: the personal-data badge, not "detached"', () => {
    show({
      approved: false,
      hidden: true,
      consolidation: { state: 'detached', caseId: 9, caseExists: true },
      personalData: { kinds: ['memberId'], checkedAt: '' },
    });
    expect(screen.getByText(/Contains personal data/)).toBeInTheDocument();
    expect(screen.queryByText(/detached/)).toBeNull();
  });

  it('CONTROL: detached and not held still reads "detached"', () => {
    show({
      approved: false,
      hidden: true,
      consolidation: { state: 'detached', caseId: 9, caseExists: false },
    });
    expect(screen.getByText('detached (case removed)')).toBeInTheDocument();
  });

  it('the card asks for the owner\'s words without the kinds: "Contains personal data", the kinds in the title and the screen-reader text', () => {
    show(
      { approved: false, hidden: true, personalData: { kinds: ['memberId'], checkedAt: '' } },
      false,
      true
    );
    const badge = screen.getByText('Contains personal data');
    expect(badge).not.toHaveTextContent('(member ID)');
    expect(noteOf(badge)).toContain('member ID');
    expect(noteOf(badge)).toContain('member ID');
  });

  it('the badge and the drawer agree: "Could not be checked yet" wins over "Not yet checked"', () => {
    const fields = {
      approved: true,
      hidden: false,
      personalDataWaiting: true,
      personalDataUnchecked: { held: false, retryAt: null },
    };
    show(fields);
    expect(screen.getByText('Could not be checked yet')).toBeInTheDocument();
    expect(screen.queryByText('Not yet checked')).toBeNull();
    expect(personalDataNoteOf(fields)).toContain('could not run yet');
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
    expect(noteOf(screen.getByText('Not yet checked'))).toContain(
      'checked automatically once AI is set up'
    );
  });

  it('held because the check could not run: "Could not be checked yet", not "Hidden", with the next try', () => {
    show({
      approved: false,
      hidden: true,
      personalDataUnchecked: { held: true, retryAt: '2099-12-09T12:00:00Z' },
    });
    const badge = screen.getByText('Could not be checked yet');
    const title = noteOf(badge);
    expect(title).toContain('out of answers until a retry checks it');
    expect(title).toContain(new Date('2099-12-09T12:00:00Z').toLocaleString());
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
    expect(noteOf(screen.getByText('Could not be checked yet'))).toBe(
      'The personal-data check could not run yet. It is retried automatically.'
    );
  });

  it('the explanation is read once for screen readers, on every personal-data badge (round 20)', () => {
    for (const [label, fields] of [
      [
        'Could not be checked yet',
        { hidden: false, personalDataUnchecked: { held: false, retryAt: null } },
      ],
      ['Not yet checked', { hidden: false, personalDataWaiting: true }],
      [
        'Could not be checked yet',
        { hidden: true, approved: false, personalDataUnchecked: { held: true, retryAt: null } },
      ],
      [
        'Contains personal data (member ID)',
        { hidden: true, approved: false, personalData: { kinds: ['memberId'], checkedAt: '' } },
      ],
    ] as const) {
      cleanupAndShow(fields);
      const badge = screen.getByText(label);
      const note = noteOf(badge);
      expect(note.length).toBeGreaterThan(20);
      // Not a title as well (read as its description: twice), not inside the badge's own text.
      expect(document.querySelectorAll('[title]')).toHaveLength(0);
      expect(badge.textContent).not.toContain(note);
      expect(document.querySelectorAll('.sr-only')).toHaveLength(1);
    }
  });

  it('round 23: the note never names a cause the API does not send ("the AI did not answer")', () => {
    // An unchecked record can also come from an unreadable AI answer or a run's time limit.
    for (const held of [true, false]) {
      expect(couldNotCheckNote(held, null)).not.toMatch(/did not answer|could not be read|time/);
      expect(couldNotCheckNote(held, null)).toMatch(/^The personal-data check could not run yet\./);
    }
  });

  it('round 23: beside a visible note (the drawer) the badges are plain: no tooltip, no screen-reader copy', () => {
    for (const [label, fields] of [
      [
        'Could not be checked yet',
        { hidden: false, personalDataUnchecked: { held: false, retryAt: null } },
      ],
      ['Not yet checked', { hidden: false, personalDataWaiting: true }],
      [
        'Could not be checked yet',
        { hidden: true, approved: false, personalDataUnchecked: { held: true, retryAt: null } },
      ],
      [
        'Contains personal data (member ID)',
        { hidden: true, approved: false, personalData: { kinds: ['memberId'], checkedAt: '' } },
      ],
    ] as const) {
      document.body.innerHTML = '';
      render(
        <MemoryRouter>
          <KBStatusBadge
            entry={{ ...base, ...fields } as unknown as KBEntry}
            withProvenance={false}
            personalDataNoteShown
          />
        </MemoryRouter>
      );
      const badge = screen.getByText(label);
      expect(document.querySelectorAll('.sr-only')).toHaveLength(0);
      expect(badge).not.toHaveAttribute('tabindex');
      expect(badge.tagName).not.toBe('BUTTON');
      expect(badge).not.toHaveAttribute('aria-describedby');
    }
  });

  it('round 20: hidden, detached AND held because the check could not run: the check\'s badge, not "detached"', () => {
    show({
      approved: false,
      hidden: true,
      consolidation: { state: 'detached', caseId: 9, caseExists: true },
      personalDataUnchecked: { held: true, retryAt: null },
    });
    expect(screen.getByText('Could not be checked yet')).toBeInTheDocument();
    expect(screen.queryByText(/detached/)).toBeNull();
  });

  it("CONTROL: an older backend (neither field): today's badges only", () => {
    show({ approved: false, hidden: true });
    expect(screen.getByText('Hidden')).toBeInTheDocument();
    expect(screen.queryByText('Not yet checked')).toBeNull();
    expect(screen.queryByText(/personal data/i)).toBeNull();
  });
});

describe('personal-data notes', () => {
  const NOW = Date.parse('2026-12-09T12:00:00Z');

  it('a retry time already past reads "at the next check", not a time in the past', () => {
    expect(couldNotCheckNote(false, '2026-12-09T11:00:00Z', NOW)).toBe(
      'The personal-data check could not run yet. It is retried automatically. Next try: at the next check.'
    );
  });

  it('CONTROL: a retry time still ahead reads as that time', () => {
    const note = couldNotCheckNote(false, '2026-12-09T13:00:00Z', NOW);
    expect(note).toContain(`Next try: ${new Date('2026-12-09T13:00:00Z').toLocaleString()}.`);
    expect(note).not.toContain('at the next check');
  });

  it('held only as "unreadable": Unhide checks it again, never "edit that out"', () => {
    const note = heldForPersonalDataNote({ kinds: ['unreadable'], checkedAt: '' });
    expect(note).toContain(
      'Unhide checks it again; if it still cannot be read, shorten or simplify the text first.'
    );
    expect(note).not.toContain('edit that out');
    // Mixed: a real kind beside it keeps the personal-data advice.
    const mixed = heldForPersonalDataNote({ kinds: ['unreadable', 'memberId'], checkedAt: '' });
    expect(mixed).toContain('To use it again, edit that out, then Unhide it.');
    expect(mixed).not.toContain('Unhide checks it again');
  });

  it('"unreadable" is worded on its own, not as a kind "about an identifiable person"', () => {
    expect(personalDataReasonText(['unreadable'])).toBe(
      'the text could not be checked for personal data. Shorten or simplify it and try again'
    );
    // Round 21: the AI did not answer — nothing in the text to change.
    expect(personalDataReasonText(['unchecked'])).toBe(
      'the text could not be checked for personal data: the AI check did not answer. Nothing in the text needs to change; try again later'
    );
    expect(personalDataKindsText(['unchecked', 'memberId'])).toBe('member ID');
    expect(personalDataKindsText(['unreadable', 'dateOfBirth'])).toBe('date of birth');
    expect(personalDataReasonText(['dateOfBirth', 'unreadable'])).toBe(
      'it contains date of birth about an identifiable person'
    );
    expect(
      personalDataNoteOf({ hidden: true, personalData: { kinds: ['unreadable'], checkedAt: '' } })
    ).not.toMatch(/could not be read about/);
  });

  it('a kind named like an Object property ("toString") reads "personal details"', () => {
    expect(personalDataKindsText(['toString', 'constructor'])).toBe('personal details');
  });

  it('a "could not be checked" hold counts as held only while the entry is hidden', () => {
    const OUT = 'It is out of answers until a retry checks it';
    const RETRIED = 'It is retried automatically.';
    // Held, but a person has shown it again: not "out of answers".
    const shown = personalDataNoteOf({
      hidden: false,
      personalDataUnchecked: { held: true, retryAt: null },
    });
    expect(shown).toContain(RETRIED);
    expect(shown).not.toContain(OUT);
    // Hidden by a person, not held by the check: not "out of answers until a retry" either.
    const hiddenByPerson = personalDataNoteOf({
      hidden: true,
      personalDataUnchecked: { held: false, retryAt: null },
    });
    expect(hiddenByPerson).toContain(RETRIED);
    expect(hiddenByPerson).not.toContain(OUT);
    // CONTROL: held and hidden is out of answers.
    expect(
      personalDataNoteOf({ hidden: true, personalDataUnchecked: { held: true, retryAt: null } })
    ).toContain(OUT);
  });

  it('no personal-data state: no note', () => {
    expect(personalDataNoteOf({ hidden: true })).toBeNull();
  });
});
