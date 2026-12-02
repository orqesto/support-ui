/**
 * Which labels a thread or ticket picker may tick — the server's rule (`isLabelAssignable`):
 * workspace-wide fits anything, a team label only an item of one of its teams, an item with no
 * team (or one still waiting to be routed: the caller passes null) only workspace-wide labels.
 */
import { describe, it, expect } from 'vitest';
import type { Label } from '@/services/settings.service';
import {
  canCreateLabelFor,
  inheritedLabelText,
  labelOutOfScope,
  labelPickerOptions,
  onlyForTeamsText,
} from '../labelScope';

const label = (id: number, name: string, departmentIds?: number[]): Label => ({
  id,
  name,
  color: '#2563eb',
  departmentIds,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
});
const BILLING = 3;
const SALES = 4;
const SUPPORT = 5;
const names: Record<number, string> = {
  [BILLING]: 'Billing',
  [SALES]: 'Sales',
  [SUPPORT]: 'Support',
};
const teamName = (id: number) => names[id];

describe('labelOutOfScope', () => {
  it('a workspace-wide label (no teams) fits any item, a team-less one too', () => {
    expect(labelOutOfScope(label(1, 'VIP', []), BILLING)).toBeNull();
    expect(labelOutOfScope(label(1, 'VIP', []), null)).toBeNull();
  });

  it('a label whose teams were not sent is left to the server', () => {
    expect(labelOutOfScope(label(1, 'Old read'), BILLING)).toBeNull();
  });

  it("fits an item of its own team; not one of another team (returns the label's teams)", () => {
    expect(labelOutOfScope(label(1, 'Refund', [BILLING]), BILLING)).toBeNull();
    expect(labelOutOfScope(label(1, 'Refund', [BILLING]), SALES)).toEqual([BILLING]);
  });

  it('a label of several teams fits an item of any one of them, and no other', () => {
    const multi = label(1, 'Escalated', [BILLING, SALES]);
    expect(labelOutOfScope(multi, SALES)).toBeNull();
    expect(labelOutOfScope(multi, SUPPORT)).toEqual([BILLING, SALES]);
  });

  it('an item with no team — or a thread waiting to be routed, passed as null — takes no team label', () => {
    expect(labelOutOfScope(label(1, 'Refund', [BILLING]), null)).toEqual([BILLING]);
    expect(labelOutOfScope(label(1, 'Refund', [BILLING]), undefined)).toEqual([BILLING]);
  });
});

describe('onlyForTeamsText', () => {
  it('names the teams, at most three, then "+N"', () => {
    expect(onlyForTeamsText([BILLING], teamName)).toBe('Only for Billing');
    expect(onlyForTeamsText([BILLING, SALES], teamName)).toBe('Only for Billing, Sales');
    expect(onlyForTeamsText([BILLING, SALES, SUPPORT, 98, 99], (id) => names[id] ?? `T${id}`)).toBe(
      'Only for Billing, Sales, Support +2'
    );
  });

  it('a team it cannot name reads as "another team" rather than a number', () => {
    expect(onlyForTeamsText([99], teamName)).toBe('Only for another team');
    expect(onlyForTeamsText([98, 99], teamName)).toBe('Only for other teams');
  });
});

describe('inheritedLabelText (the chip tooltip)', () => {
  it("says where an inherited label is changed; the thread's own label has none", () => {
    expect(inheritedLabelText('contact')).toBe('From the contact — change it on the contact');
    expect(inheritedLabelText('ticket')).toBe('From the linked ticket — change it on the ticket');
    expect(inheritedLabelText('conversation')).toBeNull();
    expect(inheritedLabelText(undefined)).toBeNull();
  });
});

describe('labelPickerOptions', () => {
  const labels = [
    label(1, 'VIP', []),
    label(2, 'Refund', [BILLING]),
    label(3, 'Lead', [SALES]),
    label(4, 'Escalated', [BILLING, SALES]),
  ];

  it("lists every label; another team's is greyed with its teams named, the rest tickable", () => {
    const rows = labelPickerOptions({ labels, itemTeamId: BILLING, teamName });
    expect(rows.map((row) => [row.label, !!row.isDisabled, row.note])).toEqual([
      ['VIP', false, undefined],
      ['Refund', false, undefined],
      ['Lead', true, 'Only for Sales'],
      ['Escalated', false, undefined],
    ]);
  });

  it('a thread with no team yet (needs routing → null) may tick only the workspace-wide label', () => {
    const rows = labelPickerOptions({ labels, itemTeamId: null, teamName });
    expect(rows.filter((row) => !row.isDisabled).map((row) => row.label)).toEqual(['VIP']);
    expect(rows.find((row) => row.label === 'Escalated')?.note).toBe('Only for Billing, Sales');
  });

  it('a label already on the item stays tickable (to take it off) even if it no longer fits', () => {
    const rows = labelPickerOptions({
      labels,
      itemTeamId: BILLING,
      teamName,
      applied: [{ id: 3 }],
    });
    expect(rows.find((row) => row.label === 'Lead')?.isDisabled).toBeFalsy();
  });

  it("a label the thread shows through its contact or ticket is greyed, saying where it's changed", () => {
    const rows = labelPickerOptions({
      labels,
      itemTeamId: BILLING,
      teamName,
      applied: [
        { id: 1, source: 'contact' },
        { id: 2, source: 'ticket' },
        { id: 4, source: 'conversation' },
      ],
    });
    expect(rows.find((row) => row.label === 'VIP')).toMatchObject({
      isDisabled: true,
      note: 'Set on the contact',
    });
    expect(rows.find((row) => row.label === 'Refund')).toMatchObject({
      isDisabled: true,
      note: 'Set on the linked ticket',
    });
    expect(rows.find((row) => row.label === 'Escalated')?.isDisabled).toBeFalsy();
  });

  it('CONTROL: with no team labels at all nothing is greyed', () => {
    const rows = labelPickerOptions({ labels: [label(1, 'VIP', [])], itemTeamId: null, teamName });
    expect(rows.some((row) => row.isDisabled)).toBe(false);
  });
});

describe('canCreateLabelFor (the server: admins anything, others their own teams only)', () => {
  it("a non-admin may create a label for an item of their team, not for another team's", () => {
    expect(canCreateLabelFor(BILLING, { isOrgAdmin: false, teamIds: [BILLING] })).toBe(true);
    expect(canCreateLabelFor(SALES, { isOrgAdmin: false, teamIds: [BILLING] })).toBe(false);
  });

  it('a non-admin never creates a workspace-wide one (item with no team / waiting to be routed)', () => {
    expect(canCreateLabelFor(null, { isOrgAdmin: false, teamIds: [BILLING] })).toBe(false);
  });

  it('an admin may create for any team and workspace-wide; unknown teams count as none', () => {
    expect(canCreateLabelFor(SALES, { isOrgAdmin: true, teamIds: [] })).toBe(true);
    expect(canCreateLabelFor(null, { isOrgAdmin: true, teamIds: undefined })).toBe(true);
    expect(canCreateLabelFor(BILLING, { isOrgAdmin: false, teamIds: undefined })).toBe(false);
  });
});
