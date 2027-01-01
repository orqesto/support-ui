/**
 * The SLA editor on one team's rows (the team page's SLA tab). Every call carries the team; the
 * editor refuses to work on a list that is not the team's, because a backend without the team
 * parameter answers with the workspace's list and a save would then change the workspace's targets.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const put = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const get = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const del = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    put: (...args: unknown[]) => put(...args),
    get: (...args: unknown[]) => get(...args),
    delete: (...args: unknown[]) => del(...args),
  },
}));

const { SLAConfigSettings } = await import('../SLAConfigSettings');

const TEAM = 5;
const BASE = '/api/organizations/sla-config';
const row = (type: string, key: string, first: number, minutes: number | null, own = false) => ({
  type,
  key,
  firstResponseMinutes: first,
  resolutionMinutes: minutes,
  resolutionHours: minutes === null ? null : Math.ceil(minutes / 60),
  isCustom: own,
  firstResponseIsCustom: own,
  resolutionIsCustom: false,
});
const workspaceList = [
  row('ticket', 'critical', 15, 240),
  row('message', 'critical', 15, 240),
  row('message', 'email', 60, null),
];
const teamList = (own = false) =>
  workspaceList.map((entry, index) => ({
    ...entry,
    ...(own && index === 0
      ? { firstResponseMinutes: 5, isCustom: true, firstResponseIsCustom: true }
      : {}),
    departmentId: TEAM,
  }));
const answer = (data: unknown) => ({ data: { success: true, data } });
const firstField = () =>
  screen.findByRole('spinbutton', { name: 'Ticket SLA Critical first response' });

describe("SLA editor on a team's rows", () => {
  beforeEach(() => {
    put.mockReset();
    get.mockReset();
    del.mockReset();
    put.mockResolvedValue({ data: { success: true } });
  });

  it('reads and saves with the team in the address, and tells the page it was stored', async () => {
    get.mockResolvedValue(answer(teamList()));
    const onStored = vi.fn();
    render(<SLAConfigSettings teamId={TEAM} onStored={onStored} />);
    fireEvent.change(await firstField(), { target: { value: '30' } });
    expect(get).toHaveBeenCalledWith(`${BASE}?departmentId=${TEAM}`);
    expect(screen.getByText(/This team's own targets/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toBe(`${BASE}?departmentId=${TEAM}`);
    expect(put.mock.calls[0][1]).toEqual({
      configs: [{ type: 'ticket', key: 'critical', firstResponseMinutes: 30 }],
    });
    await vi.waitFor(() => expect(onStored).toHaveBeenCalledTimes(1));
    // The read-back after the save is the team's too.
    expect(get.mock.calls.every(([url]) => url === `${BASE}?departmentId=${TEAM}`)).toBe(true);
  });

  it("a row of the team's own offers Follow workspace, which deletes the team's row", async () => {
    get.mockResolvedValue(answer(teamList(true)));
    del.mockResolvedValue(answer(teamList()));
    render(<SLAConfigSettings teamId={TEAM} />);
    await firstField();
    expect(screen.queryByRole('button', { name: /Reset .* to default/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Follow workspace: Ticket SLA Critical' }));
    await vi.waitFor(() => expect(del).toHaveBeenCalledTimes(1));
    expect(del).toHaveBeenCalledWith(`${BASE}/ticket/critical?departmentId=${TEAM}`);
    await vi.waitFor(async () => expect(await firstField()).toHaveValue(15));
  });

  it.each([
    ['the workspace list (a backend without the team parameter)', workspaceList],
    ["another team's list", workspaceList.map((entry) => ({ ...entry, departmentId: 6 }))],
  ])('refuses to edit %s: no fields, no Save, a plain notice', async (_name, list) => {
    get.mockResolvedValue(answer(list));
    render(<SLAConfigSettings teamId={TEAM} />);
    expect(
      await screen.findByText("Editing a team's own SLA targets is not available yet.")
    ).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(put).not.toHaveBeenCalled();
  });

  it('CONTROL: without a team the address has no team and the workspace text shows', async () => {
    get.mockResolvedValue(answer(workspaceList));
    render(<SLAConfigSettings />);
    fireEvent.change(await firstField(), { target: { value: '30' } });
    expect(get).toHaveBeenCalledWith(BASE);
    expect(screen.queryByText(/This team's own targets/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toBe(BASE);
  });
});
