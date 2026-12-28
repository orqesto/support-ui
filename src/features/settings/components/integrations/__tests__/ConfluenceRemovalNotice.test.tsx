/**
 * The source card says which pages syncs removed, and keeps saying it until somebody dismisses it.
 * The dismissal carries the time the notice showed, so a later removal is not dismissed unseen.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

const posts: { url: string; body: unknown }[] = [];
let postFails: Error | null = null;
const toastFailure = vi.fn<(scope: string, error: unknown) => void>();
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    post: (url: string, body: unknown) => {
      posts.push({ url, body });
      return postFails ? Promise.reject(postFails) : Promise.resolve({ data: { success: true } });
    },
    get: () => Promise.resolve({ data: { success: true, data: {} } }),
  },
}));
vi.mock('@/lib/toast', () => ({
  toast: { failure: (scope: string, error: unknown) => toastFailure(scope, error) },
}));
vi.mock('@/features/settings/components/integrations/ConfluenceDepartmentScope', () => ({
  ConfluenceDepartmentScope: () => null,
}));

import { ConfluenceIntegrationCard } from '@/features/settings/components/integrations/ConfluenceIntegrationCard';
import type { ConfluenceRemovalNotice } from '@/services/integrations.service';

const until = '2026-12-28T10:00:00.000Z';
const NOTICE = { missing: 12, moved: 1, notBack: 0, since: '2026-12-27T10:00:00.000Z', until };
const show = (removalNotice?: ConfluenceRemovalNotice | null) => {
  const onRefresh = vi.fn(async () => {});
  const source = {
    id: 7,
    name: 'Docs',
    type: 'confluence',
    enabled: true,
    config: { baseUrl: 'https://example.atlassian.net', spaceKeys: ['DOCS'] },
    lastSyncStatus: 'success',
    lastSyncedAt: until,
    lastSyncedPageCount: 3,
    lastSyncError: null,
    removalNotice,
  };
  render(
    <ConfluenceIntegrationCard
      integrations={[source] as never}
      onRefresh={onRefresh}
      onShowAlert={vi.fn()}
    />
  );
  return onRefresh;
};
const button = () => screen.queryByRole('button', { name: /Dismiss the notice/ });
const clickDismiss = () => {
  const dismissal = button();
  if (!dismissal) throw new Error('no dismiss button');
  fireEvent.click(dismissal);
};

beforeEach(() => {
  posts.length = 0;
  postFails = null;
  toastFailure.mockReset();
});
afterEach(cleanup);

describe('the notice about removed pages on the Confluence card', () => {
  it('names each reason that applies, and dismisses up to the time it showed', async () => {
    const onRefresh = show(NOTICE);
    expect(screen.getByText(/12 pages removed .*not found in Confluence/)).toBeInTheDocument();
    expect(screen.getByText(/1 page removed: archived/)).toBeInTheDocument();
    expect(screen.queryByText(/did not come back/)).toBeNull();
    clickDismiss();
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
    expect(posts).toEqual([
      {
        url: '/api/integrations/confluence/removal-notice/dismiss',
        body: { integrationId: 7, until },
      },
    ]);
  });

  it('a failed dismissal is reported and the notice stays', async () => {
    postFails = new Error('nope');
    show(NOTICE);
    clickDismiss();
    await waitFor(() => expect(toastFailure).toHaveBeenCalledTimes(1));
    expect(button()).not.toBeNull();
  });

  it.each([[null], [undefined]])('nothing to say (%s): no notice', (none) => {
    show(none);
    expect(button()).toBeNull();
  });
});
