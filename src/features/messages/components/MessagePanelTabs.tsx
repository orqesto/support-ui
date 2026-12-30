import { useState, useCallback, type ReactNode } from 'react';
import { type AddOutcome, useLookupsTab, hasLookupEmailIdentity } from '@/features/custom-api';
import { StickyNote, Pencil, Trash2 } from 'lucide-react';
import { LeadQualificationPanel } from './LeadQualificationPanel';
import { Button } from '@/components/ui/Button';
import { ConflictTabPanel } from './ConflictTabPanel';
import { MessageAttachments, type Attachment } from './MessageAttachments';
import { MessageKBReferences } from './MessageKBReferences';
import { AiTabPanel, type KBAttachment } from './AiTabPanel';
import { CustomerSenderBlock, ConversationFacts } from './CustomerTabPanels';
import { LookupsTabPanel } from './LookupsTabPanel';
import {
  messageService,
  type MessageNote,
  type MessageActivityEntry,
} from '@/services/message.service';
import { buildTimeline, ACTIVITY_DOT } from './messageActivityTimeline';
import {
  ContactProfileDetails,
  useContactProfile,
  ContactFactRows,
  useCustomerNotesMark,
} from '@/features/contacts';
import type { LeadQualificationFieldConfig } from '@/services/organization.service';

import type { Message, MessageEvent } from '@/types';
import { holdNoteLabel, holdReasonClearable, isHoldNote } from '@/lib/holdNote';
import { logger } from '@/lib/logger';
import { noteFromEditor, noteToEditor } from '@/lib/noteText';
import { contactLookupKey } from '@/lib/messageHelpers';
import RichTextEditor from '@/components/shared/LazyRichTextEditor';
import type { RichTextEditorHandle } from '@/components/shared/RichTextEditor';
import { NoteContent } from '@/components/shared/NoteContent';
import { ClearHoldReasonAction } from '@/components/shared/ClearHoldReasonAction';
import { LABEL, PHONE_CONTACT, relativeTime, type PanelTab } from './messageDetailConstants';
import { useTabBadges } from './useTabBadges';
import { TabBadge } from './TabBadge';
import { STRIP_FADE, useStripFade } from './useStripFade';
import { useLeadsHidden } from '@/features/messages/hooks/useLeadsHidden';
import { useRerouteNames } from '@/features/messages/hooks/useRerouteNames';
import { isNoEmailVisitor } from '@/lib/visitorEmail';

type LeadState = Parameters<typeof LeadQualificationPanel>[0]['leadState'];

/**
 * One tab of the strip (v4 `.stabs button` / `.railtabs button`): sentence case, 12.5px / 500, the
 * body face — not the uppercase LABEL style. `flex-shrink-0 grow basis-auto` is `flex: 1 0 auto`:
 * share the spare width, never shrink below the label.
 * `min-w-[2.75rem]` (44px, a full tap target), not 4.5rem (2026-10-15): at 72px each, "AI" and "KB"
 * took Customer's width and the nine tabs needed ~657px, so Conflict was cut off in a ~650px rail.
 * `flex-shrink-0` alone is what stops the squeeze.
 */
const TAB_BASE =
  'flex-shrink-0 grow basis-auto min-w-[2.75rem] justify-center items-center gap-[5px] px-[9px] h-[37px] rounded-none hover:bg-transparent font-sans text-[12.5px] font-medium normal-case tracking-normal whitespace-nowrap border-b-2 transition-colors max-sm:h-11 max-sm:px-[11px] max-sm:text-[13.5px]';

/*
  v4 mobile (M4): the rail on a phone. The wrapper has no box (`contents`) so the strip's parent is
  the detail's whole column, and the strip can stick under the 52px header row for the length of
  the page. The panel below it stops being its own scroller — the document scrolls on a phone.
*/
const PHONE_RAIL = 'max-sm:contents';
const PHONE_STRIP =
  'max-sm:sticky max-sm:top-[calc(var(--md-sticky-top,0px)+52px)] max-sm:z-[5] max-sm:mt-3.5 max-sm:border-t';
const PHONE_PANEL = 'max-sm:flex-none max-sm:overflow-visible max-sm:overflow-x-clip';
// ─── Props ────────────────────────────────────────────────────────────────────

export type MessagePanelTabsProps = {
  message: Message;
  tab: PanelTab;
  setTab: (t: PanelTab) => void;
  panelOpen: boolean;
  /** 'sidebar' = full page's right column (v3): no Thread tab, wrapping tabs, always open. */
  variant?: 'rail' | 'sidebar';
  setPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
  notes: MessageNote[];
  onNoteUpdated: (noteId: number, content: string) => void;
  onNoteDeleted: (noteId: number) => void;
  /** Re-read the thread's notes (after an admin clears a hold note's reason). */
  onNotesChanged?: () => void;
  noteActivityLog: { label: string; who: string; time: string }[];
  messageActivity: MessageActivityEntry[];
  sortedThread: MessageEvent[];
  /** The stored AI draft is not offered (MessageDetail: the thread's storedDraftFreshness). */
  storedDraftHidden?: boolean;
  /** Not known yet (the thread's events not read): the KB tab reports no count meanwhile. */
  storedDraftPending?: boolean;
  threadRefreshKey: number;
  highlightAttachmentId?: number | null;
  attachments?: Attachment[];
  currentUserId: number | null;
  leadState: LeadState | null;
  setLeadState: React.Dispatch<React.SetStateAction<LeadState | null>>;
  leadFieldDefs: LeadQualificationFieldConfig[];
  /** Absent where there is no composer to put an answer into (see AiTabPanel). */
  onGhostClick?: (answer: string, source: string, attachments?: KBAttachment[]) => void;
  /**
   * L2 P4: a custom-API record joins the agent's note for the AI draft. Returns false when the
   * note is full, so the control says so rather than the fact quietly not arriving.
   */
  onUseInReply?: (note: string) => AddOutcome;
  onOptionSelect?: (
    answer: string,
    label: string,
    type: 'lead' | 'documentation' | 'similar'
  ) => void;
  onOptionsLoaded?: (total: number) => void;
  onAiLoadingChange?: (loading: boolean) => void;
  setComposerMode: React.Dispatch<React.SetStateAction<'reply' | 'note'>>;
  noteEditorRef: React.RefObject<RichTextEditorHandle>;
  onCheckContradiction?: () => Promise<void>;
  /**
   * "Not a contradiction" (POST …/contradiction/dismiss). Resolves true on success; the caller
   * reports failures. Absent ⇒ no Dismiss button.
   */
  onDismissContradiction?: () => Promise<boolean>;
  /** Refetch the list/thread after a contact change that shows on cards (labels). */
  onRefresh?: () => void;
};

// ─── Component ────────────────────────────────────────────────────────────────

export function MessagePanelTabs({
  message,
  tab,
  setTab,
  panelOpen: panelOpenProp,
  variant = 'rail',
  setPanelOpen,
  notes,
  onNoteUpdated,
  onNotesChanged,
  onNoteDeleted,
  noteActivityLog,
  messageActivity,
  sortedThread,
  storedDraftHidden = false,
  storedDraftPending = false,
  threadRefreshKey,
  highlightAttachmentId,
  attachments,
  currentUserId,
  leadState,
  setLeadState,
  leadFieldDefs,
  onGhostClick,
  onUseInReply,
  onOptionSelect,
  onOptionsLoaded,
  onAiLoadingChange,
  setComposerMode,
  noteEditorRef,
  onCheckContradiction,
  onDismissContradiction,
  onRefresh,
}: MessagePanelTabsProps) {
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [editNoteContent, setEditNoteContent] = useState('');
  const [deletingNoteId, setDeletingNoteId] = useState<number | null>(null);
  // Lead UI only where lead qualification can run (`configured === false` ⇒ hidden).
  const leadsHidden = useLeadsHidden();
  const rerouteNames = useRerouteNames(
    messageActivity.some((entry) => entry.action === 'message.ai_reroute')
  );
  const showLead = !!message.isLead && !leadsHidden;
  // The KB badge, and the options callback handed to AiTabPanel (memoised in the hook so its
  // identity stays stable — see AiTabPanel's fetch effect).
  const { kbBadge, kbSuggested, handleOptionsLoaded, onReferenced } = useTabBadges(
    message.id,
    onOptionsLoaded
  );
  const lookups = useLookupsTab('thread');
  /**
   * The Lookups badge (owner, 2026-10-15): how many lookups FOUND something, reported by the panel.
   * It was the number of lookups a press COULD run, which read as "5 results" before any press.
   * The panel reports 0 when its results go (a new thread, or the tab closing).
   */
  const [lookupsFound, setLookupsFound] = useState(0);

  // Full contact profile for the CUSTOMER tab — the same editable component
  // (assigned manager, labels, channel profiles, linked contacts, notes) used by
  // the standalone Contact drawer, via the shared hook. Resolved by the
  // requester's email; sender may be "Name <email>". Loaded lazily on tab open.
  // The same address the sender block shows (parseSender), so the two never disagree.
  // A website visitor who left no email has no contact of their own: the stored placeholder is
  // shared by every such visitor, so no profile is read for it.
  const contactEmail = isNoEmailVisitor(message.sender) ? '' : contactLookupKey(message.sender);
  // ⛔ D17: the profile loads for ANY resolvable sender, not only an email one. The old
  // `contactEmail.includes('@')` gate meant a Telegram or WhatsApp customer had NO contact profile
  // in the thread at all — a pre-existing bug, not a custom-API detail. Still keyed on the sender
  // we have; a customer with no email simply gets no identity-keyed lookup (D30), and the panel
  // says so rather than showing an empty result that reads like a failure.
  const contactEnabled = tab === 'customer' && contactEmail.length > 0;
  const hasEmailIdentity = hasLookupEmailIdentity(contactEmail);
  const contactProfile = useContactProfile(contactEmail, {
    enabled: contactEnabled,
    onChanged: onRefresh,
  });
  // The customer's notes, marked on the Customer tab label from any tab.
  const customerNotes = useCustomerNotesMark(contactEmail, contactProfile.contact?.notes);
  const { stripRef, stripFades, updateStripFade } = useStripFade(
    `${showLead ? 1 : 0}|${kbBadge}|${lookups.available ? lookups.label : ''}|${lookupsFound}|${notes.length}|${attachments?.length ?? 0}|${customerNotes.count}`
  );

  const handleEditNote = useCallback(
    async (noteId: number) => {
      if (!editNoteContent || editNoteContent === '<p></p>') return;
      try {
        // A thread note is plain text (noteText.ts): the editor's HTML is saved as its text, as
        // the composer's note is — saved as HTML it showed as "<p>…</p>" (review of #902).
        const text = noteFromEditor(editNoteContent);
        const res = await messageService.updateNote(message.id, noteId, text);
        if (res.success) {
          onNoteUpdated(noteId, text);
          setEditingNoteId(null);
          setEditNoteContent('');
        }
      } catch (err) {
        logger.error('Failed to update note:', err);
      }
    },
    [message.id, editNoteContent, onNoteUpdated]
  );

  const handleDeleteNote = useCallback(
    async (noteId: number) => {
      try {
        setDeletingNoteId(noteId);
        const res = await messageService.deleteNote(message.id, noteId);
        if (res.success) {
          onNoteDeleted(noteId);
        }
      } catch (err) {
        logger.error('Failed to delete note:', err);
      } finally {
        setDeletingNoteId(null);
      }
    },
    [message.id, onNoteDeleted]
  );

  const enrichment = message.metadata?.enrichment as
    | { detectedCategory?: string; routingAttributes?: { lang?: string } }
    | undefined;

  const sidebar = variant === 'sidebar';
  const panelOpen = sidebar || panelOpenProp;

  return (
    <div
      data-testid="panel-tabs-root"
      className={`flex flex-col ${sidebar ? '' : `border-b border-border ${PHONE_RAIL}`} ${panelOpen ? 'flex-1 min-h-0' : 'flex-shrink-0'}`}
    >
      {/* Tab bar — v4 `.stabs` / `.railtabs`: ONE sentence-case row in both variants (v4's
          single row, not v3's five-per-row wrap: the tabs keep one order and one place). Each tab is `flex: 1 0
          auto` — it shares the width when there is room and never shrinks below its label, so
          when the row does not fit it scrolls sideways instead of squeezing (nine tabs once
          squeezed to 27px on a 420px screen). The right edge fades while there is more to
          scroll to, so the cut-off tab reads as "more this way", not as a clipped label. */}
      <div
        ref={stripRef}
        // Read by the phone scroll (usePhoneDetailScroll): where the strip sticks.
        data-panel-strip={sidebar ? undefined : ''}
        onScroll={updateStripFade}
        className={`flex flex-nowrap w-full px-2 border-b border-border bg-card overflow-x-auto panel-tabs-scroll ${
          sidebar ? '' : PHONE_STRIP
        } ${stripFades ? STRIP_FADE : ''}`}
        data-fade={stripFades ? 'true' : 'false'}
      >
        {/* Thread tab — active when panel is closed. Not in the sidebar: the thread is beside it. */}
        <Button
          variant="ghost"
          onClick={() => {
            setPanelOpen(false);
            setComposerMode('reply');
          }}
          className={`${sidebar ? 'hidden' : 'flex'} ${TAB_BASE} ${
            !panelOpen
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Thread
        </Button>

        {(
          [
            { id: 'ai', label: 'AI', badge: 0 },
            { id: 'customer', label: 'Customer', badge: 0, mark: customerNotes.mark },
            ...(lookups.available
              ? [
                  {
                    id: 'lookups',
                    label: lookups.label,
                    badge: lookupsFound,
                  },
                ]
              : []),
            { id: 'kb', label: 'KB', badge: kbBadge },
            {
              id: 'attachments',
              label: 'Files',
              badge: attachments?.filter((att) => !att.signature).length ?? 0,
            },
            { id: 'activity', label: 'Activity', badge: 0 },
            // Hold notes are listed but not counted (owner, 2026-11-09): they record an event.
            {
              id: 'notes',
              label: 'Notes',
              badge: notes.filter((note) => !isHoldNote(note)).length,
            },
            { id: 'contradiction', label: 'Conflict', badge: 0 },
            ...(showLead ? [{ id: 'lead', label: 'Lead', badge: 0 }] : []),
          ] as { id: typeof tab; label: string; badge: number; mark?: ReactNode }[]
        ).map(({ id, label, badge, mark }) => (
          <Button
            key={id}
            variant="ghost"
            onClick={() => {
              if (!sidebar && panelOpen && tab === id) {
                setPanelOpen(false);
                setComposerMode('reply');
              } else {
                setTab(id);
                setPanelOpen(true);
                // Sidebar tabs never switch the composer: they sit beside a draft, and flipping a
                // half-written internal note to Reply put it one ⌘⇧↵ from the customer.
                if (!sidebar) setComposerMode(id === 'notes' ? 'note' : 'reply');
              }
            }}
            className={`flex ${TAB_BASE} ${
              tab === id && panelOpen
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
            {mark}
            <TabBadge count={badge} active={tab === id && panelOpen} />
          </Button>
        ))}
      </div>

      {/* Tab content */}
      <div
        data-panel-content={sidebar ? undefined : ''}
        className={`${panelOpen ? `flex-1 min-h-0 overflow-y-auto bg-raised ${sidebar ? '' : PHONE_PANEL}` : 'hidden'}`}
      >
        <div className="px-3.5 py-3 text-[12.5px] text-foreground max-sm:px-4 max-sm:py-4">
          {/* AI Tab */}
          {tab === 'ai' && (
            <div className="space-y-2">
              <AiTabPanel
                message={message}
                hideStoredDraft={storedDraftHidden}
                onGhostClick={onGhostClick}
                section="analysis"
              />
            </div>
          )}

          {/* Customer Tab */}
          {tab === 'customer' && (
            <div className={`space-y-2 ${PHONE_CONTACT}`}>
              {/* v4: sender, conversation facts, contact profile. The thread's tickets and
                  merges moved to the header's Related chip (MessageDetailHeader). */}
              <CustomerSenderBlock message={message} />
              <ConversationFacts message={message} sortedThread={sortedThread} />

              {/* Full contact profile — assigned manager, labels, channel
                  profiles, linked contacts and contact-level notes (shared with
                  the standalone Contact drawer). Distinct from the conversation
                  NOTES tab. */}
              <div className="pt-1">
                <div className="flex gap-2 items-center mb-3">
                  <span className={`${LABEL} text-muted-foreground`}>CONTACT</span>
                  <div className="flex-1 h-px bg-border" />
                </div>
                {contactProfile.contact && <ContactFactRows contact={contactProfile.contact} />}
                {contactProfile.loading ? (
                  <p className="text-[11px] text-muted-foreground">Loading…</p>
                ) : contactProfile.contact ? (
                  <ContactProfileDetails
                    contact={contactProfile.contact}
                    users={contactProfile.users}
                    availableLabels={contactProfile.availableLabels}
                    showLabelPicker={contactProfile.showLabelPicker}
                    setShowLabelPicker={contactProfile.setShowLabelPicker}
                    onAssign={contactProfile.handleAssign}
                    onAddLabel={contactProfile.handleAddLabel}
                    onRemoveLabel={contactProfile.handleRemoveLabel}
                    onCreateLabel={contactProfile.handleCreateLabel}
                    creatingLabel={contactProfile.creatingLabel}
                    noteInput={contactProfile.noteInput}
                    setNoteInput={contactProfile.setNoteInput}
                    addingNote={contactProfile.addingNote}
                    onAddNote={contactProfile.handleAddNote}
                    onDeleteNote={contactProfile.handleDeleteNote}
                    profileTypeInput={contactProfile.profileTypeInput}
                    setProfileTypeInput={contactProfile.setProfileTypeInput}
                    profileValueInput={contactProfile.profileValueInput}
                    setProfileValueInput={contactProfile.setProfileValueInput}
                    profileLabelInput={contactProfile.profileLabelInput}
                    setProfileLabelInput={contactProfile.setProfileLabelInput}
                    showProfileForm={contactProfile.showProfileForm}
                    setShowProfileForm={contactProfile.setShowProfileForm}
                    addingProfile={contactProfile.addingProfile}
                    onAddProfile={contactProfile.handleAddProfile}
                    onDeleteProfile={contactProfile.handleDeleteProfile}
                    linkEmailInput={contactProfile.linkEmailInput}
                    setLinkEmailInput={contactProfile.setLinkEmailInput}
                    linkingEmail={contactProfile.linkingEmail}
                    onLinkEmail={contactProfile.handleLinkEmail}
                    onUnlink={contactProfile.handleUnlink}
                  />
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    No contact record for this sender.
                  </p>
                )}
              </div>
            </div>
          )}

          {tab === 'lookups' && (
            <LookupsTabPanel
              message={message}
              hasEmailIdentity={hasEmailIdentity}
              onUseInReply={onUseInReply}
              customerEmail={contactEmail}
              onFoundChange={setLookupsFound}
            />
          )}

          {/* Attachments Tab */}
          {tab === 'attachments' && (
            <MessageAttachments
              message={message}
              sortedThread={sortedThread}
              refreshKey={threadRefreshKey}
              highlightId={highlightAttachmentId}
              preloadedAttachments={attachments}
            />
          )}

          {tab === 'contradiction' && (
            <ConflictTabPanel
              message={message}
              onCheckContradiction={onCheckContradiction}
              onDismissContradiction={onDismissContradiction}
            />
          )}

          {/* KB Tab — always mounted so similar-results are fetched once and never re-generated */}
          <div className={tab === 'kb' ? 'space-y-2' : 'hidden'}>
            <AiTabPanel
              message={message}
              hideStoredDraft={storedDraftHidden}
              storedDraftPending={storedDraftPending}
              onGhostClick={onGhostClick}
              onOptionSelect={onOptionSelect}
              onOptionsLoaded={handleOptionsLoaded}
              onLoadingChange={onAiLoadingChange}
              section="suggested"
            />
            <MessageKBReferences messageId={message.id} onCountChange={onReferenced} />
            {kbSuggested === 0 && (
              <p className="text-[11px] text-muted-foreground text-center py-3">
                No suggestions found — use the KB button to search manually.
              </p>
            )}
          </div>

          {/* Activity Tab */}
          {tab === 'activity' && (
            // v4 `.actlist`: a 7px dot coloured by what happened (ACTIVITY_DOT), when, then words.
            <ul className="flex flex-col text-[12.5px]" data-testid="activity-list">
              {buildTimeline(messageActivity, notes, noteActivityLog, rerouteNames).map((item) => (
                <li
                  key={`${item.time}-${item.label}-${item.who}`}
                  data-kind={item.kind}
                  className="flex gap-2 items-start py-[7px] border-b border-hair last:border-0"
                >
                  <span
                    aria-hidden
                    className={`w-[7px] h-[7px] rounded-full mt-[5px] flex-shrink-0 ${ACTIVITY_DOT[item.kind]}`}
                  />
                  <span className="font-mono text-[11px] text-muted-foreground w-14 flex-shrink-0 [font-variant-numeric:tabular-nums]">
                    {relativeTime(item.time)}
                  </span>
                  <span className="flex-1 min-w-0 break-words [overflow-wrap:anywhere]">
                    {item.who} · {item.label}
                  </span>
                </li>
              ))}
              {messageActivity.length === 0 &&
                noteActivityLog.length === 0 &&
                notes.length === 0 && (
                  <li className="text-[11px] text-muted-foreground text-center py-4">
                    No activity yet
                  </li>
                )}
            </ul>
          )}

          {/* Notes Tab */}
          {tab === 'notes' && (
            <div className="space-y-2">
              {notes.length === 0 && (
                <p className="text-[11px] text-muted-foreground text-center py-4">
                  No internal notes yet.
                </p>
              )}
              {notes.map((note) => {
                const isOwner = currentUserId !== null && currentUserId === note.userId;
                const isEditing = editingNoteId === note.id;
                const isDeleting = deletingNoteId === note.id;
                // A hold note records an event (the thread went on or came off hold): violet,
                // and never edited or deleted.
                const hold = isHoldNote(note);
                const who = note.user
                  ? `${note.user.firstName}${note.user.lastName ? ' ' + note.user.lastName : ''}`
                  : note.authorName;
                return (
                  <div
                    key={note.id}
                    className={`px-3 py-2.5 rounded-[9px] border border-l-[3px] ${
                      hold
                        ? 'bg-pending-muted border-pending-line border-l-pending'
                        : 'bg-card border-border border-l-note-line'
                    }`}
                  >
                    <div className="flex justify-between items-center mb-1">
                      <span
                        className={`text-[10px] font-medium ${hold ? 'text-pending' : 'text-warning'}`}
                      >
                        {hold && <>{holdNoteLabel(note)} · </>}
                        {who} · {relativeTime(note.createdAt)}
                      </span>
                      {onNotesChanged && holdReasonClearable(note) && (
                        <ClearHoldReasonAction
                          conversationId={message.id}
                          note={note}
                          onCleared={onNotesChanged}
                        />
                      )}
                      {isOwner && !isEditing && !hold && (
                        <div className="flex gap-1 items-center">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Edit note"
                            onClick={() => {
                              setEditingNoteId(note.id);
                              setEditNoteContent(noteToEditor(note, 'thread'));
                            }}
                            className="p-0 w-auto h-auto text-note hover:text-note max-sm:min-w-10 max-sm:min-h-10"
                          >
                            <Pencil className="w-2.5 h-2.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Delete note"
                            onClick={() => void handleDeleteNote(note.id)}
                            disabled={isDeleting}
                            className="p-0 w-auto h-auto text-note hover:text-destructive data-[inactive]:opacity-40 max-sm:min-w-10 max-sm:min-h-10"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                    {isEditing ? (
                      <div className="space-y-1">
                        <div className="rounded border border-warning-line">
                          <RichTextEditor
                            content={editNoteContent}
                            onChange={setEditNoteContent}
                            placeholder="Edit note…"
                            minHeight="52px"
                            initiallyHidden={false}
                            className="rounded-none border-0 shadow-none"
                          />
                        </div>
                        <div className="flex gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleEditNote(note.id)}
                            className="p-0 h-auto text-[10px] text-muted-foreground hover:text-foreground"
                          >
                            Save
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingNoteId(null);
                              setEditNoteContent('');
                            }}
                            className="p-0 h-auto text-[10px] text-muted-foreground"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <NoteContent
                        note={note}
                        origin="thread"
                        className="text-[11px] leading-snug prose prose-sm max-w-none dark:prose-invert"
                      />
                    )}
                  </div>
                );
              })}
              <Button
                variant="ghost"
                onClick={() => {
                  setComposerMode('note');
                  setTimeout(() => noteEditorRef.current?.focus(), 50);
                }}
                className="mt-2.5 w-full flex items-center justify-center gap-[7px] px-3 h-9 max-sm:h-11 max-sm:text-[14px] rounded-[9px] border border-dashed border-note-line font-sans text-[12.5px] text-note hover:bg-note-muted transition-colors"
              >
                <StickyNote className="w-3 h-3" />
                Add a note via the composer
              </Button>
            </div>
          )}

          {/* Lead Tab */}
          {tab === 'lead' && showLead && (
            <div>
              {leadState ? (
                <LeadQualificationPanel
                  messageId={message.id}
                  leadState={leadState}
                  fieldDefs={leadFieldDefs}
                  enrichment={enrichment}
                  onLeadStateUpdate={setLeadState}
                />
              ) : (
                <div className="p-3 rounded border border-ai-line/20 bg-ai/5">
                  <p className="text-[11px] font-medium text-ai">Lead Qualification</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    No qualification data yet. Collected as AI engages with this lead.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
