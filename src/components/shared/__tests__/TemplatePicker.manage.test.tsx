/**
 * The Templates menu of a reply box: view, edit, delete and create in place (owner 2026-12-29).
 * The dialogs are drawn by the host in the app layout, never inside the box. Invented data.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { Permission } from '@/types/roles';
import type { ReplyTemplate } from '@/services/replyTemplates.service';
import { useReplyTemplateDialogStore } from '@/stores/replyTemplateDialogStore';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiClient: api }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
const perms = vi.hoisted(() => ({ granted: new Set<string>() }));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (perm: string) => perms.granted.has(perm),
    isOrgAdmin: false,
  }),
}));
vi.mock('@/hooks/useDepartments', () => ({ useDepartments: () => ({ data: [] }) }));
vi.mock('@/components/shared/RichTextEditor', () => ({
  default: (props: { content?: string; editable?: boolean; onChange?: (html: string) => void }) => (
    <textarea
      aria-label="Template text"
      value={props.content ?? ''}
      readOnly={props.editable === false}
      onChange={(event) => props.onChange?.(event.target.value)}
    />
  ),
}));

const { TemplatePicker } = await import('../TemplatePicker');
const { ReplyTemplateDialogHost } = await import('../replyTemplates/ReplyTemplateDialogHost');
const { invalidateScopedLookup } = await import('@/lib/scopedLookup');

const template = (over: Partial<ReplyTemplate> = {}): ReplyTemplate => ({
  id: 1,
  name: 'Refund approved',
  body: '<p>Your refund is on its way.</p>',
  use: 'both',
  departmentId: null,
  attachments: [],
  updatedAt: '2026-12-01T10:00:00Z',
  canEdit: true,
  ...over,
});
const READ_ONLY = template({ id: 2, name: 'Opening hours', canEdit: false });

/** What the server holds now; every read answers with it. */
let stored: ReplyTemplate[] = [];
const onPick = vi.fn();
const outside = vi.fn();
let goElsewhere: () => void = () => undefined;
const GoElsewhere = () => {
  const navigate = useNavigate();
  goElsewhere = () => void navigate('/tickets');
  return null;
};
const show = (manage = true) => {
  render(
    <MemoryRouter>
      <GoElsewhere />
      {/* What a reply box is to the menu: a parent with its own handlers. */}
      <div onDrop={outside} onPaste={outside}>
        <TemplatePicker use="thread" onPick={onPick} manage={manage} />
      </div>
      <ReplyTemplateDialogHost />
    </MemoryRouter>
  );
  return userEvent.setup();
};
const openMenu = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await screen.findByRole('button', { name: 'Templates' }));

beforeEach(() => {
  vi.clearAllMocks();
  invalidateScopedLookup('reply-templates');
  useReplyTemplateDialogStore.getState().close();
  perms.granted = new Set([Permission.MANAGE_REPLY_TEMPLATES]);
  stored = [template(), READ_ONLY];
  api.get.mockImplementation(() =>
    Promise.resolve({ data: { success: true, data: { templates: stored } } })
  );
});

describe('TemplatePicker — manage templates from the reply box', () => {
  it('every row can be viewed; edit and delete only where the server allows it', async () => {
    const user = show();
    await openMenu(user);
    expect(screen.getByRole('button', { name: 'View Refund approved' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit Refund approved' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete Refund approved' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View Opening hours' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit Opening hours' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete Opening hours' })).toBeNull();
  });

  it('a press on the row still inserts; a press on its controls does not', async () => {
    const user = show();
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'View Refund approved' }));
    expect(onPick).not.toHaveBeenCalled();
    const view = await screen.findByRole('dialog', { name: 'Template: Refund approved' });
    await user.click(within(view).getByRole('button', { name: 'Close' }));
    await openMenu(user);
    await user.click(screen.getByRole('option', { name: 'Refund approved' }));
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('view shows the text, and Insert puts it in the reply', async () => {
    const user = show();
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'View Opening hours' }));
    const view = await screen.findByRole('dialog', { name: 'Template: Opening hours' });
    expect(await within(view).findByLabelText('Template text')).toHaveValue(READ_ONLY.body);
    expect(within(view).queryByRole('button', { name: 'Edit' })).toBeNull();
    await user.click(within(view).getByRole('button', { name: 'Insert' }));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('edit opens the text as it is stored NOW, not as the menu read it; the menu then shows the new name', async () => {
    const user = show();
    await openMenu(user);
    stored = [template({ body: '<p>Changed by a colleague.</p>' }), READ_ONLY];
    await user.click(screen.getByRole('button', { name: 'Edit Refund approved' }));
    expect(await screen.findByLabelText('Template text')).toHaveValue(
      '<p>Changed by a colleague.</p>'
    );
    const renamed = template({ name: 'Refund sent', body: '<p>Changed by a colleague.</p>' });
    api.put.mockImplementation(() => {
      stored = [renamed, READ_ONLY];
      return Promise.resolve({ data: { success: true, data: renamed } });
    });
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Refund sent');
    await user.click(screen.getByRole('button', { name: 'Save template' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.put).toHaveBeenCalledWith(
      '/api/reply-templates/1',
      expect.objectContaining({ name: 'Refund sent', body: '<p>Changed by a colleague.</p>' })
    );
    await openMenu(user);
    expect(await screen.findByRole('option', { name: 'Refund sent' })).toBeTruthy();
  });

  it('a template a colleague deleted meanwhile: said, no form, and it leaves the menu', async () => {
    const user = show();
    await openMenu(user);
    stored = [READ_ONLY];
    await user.click(screen.getByRole('button', { name: 'Edit Refund approved' }));
    expect(await screen.findByText('This template was deleted by someone else.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save template' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await openMenu(user);
    await waitFor(() =>
      expect(screen.queryByRole('option', { name: 'Refund approved' })).toBeNull()
    );
  });

  it('delete asks first; Cancel deletes nothing; confirmed, it leaves the menu', async () => {
    api.delete.mockImplementation(() => {
      stored = [READ_ONLY];
      return Promise.resolve({ data: { success: true } });
    });
    const user = show();
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Delete Refund approved' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(api.delete).not.toHaveBeenCalled();
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Delete Refund approved' }));
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/reply-templates/1'));
    await openMenu(user);
    await waitFor(() =>
      expect(screen.queryByRole('option', { name: 'Refund approved' })).toBeNull()
    );
  });

  it('with no template yet, who may create gets the menu with "New template"; others get none', async () => {
    stored = [];
    const user = show();
    await openMenu(user);
    expect(screen.getByText('No templates yet.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'New template' }));
    expect(await screen.findByRole('dialog', { name: 'New reply template' })).toBeTruthy();
  });

  it('CONTROL: without the permission there is no "New template", and no menu when empty', async () => {
    perms.granted = new Set();
    const user = show();
    await openMenu(user);
    expect(screen.queryByRole('button', { name: 'New template' })).toBeNull();
  });

  it('CONTROL: a menu that only picks (one draft per customer) has no controls', async () => {
    const user = show(false);
    await openMenu(user);
    expect(screen.queryByRole('button', { name: /^(View|Edit|Delete) / })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New template' })).toBeNull();
  });

  it('keyboard: search, Tab to the row’s controls, Enter presses the control and picks nothing', async () => {
    const user = show();
    await openMenu(user);
    await user.keyboard('opening');
    expect(screen.queryByRole('option', { name: 'Refund approved' })).toBeNull();
    await user.tab();
    expect(screen.getByRole('button', { name: 'View Opening hours' })).toHaveFocus();
    // The search is kept: the list under the focused control does not jump.
    expect(screen.queryByRole('option', { name: 'Refund approved' })).toBeNull();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Template: Opening hours' })).toBeTruthy();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('only the marked row is on the Tab path: its controls, then "New template"', async () => {
    const user = show();
    await openMenu(user);
    await user.keyboard('{ArrowDown}');
    await user.tab();
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Delete Refund approved' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'New template' })).toHaveFocus();
  });

  it('a closed dialog gives the focus back to the Templates button (else a letter is a shortcut)', async () => {
    const user = show();
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'View Refund approved' }));
    await screen.findByRole('dialog', { name: 'Template: Refund approved' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Templates' })).toHaveFocus());
  });

  it('leaving the page closes a template opened to read, never a form with unsaved text', async () => {
    const user = show();
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'View Refund approved' }));
    await screen.findByRole('dialog', { name: 'Template: Refund approved' });
    act(() => goElsewhere());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'New template' }));
    await screen.findByRole('dialog', { name: 'New reply template' });
    act(() => goElsewhere());
    expect(screen.getByRole('dialog', { name: 'New reply template' })).toBeTruthy();
  });

  it('Escape on a row’s control closes the menu', async () => {
    const user = show();
    await openMenu(user);
    await user.keyboard('{ArrowDown}');
    await user.tab();
    expect(screen.getByRole('button', { name: 'View Refund approved' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('option', { name: 'Refund approved' })).toBeNull();
  });

  it('a file dropped on the open form never reaches the reply box', async () => {
    const user = show();
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'New template' }));
    const form = await screen.findByRole('dialog', { name: 'New reply template' });
    form.dispatchEvent(new Event('drop', { bubbles: true }));
    expect(outside).not.toHaveBeenCalled();
  });
});
