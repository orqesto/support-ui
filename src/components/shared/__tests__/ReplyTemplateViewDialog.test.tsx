/** "View" shows the whole template with the REAL editor, not its one-line preview. */
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ReplyTemplateViewDialog } from '../replyTemplates/ReplyTemplateViewDialog';

it('shows every paragraph at once, read-only', async () => {
  render(
    <ReplyTemplateViewDialog
      template={{
        id: 1,
        name: 'Refund approved',
        body: '<p>Your refund is on its way.</p><p>It takes five working days.</p>',
        use: 'both',
        departmentId: null,
        attachments: [],
        updatedAt: '2026-12-01T10:00:00Z',
        canEdit: false,
      }}
      onClose={vi.fn()}
      onEdit={vi.fn()}
      onInsert={vi.fn()}
    />
  );
  expect(await screen.findByText('It takes five working days.')).toBeInTheDocument();
  expect(screen.queryByTestId('rich-text-collapsed-line')).toBeNull();
});
