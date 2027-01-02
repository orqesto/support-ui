import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { DocumentPreviewDialog } from '../DocumentPreviewDialog';

const show = (element: ReactElement) => render(<MemoryRouter>{element}</MemoryRouter>);

afterEach(() => {
  useHipaaModeStore.setState({ hipaaMode: false, settled: false });
  vi.restoreAllMocks();
});
describe.each([true, false])('HIPAA mode %s', (on) => {
  beforeEach(() => useHipaaModeStore.setState({ hipaaMode: on, settled: true }));
  it('a Confluence page in the knowledge base stays readable', async () => {
    const loadFormatted = vi.fn(() =>
      Promise.resolve({ contentMarkdown: 'Formatted text', sourcePath: null })
    );
    show(
      <DocumentPreviewDialog
        doc={
          {
            id: 1,
            title: 'Page',
            documentType: 'text',
            externalSource: 'confluence:1',
            externalUrl: 'https://wiki.example/p/1',
            createdAt: '2026-01-01',
            updatedAt: '2026-01-01',
          } as never
        }
        loadChunks={() =>
          Promise.resolve([{ id: 1, chunkIndex: 0, content: 'Stored text' }] as never)
        }
        loadFormatted={loadFormatted}
        onClose={vi.fn()}
      />
    );
    expect(await screen.findByText(on ? 'Stored text' : 'Formatted text')).toBeInTheDocument();
    expect(loadFormatted).toHaveBeenCalledTimes(on ? 0 : 1);
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: /Confluence/ }) === null).toBe(on)
    );
  });
});
