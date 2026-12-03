import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { chooseOption } from '@/test/chooseOption';
import { NewTeamBuilder } from '../NewTeamBuilder';

/** What the New team page's two suites share. The services are mocked by each suite itself. */

const TeamProbe = () => {
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice ?? '';
  return (
    <p>
      team page {location.pathname} {notice}
    </p>
  );
};

const SettingsProbe = () => <p>settings {useLocation().hash}</p>;

export const PRESET = {
  scope: 'platform',
  id: 3,
  key: 'support',
  name: 'Support desk',
  description: 'Everyday support rules',
  roles: ['generalRules'],
  itemCount: 12,
  flowCounts: { routing: 3 },
  source: 'builtin',
  retiredCount: 0,
};
export const EMPTY_APPLY = {
  inserted: 12,
  alreadyPresent: 0,
  retired: 0,
  failed: [],
  rolesSet: [],
  previousHolders: [],
};
export const item = (id: number, flow: string, extra = {}) => ({
  id,
  flow,
  name: `Rule ${id}`,
  description: 'Does a thing',
  purposeGroup: null,
  preview: null,
  ...extra,
});

export const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

export const renderBuilder = (client = newClient()) =>
  render(
    <MemoryRouter initialEntries={['/settings/teams/new']}>
      <QueryClientProvider client={client}>
        <Routes>
          <Route path="/settings/teams/new" element={<NewTeamBuilder />} />
          <Route path="/settings" element={<SettingsProbe />} />
          <Route path="/settings/teams/:teamId" element={<TeamProbe />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>
  );

export const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
export const startFrom = async (name: string) => {
  // The mailboxes are in once their request answers.
  await screen.findByLabelText('sales@shop.example');
  await chooseOption(screen.getByRole('combobox', { name: 'Start from' }), name);
};
/** Blank is the start: the page is ready once the mailboxes are in. A description lets it link. */
export const blankNamed = async (name: string, description = 'Repairs and warranty claims') => {
  await screen.findByLabelText('sales@shop.example');
  type('Team name', name);
  type('What does it handle?', description);
};
export const openAdvanced = () =>
  fireEvent.click(screen.getByRole('button', { name: /^Advanced/ }));
export const create = () => screen.getByRole('button', { name: 'Create team' });
export const untickAll = () => {
  for (const label of ['sales@shop.example', 'help@shop.example'])
    fireEvent.click(screen.getByLabelText(label));
};
export const MAILBOXES = [
  { id: 11, label: 'sales@shop.example', enabled: true, activeTeams: 2 },
  { id: 12, label: 'help@shop.example', enabled: true, activeTeams: 2 },
  { id: 13, label: 'old@shop.example', enabled: false, activeTeams: 0 },
];
/** A mailbox whose mail all goes to one team today. */
export const SINGLE = { id: 14, label: 'solo@shop.example', enabled: true, activeTeams: 1 };
export const AI_ON = { atSave: true, waitingMail: true, aiAvailable: true };
export const LINKS = [{ messageSourceId: 11 }, { messageSourceId: 12 }];

export const pickPresetAndName = async () => {
  await startFrom('Support desk');
  fireEvent.change(screen.getByLabelText('Team name'), { target: { value: 'Billing Team' } });
};
