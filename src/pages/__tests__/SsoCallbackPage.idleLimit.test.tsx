/** Back from single sign-on on a server with an idle limit: nothing is read before the limit agrees. */
import { expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const getCurrentUser = vi.fn(() => new Promise(() => undefined));
vi.mock('@/services/user.service', () => ({ userService: { getCurrentUser } }));
let decide: () => void = () => undefined;
vi.mock('@/lib/idleSignOut', () => ({
  whenIdleSignOutDecided: () => new Promise<void>((resolve) => (decide = resolve)),
}));

const { SsoCallbackPage } = await import('../SsoCallbackPage');

it('asks who is signed in only once the idle sign-out has decided', async () => {
  render(
    <MemoryRouter>
      <SsoCallbackPage />
    </MemoryRouter>
  );
  await Promise.resolve();
  expect(getCurrentUser).not.toHaveBeenCalled();
  decide();
  await vi.waitFor(() => expect(getCurrentUser).toHaveBeenCalledTimes(1));
});
