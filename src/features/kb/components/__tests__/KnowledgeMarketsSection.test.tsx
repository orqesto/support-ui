import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const flags = vi.hoisted(() => ({ on: true }));
const api = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), received: vi.fn() }));
vi.mock('@/hooks/useUiFlags', () => ({
  useUiFlags: () => ({
    isSurfaceEnabled: (key: string) => key === 'ui.kb_market_folders' && flags.on,
  }),
}));
vi.mock('@/features/kb/services/knowledgeMarkets.service', () => ({
  knowledgeMarketsService: { get: api.get, save: api.save },
}));
vi.mock('@/services/message/messageCompose.api', () => ({
  messageComposeApi: { getReceivedAddresses: api.received },
}));

import { chooseOption, listOptions } from '@/test/chooseOption';
import { KnowledgeMarketsSection } from '../KnowledgeMarketsSection';

const STORE_A = { integrationId: 5, folderId: 'fa' };
const STORE_B = { integrationId: 5, folderId: 'fb' };
const markets = (over = {}) => ({
  links: {},
  defaultFolder: null,
  folders: [
    { ...STORE_A, title: 'Store STORE_A', pages: 35 },
    { ...STORE_B, title: 'Store STORE_B', pages: 35 },
  ],
  brokenLinks: [],
  unstampedPages: 0,
  unplacedPages: 0,
  ...over,
});

beforeEach(() => {
  flags.on = true;
  api.get.mockReset().mockResolvedValue(markets());
  api.save.mockReset().mockImplementation((body: object) => Promise.resolve(markets(body)));
  api.received.mockReset().mockResolvedValue({
    addresses: [
      { address: 'a@shop.example', likelyOurs: true },
      { address: 'b@shop.example', likelyOurs: true },
      { address: 'customer@elsewhere.example', likelyOurs: false },
    ],
  });
});
afterEach(cleanup);

describe('KnowledgeMarketsSection', () => {
  it('one row per own address with a folder choice, plus the default row', async () => {
    render(<KnowledgeMarketsSection />);
    expect(await screen.findByLabelText('Help pages for a@shop.example')).toBeTruthy();
    expect(screen.getByLabelText('Help pages for b@shop.example')).toBeTruthy();
    expect(screen.queryByLabelText('Help pages for customer@elsewhere.example')).toBeNull();
    expect(screen.getByLabelText('Default help pages')).toBeTruthy();
    expect(await listOptions(screen.getByLabelText('Default help pages'))).toEqual([
      'All folders',
      'Store STORE_A (35 pages)',
      'Store STORE_B (35 pages)',
    ]);
  });

  it('saves exactly the chosen links and default', async () => {
    render(<KnowledgeMarketsSection />);
    await chooseOption(
      await screen.findByLabelText('Help pages for b@shop.example'),
      'Store STORE_B (35 pages)'
    );
    await chooseOption(screen.getByLabelText('Default help pages'), 'Store STORE_A (35 pages)');
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(api.save).toHaveBeenCalledWith({
        links: { 'b@shop.example': STORE_B },
        defaultFolder: STORE_A,
      })
    );
  });

  it('only a default: says it takes effect once an address is linked', async () => {
    api.get.mockResolvedValue(markets({ defaultFolder: STORE_A }));
    render(<KnowledgeMarketsSection />);
    expect(
      await screen.findByText('Takes effect once at least one address is linked.')
    ).toBeTruthy();
  });

  it('shows a broken link and pages waiting for the next sync', async () => {
    api.get.mockResolvedValue(
      markets({
        links: { 'b@shop.example': { integrationId: 5, folderId: 'gone' } },
        brokenLinks: ['b@shop.example'],
        unstampedPages: 3,
      })
    );
    render(<KnowledgeMarketsSection />);
    expect(await screen.findByText('Folder not in knowledge base')).toBeTruthy();
    expect(screen.getByText(/Waiting for the next sync: 3 pages/)).toBeTruthy();
  });

  it('the addresses fail to load: the linked addresses still show, with a note', async () => {
    api.get.mockResolvedValue(markets({ links: { 'b@shop.example': STORE_B } }));
    api.received.mockRejectedValue(new Error('offline'));
    render(<KnowledgeMarketsSection />);
    expect(await screen.findByLabelText('Help pages for b@shop.example')).toBeTruthy();
    expect(await screen.findByText(/only the linked ones are listed/)).toBeTruthy();
    expect(screen.queryByLabelText('Help pages for a@shop.example')).toBeNull();
  });

  it('every linked folder left the KB: the broken links stay visible', async () => {
    api.get.mockResolvedValue(
      markets({
        folders: [],
        links: { 'b@shop.example': STORE_B },
        brokenLinks: ['b@shop.example'],
      })
    );
    render(<KnowledgeMarketsSection />);
    expect(await screen.findByText('Folder not in knowledge base')).toBeTruthy();
    expect(screen.getByText(/None of the linked folders is in the knowledge base/)).toBeTruthy();
  });

  it('CONTROL: no folders and nothing linked renders nothing', async () => {
    api.get.mockResolvedValue(markets({ folders: [] }));
    const { container } = render(<KnowledgeMarketsSection />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });

  it('pages the sync could not place are named, not shown as waiting', async () => {
    api.get.mockResolvedValue(markets({ unplacedPages: 2 }));
    render(<KnowledgeMarketsSection />);
    expect(
      await screen.findByText(/2 pages could not be placed in a folder on the last sync/)
    ).toBeTruthy();
    expect(screen.queryByText(/Waiting for the next sync/)).toBeNull();
  });

  it('a reload (KB changed) keeps a choice not saved yet', async () => {
    const { rerender } = render(<KnowledgeMarketsSection refreshSignal={1} />);
    await chooseOption(
      await screen.findByLabelText('Help pages for b@shop.example'),
      'Store STORE_B (35 pages)'
    );
    rerender(<KnowledgeMarketsSection refreshSignal={2} />);
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(api.save).toHaveBeenCalledWith({
        links: { 'b@shop.example': STORE_B },
        defaultFolder: null,
      })
    );
  });

  it('a chosen folder that left the KB on reload is named on save, not dropped', async () => {
    const { rerender } = render(<KnowledgeMarketsSection refreshSignal={1} />);
    await chooseOption(
      await screen.findByLabelText('Help pages for b@shop.example'),
      'Store STORE_B (35 pages)'
    );
    api.get.mockResolvedValue(
      markets({ folders: [{ ...STORE_A, title: 'Store STORE_A', pages: 35 }] })
    );
    rerender(<KnowledgeMarketsSection refreshSignal={2} />);
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText('Save'));
    expect(
      await screen.findByText(/no longer in the knowledge base \(b@shop.example\)/)
    ).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
  });

  it('flag off: renders nothing and loads nothing', () => {
    flags.on = false;
    const { container } = render(<KnowledgeMarketsSection />);
    expect(container.innerHTML).toBe('');
    expect(api.get).not.toHaveBeenCalled();
  });
});
