/**
 * "Compose new message" (2026-10-19): To takes several addresses; AI draft rewrites what the agent
 * typed (a new email has no thread, so there is nothing to draft from while the editor is empty)
 * with Undo; Translate sits beside Attach.
 */
import { forwardRef, useImperativeHandle } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { chooseOption, listOptions } from '@/test/chooseOption';
import { useAuthStore } from '@/stores/authStore';
import { unsentDraftKey, writeUnsentDraft } from '@/lib/unsentDrafts';

const svc = vi.hoisted(() => ({
  composeNew: vi.fn(),
  composePolish: vi.fn(),
  getComposeSources: vi.fn(),
  getAll: vi.fn(),
}));
const ai = vi.hoisted(() => ({ configured: true, draftsOff: false }));

vi.mock('@/services/message.service', () => ({
  messageService: {
    composeNew: svc.composeNew,
    composePolish: svc.composePolish,
    getComposeSources: svc.getComposeSources,
  },
}));
// The Templates menu reads the box's templates: none here (no request leaves the test).
vi.mock('@/services/replyTemplates.service', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  replyTemplatesService: {
    list: vi.fn().mockResolvedValue({ unavailable: false, templates: [] }),
    downloadAttachment: vi.fn(),
  },
}));
vi.mock('@/services/integrations.service', () => ({
  integrationsService: { getAll: svc.getAll },
}));
vi.mock('@/hooks/useAiConfigured', () => ({
  useAiConfigured: () => ({ aiConfigured: ai.configured, isLoading: false }),
}));
vi.mock('@/features/settings/hooks/useAiDraftsOff', () => ({
  useAiDraftsOff: () => ({ off: ai.draftsOff, resolved: true }),
  useRefreshAiDrafts: () => vi.fn(),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/components/shared/TranslateButton', () => ({
  TranslateButton: ({ label, disabled }: { label?: string; disabled?: boolean }) => (
    <button type="button" aria-label="Translate" disabled={disabled}>
      {label}
    </button>
  ),
}));
// The editor as a controlled textarea: what the agent types is the modal's content.
vi.mock('@/components/shared/RichTextEditor', () => ({
  default: forwardRef(
    (
      props: {
        content?: string;
        onChange?: (html: string) => void;
        placeholder?: string;
        editable?: boolean;
        onSubmit?: () => void;
        locked?: boolean;
      },
      ref
    ) => {
      useImperativeHandle(ref, () => ({ focus: () => undefined }));
      return (
        <textarea
          aria-label="Message"
          placeholder={props.placeholder}
          readOnly={props.editable === false || props.locked === true}
          // A non-editable RichTextEditor drops its formatting row (the field shrinks); locked does not.
          data-editable={String(props.editable !== false)}
          value={props.content ?? ''}
          onChange={(event) => props.onChange?.(event.target.value)}
          // ⌘⇧↵ / Ctrl+Shift+↵, as RichTextEditor's keydown handler does.
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key === 'Enter')
              props.onSubmit?.();
          }}
        />
      );
    }
  ),
}));

const { ComposeNewModal } = await import('../ComposeNewModal');

const renderModal = async () => {
  render(
    <MemoryRouter>
      <ComposeNewModal open onClose={vi.fn()} />
    </MemoryRouter>
  );
  await screen.findByLabelText('From');
};

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const aiDraft = () => screen.getByRole('button', { name: /AI draft/ });

beforeEach(() => {
  // A backend without the sendable-sources list (null) — the fallback; the From block overrides.
  svc.getComposeSources.mockResolvedValue(null);
  svc.getAll.mockResolvedValue({
    success: true,
    data: [{ id: 3, name: 'Support', type: 'email', enabled: true }],
  });
  svc.composeNew.mockResolvedValue({
    success: true,
    data: { conversationId: 9, messageEventId: 1 },
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  ai.configured = true;
  ai.draftsOff = false;
});

describe('Compose new — To', () => {
  it('several addresses, comma separated, are sent as a list', async () => {
    await renderModal();
    type('To', 'one@example.com, two@example.com');
    type('Subject', 'Hello');
    type('Message', '<p>Hi both</p>');
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));
    await waitFor(() => expect(svc.composeNew).toHaveBeenCalled());
    expect((svc.composeNew.mock.calls[0][0] as { to: string[] }).to).toEqual([
      'one@example.com',
      'two@example.com',
    ]);
  });
});

describe('Compose new — From lists each address of a source', () => {
  const MAIN = 'support@shop.example';
  const ALIAS = 'sales@shop.example';
  const sendMinimal = async () => {
    type('To', 'one@example.com');
    type('Subject', 'Hello');
    type('Message', '<p>Hi</p>');
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));
    await waitFor(() => expect(svc.composeNew).toHaveBeenCalled());
    return svc.composeNew.mock.calls[0][0] as { messageSourceId: number; fromAddress?: string };
  };

  it('two addresses: two options; the alias picked goes as fromAddress with its source', async () => {
    svc.getComposeSources.mockResolvedValue([
      { id: 3, name: 'Support', type: 'gmail', addresses: [MAIN, ALIAS] },
      { id: 4, name: 'Billing', type: 'email', addresses: [] },
    ]);
    await renderModal();
    expect(await listOptions(screen.getByLabelText('From'))).toEqual([
      `${MAIN} (Support)`,
      `${ALIAS} (Support)`,
      'Billing (email)',
    ]);
    await chooseOption(screen.getByLabelText('From'), `${ALIAS} (Support)`);
    const sent = await sendMinimal();
    expect(sent.messageSourceId).toBe(3);
    expect(sent.fromAddress).toBe(ALIAS);
  });

  it('an address whose local part holds a "|" is sent whole', async () => {
    svc.getComposeSources.mockResolvedValue([
      { id: 3, name: 'Support', type: 'gmail', addresses: [MAIN, 'ops|desk@shop.example'] },
    ]);
    await renderModal();
    await chooseOption(screen.getByLabelText('From'), 'ops|desk@shop.example (Support)');
    const sent = await sendMinimal();
    expect(sent.messageSourceId).toBe(3);
    expect(sent.fromAddress).toBe('ops|desk@shop.example');
  });

  it('the main address (preselected, or picked back) sends no fromAddress — as today', async () => {
    svc.getComposeSources.mockResolvedValue([
      { id: 3, name: 'Support', type: 'gmail', addresses: [MAIN, ALIAS] },
    ]);
    await renderModal();
    await chooseOption(screen.getByLabelText('From'), `${ALIAS} (Support)`);
    await chooseOption(screen.getByLabelText('From'), `${MAIN} (Support)`);
    const sent = await sendMinimal();
    expect(sent.messageSourceId).toBe(3);
    expect(sent.fromAddress).toBeUndefined();
  });

  it('an alias of one source never rides on another: a restored draft for source B sends B’s main', async () => {
    useAuthStore.setState({ selectedOrganizationId: 5, user: { id: 11 } } as never);
    svc.getComposeSources.mockResolvedValue([
      { id: 3, name: 'Support', type: 'gmail', addresses: [MAIN, ALIAS] },
      { id: 4, name: 'Billing', type: 'gmail', addresses: ['billing@shop.example'] },
    ]);
    const view = render(
      <MemoryRouter>
        <ComposeNewModal open onClose={vi.fn()} />
      </MemoryRouter>
    );
    await screen.findByLabelText('From');
    await chooseOption(screen.getByLabelText('From'), `${ALIAS} (Support)`);
    view.rerender(
      <MemoryRouter>
        <ComposeNewModal open={false} onClose={vi.fn()} />
      </MemoryRouter>
    );
    const key = unsentDraftKey(11, 5, 'compose-new');
    if (key)
      writeUnsentDraft(key, {
        messageSourceId: 4,
        to: 'one@example.com',
        cc: '',
        bcc: '',
        subject: 'Hello',
        content: '<p>Hi</p>',
        files: 0,
      });
    view.rerender(
      <MemoryRouter>
        <ComposeNewModal open onClose={vi.fn()} />
      </MemoryRouter>
    );
    expect(await screen.findByText('Restored your unsent message')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText('From').closest('[class*="control"]')?.textContent).toContain(
        'billing@shop.example'
      )
    );
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }));
    await waitFor(() => expect(svc.composeNew).toHaveBeenCalled());
    const sent = svc.composeNew.mock.calls[0][0] as {
      messageSourceId: number;
      fromAddress?: string;
    };
    expect(sent.messageSourceId).toBe(4);
    expect(sent.fromAddress).toBeUndefined();
    window.localStorage.clear();
    useAuthStore.setState({ selectedOrganizationId: null, user: null } as never);
  });

  it('a backend without `addresses`: one option per source, as today, and no fromAddress', async () => {
    svc.getComposeSources.mockResolvedValue([{ id: 3, name: 'Support', type: 'gmail' }]);
    await renderModal();
    expect(await listOptions(screen.getByLabelText('From'))).toEqual(['Support (gmail)']);
    const sent = await sendMinimal();
    expect(sent.messageSourceId).toBe(3);
    expect(sent.fromAddress).toBeUndefined();
  });
});

describe('Compose new — AI draft', () => {
  it('is disabled while the message is empty, and the editor says how it works', async () => {
    await renderModal();
    expect(aiDraft()).toBeInactive();
    expect(screen.getByLabelText('Message')).toHaveAttribute(
      'placeholder',
      expect.stringContaining('press AI draft')
    );
    type('Message', '<p>invoice 12 paid, thanks</p>');
    expect(aiDraft()).not.toBeInactive();
  });

  it('rewrites what was typed in place, and Undo brings it back', async () => {
    svc.composePolish.mockResolvedValue({ success: true, data: { text: 'Invoice 12 is paid.' } });
    await renderModal();
    type('Message', '<p>invoice 12 paid</p>');
    fireEvent.click(aiDraft());
    await waitFor(() =>
      expect(screen.getByLabelText('Message')).toHaveValue('<p>Invoice 12 is paid.</p>')
    );
    expect(svc.composePolish).toHaveBeenCalledWith('<p>invoice 12 paid</p>');
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    expect(screen.getByLabelText('Message')).toHaveValue('<p>invoice 12 paid</p>');
  });

  it('🔴 a backend without the route (404): the button STAYS, says why, and can be pressed again', async () => {
    svc.composePolish.mockRejectedValueOnce({ response: { status: 404 } });
    await renderModal();
    type('Message', '<p>hello</p>');
    fireEvent.click(aiDraft());
    // The note line is always present (empty): wait for its TEXT, not for the element.
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('isn’t available on this server yet')
    );
    // A state, not a failure: grey, not red.
    expect(screen.getByRole('alert')).toHaveClass('text-muted-foreground');
    expect(aiDraft()).not.toBeInactive();
    expect(screen.getByLabelText('Message')).toHaveValue('<p>hello</p>');
    // Once the backend has the route, the same button works.
    svc.composePolish.mockResolvedValueOnce({ success: true, data: { text: 'Hello.' } });
    fireEvent.click(aiDraft());
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue('<p>Hello.</p>'));
  });

  it('after a draft: edit it by hand, press again — the edited text is rewritten; Undo is still the original', async () => {
    svc.composePolish
      .mockResolvedValueOnce({ success: true, data: { text: 'Invoice 12 is paid.' } })
      .mockResolvedValueOnce({
        success: true,
        data: { text: 'Invoice 12 is paid. Receipt attached.' },
      });
    await renderModal();
    type('Message', '<p>invoice 12 paid</p>');
    fireEvent.click(aiDraft());
    await waitFor(() =>
      expect(screen.getByLabelText('Message')).toHaveValue('<p>Invoice 12 is paid.</p>')
    );
    type('Message', '<p>Invoice 12 is paid. receipt attached</p>');
    expect(aiDraft()).not.toBeInactive();
    fireEvent.click(aiDraft());
    await waitFor(() =>
      expect(screen.getByLabelText('Message')).toHaveValue(
        '<p>Invoice 12 is paid. Receipt attached.</p>'
      )
    );
    expect(svc.composePolish).toHaveBeenLastCalledWith(
      '<p>Invoice 12 is paid. receipt attached</p>'
    );
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    expect(screen.getByLabelText('Message')).toHaveValue('<p>invoice 12 paid</p>');
  });

  it('AI drafts off: no button, and the placeholder does not mention it', async () => {
    ai.draftsOff = true;
    await renderModal();
    expect(screen.queryByRole('button', { name: /AI draft/ })).toBeNull();
    expect(screen.getByLabelText('Message')).toHaveAttribute('placeholder', 'Write your message…');
  });
});

describe('Compose new — Translate', () => {
  it('the reply-box layout: Attach, AI draft, Translate and SEND in one tool row of the framed field', async () => {
    await renderModal();
    const tools = screen.getByTestId('compose-tools');
    expect(screen.getByTestId('compose-field')).toContainElement(tools);
    expect(tools).toContainElement(screen.getByRole('button', { name: /Attach/ }));
    expect(tools).toContainElement(aiDraft());
    expect(tools).toContainElement(screen.getByRole('button', { name: 'Translate' }));
    expect(tools).toContainElement(screen.getByRole('button', { name: /^send$/i }));
    expect(screen.getByRole('button', { name: 'Translate' })).toHaveTextContent('Translate');
  });

  it('🔴 no jumping: Undo keeps its slot while there is nothing to undo', async () => {
    let land: (value: unknown) => void = () => undefined;
    svc.composePolish.mockReturnValue(new Promise((resolve) => (land = resolve)));
    await renderModal();
    const tools = screen.getByTestId('compose-tools');
    const before = tools.querySelectorAll('button').length;
    // The slot is there, hidden from assistive tech and the tab order, before any draft…
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    type('Message', '<p>hello</p>');
    fireEvent.click(aiDraft());
    // The label does not change WHILE drafting (it used to become "Loading…").
    await waitFor(() => expect(aiDraft()).toHaveAttribute('aria-busy', 'true'));
    expect(aiDraft()).toHaveTextContent('AI draft');
    land({ success: true, data: { text: 'Hello.' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).not.toBeInactive());
    // …and taking a draft adds no element to the row, so nothing beside it moves.
    expect(tools.querySelectorAll('button').length).toBe(before);
    // Undo renders in its slot right after Translate, not inline beside AI draft.
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo.parentElement?.previousElementSibling).toBe(
      screen.getByRole('button', { name: 'Translate' })
    );
  });
});

describe('Compose new — From', () => {
  it('lists only the sources this agent may send from', async () => {
    svc.getComposeSources.mockResolvedValue([{ id: 4, name: 'Billing', type: 'gmail' }]);
    await renderModal();
    expect(await screen.findByText('Billing (gmail)')).toBeInTheDocument();
    expect(svc.getAll).not.toHaveBeenCalled();
  });

  it('an older backend (null): every enabled email source, disabled and non-email ones left out', async () => {
    svc.getAll.mockResolvedValue({
      success: true,
      data: [
        { id: 3, name: 'Support', type: 'email', enabled: true },
        { id: 5, name: 'Old box', type: 'email', enabled: false },
        { id: 6, name: 'Chat', type: 'telegram', enabled: true },
      ],
    });
    await renderModal();
    expect(await screen.findByText('Support (email)')).toBeInTheDocument();
    expect(screen.queryByText('Old box (email)')).toBeNull();
    expect(svc.getAll).toHaveBeenCalled();
  });

  it('nothing to send from: says why, and Send stays off', async () => {
    svc.getComposeSources.mockResolvedValue([]);
    render(
      <MemoryRouter>
        <ComposeNewModal open onClose={vi.fn()} />
      </MemoryRouter>
    );
    expect(await screen.findByText(/No email source you can send from/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^send$/i })).toBeInactive();
  });
});

describe('Compose new — an AI draft in flight', () => {
  it('🔴 closing mid-draft and reopening leaves the editor editable (busy flag cleared)', async () => {
    svc.composePolish.mockReturnValue(new Promise(() => undefined)); // never lands
    const { rerender } = render(
      <MemoryRouter>
        <ComposeNewModal open onClose={vi.fn()} />
      </MemoryRouter>
    );
    await screen.findByLabelText('From');
    type('Message', '<p>hello</p>');
    fireEvent.click(aiDraft());
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveAttribute('readonly'));
    rerender(
      <MemoryRouter>
        <ComposeNewModal open={false} onClose={vi.fn()} />
      </MemoryRouter>
    );
    rerender(
      <MemoryRouter>
        <ComposeNewModal open onClose={vi.fn()} />
      </MemoryRouter>
    );
    expect(screen.getByLabelText('Message')).not.toHaveAttribute('readonly');
  });

  it('Translate is held while the draft is being written', async () => {
    svc.composePolish.mockReturnValue(new Promise(() => undefined));
    await renderModal();
    expect(screen.getByRole('button', { name: 'Translate' })).not.toBeInactive();
    type('Message', '<p>hello</p>');
    fireEvent.click(aiDraft());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Translate' })).toBeInactive());
  });
});

describe('Compose new — the field keeps its size while drafting', () => {
  it('🔴 the editor is LOCKED, never made non-editable (that dropped its formatting row and the tools jumped)', async () => {
    svc.composePolish.mockReturnValue(new Promise(() => undefined));
    await renderModal();
    type('Message', '<p>hello</p>');
    fireEvent.click(aiDraft());
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveAttribute('readonly'));
    expect(screen.getByLabelText('Message')).toHaveAttribute('data-editable', 'true');
  });
});

describe('Compose new — ⌘⇧↵ / Ctrl+Shift+↵', () => {
  const fill = () => {
    type('To', 'one@example.com');
    type('Subject', 'Hello');
    type('Message', '<p>Hi</p>');
  };
  const pressSend = () =>
    fireEvent.keyDown(screen.getByLabelText('Message'), {
      key: 'Enter',
      ctrlKey: true,
      shiftKey: true,
    });

  it('sends from the editor', async () => {
    await renderModal();
    fill();
    pressSend();
    await waitFor(() => expect(svc.composeNew).toHaveBeenCalledTimes(1));
  });

  it('does nothing while an AI draft is being written', async () => {
    svc.composePolish.mockReturnValue(new Promise(() => undefined));
    await renderModal();
    fill();
    fireEvent.click(aiDraft());
    await waitFor(() => expect(aiDraft()).toHaveAttribute('aria-busy', 'true'));
    pressSend();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(svc.composeNew).not.toHaveBeenCalled();
  });

  it('a real failure stays red', async () => {
    svc.composePolish.mockRejectedValue({ response: { status: 500, data: { error: 'boom' } } });
    await renderModal();
    type('Message', '<p>hello</p>');
    fireEvent.click(aiDraft());
    await waitFor(() => expect(screen.getByRole('alert')).not.toBeEmptyDOMElement());
    expect(screen.getByRole('alert')).toHaveClass('text-destructive');
  });
});
