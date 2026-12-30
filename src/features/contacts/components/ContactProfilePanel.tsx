import { useEffect, useMemo, useRef, useState } from 'react';
import { Settings2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ContactAvatar } from '@/features/contacts/components/ContactAvatar';
import {
  ContactProfileActivity,
  type ActivityItem,
} from '@/features/contacts/components/ContactProfileActivity';
import { ContactProfileDetails } from '@/features/contacts/components/ContactProfileDetails';
import { CONTACT_NOTES_ATTR } from '@/features/contacts/components/ContactNotesIndicator';
import { CustomApiLookupPanel, useLookupsTab } from '@/features/custom-api';
import { useContactProfile } from '@/features/contacts/hooks/useContactProfile';
import { avatarColor, formatAge, safeCssColor } from '@/lib/utils';
import { getInitials } from '@/lib/initials';
import { customerSince } from './contactFacts';
import { tintedChip } from '@/lib/userColor';
import { ticketDisplayId } from '@/lib/ticketReference';
import { useCurrentOrgCode } from '@/hooks/useCurrentOrgCode';
import { emailLabel, senderLabel } from '@/lib/visitorEmail';

type ContactProfilePanelProps = {
  email: string;
  onClose: () => void;
  /** Called after a change that also shows on inbox/kanban cards (e.g. labels). */
  onChanged?: () => void;
  /** Open on this section: `notes` = the Details tab, scrolled to the notes. */
  initialSection?: 'notes';
};

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex-1 min-w-0">
      <p className="font-display text-[10px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
        {label}
      </p>
      <div className="mt-0.5 text-[13px] font-semibold truncate text-foreground">{children}</div>
    </div>
  );
}

export function ContactProfilePanel({
  email,
  onClose,
  onChanged,
  initialSection,
}: ContactProfilePanelProps) {
  const navigate = useNavigate();
  const orgCode = useCurrentOrgCode();
  const lookups = useLookupsTab('contact');
  const [tab, setTab] = useState<'activity' | 'details' | 'lookups'>(
    initialSection === 'notes' ? 'details' : 'activity'
  );
  // The last lookup can go away while the drawer sits on its tab; fall back, never blank.
  useEffect(() => {
    if (tab === 'lookups' && !lookups.available) setTab('activity');
  }, [tab, lookups.available]);

  const {
    contact,
    loading,
    users,
    availableLabels,
    editingName,
    setEditingName,
    nameInput,
    setNameInput,
    savingName,
    handleSaveName,
    noteInput,
    setNoteInput,
    addingNote,
    handleAddNote,
    handleDeleteNote,
    showLabelPicker,
    setShowLabelPicker,
    handleAddLabel,
    handleRemoveLabel,
    handleCreateLabel,
    creatingLabel,
    handleAssign,
    profileTypeInput,
    setProfileTypeInput,
    profileValueInput,
    setProfileValueInput,
    profileLabelInput,
    setProfileLabelInput,
    addingProfile,
    showProfileForm,
    setShowProfileForm,
    handleAddProfile,
    handleDeleteProfile,
    linkEmailInput,
    setLinkEmailInput,
    linkingEmail,
    handleLinkEmail,
    handleUnlink,
  } = useContactProfile(email, { onChanged });

  // Opened from a note icon: once the notes are on screen, bring them into view (once).
  const panelRef = useRef<HTMLDivElement>(null);
  const scrolledToNotes = useRef(false);
  useEffect(() => {
    if (initialSection !== 'notes' || scrolledToNotes.current || !contact || tab !== 'details')
      return;
    const section = panelRef.current?.querySelector<HTMLElement>(`[${CONTACT_NOTES_ATTR}]`);
    if (!section) return;
    scrolledToNotes.current = true;
    section.scrollIntoView({ block: 'start' });
  }, [initialSection, contact, tab]);

  // Escape closes the panel.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const assigneeName = contact?.assignedUserFirstName
    ? `${contact.assignedUserFirstName} ${contact.assignedUserLastName ?? ''}`.trim()
    : null;

  // Their earliest conversation, not the contact row's birth (contactFacts.ts).
  const since = contact ? customerSince(contact) : null;
  const openTickets = useMemo(
    () =>
      (contact?.recentTickets ?? []).filter(
        (tkt) => tkt.status !== 'resolved' && tkt.status !== 'closed'
      ).length,
    [contact]
  );

  // Merge messages + tickets + notes into one reverse-chronological activity feed.
  const activity = useMemo<ActivityItem[]>(() => {
    if (!contact) return [];
    const items: ActivityItem[] = [];
    for (const msg of contact.recentMessages ?? []) {
      items.push({
        key: `m${msg.id}`,
        kind: 'message',
        // When the thread was last active, not when it began: an old thread the customer just
        // wrote on again belongs at the top. A server older than 1.1.326 sends no lastActivityAt.
        at: (msg.lastActivityAt as string | undefined) ?? msg.createdAt,
        title: msg.subject?.trim() ? msg.subject : '(no subject)',
        meta: msg.channel?.trim() ? msg.channel : 'email',
        status: msg.status,
        onClick: () => {
          onClose();
          navigate(`/threads?id=${msg.id}`);
        },
      });
    }
    for (const tkt of contact.recentTickets ?? []) {
      items.push({
        key: `t${tkt.id}`,
        kind: 'ticket',
        at: tkt.createdAt,
        title: tkt.title,
        // The ticket's own ID (`ACME-SUP-T-42`); `#21` before it has a number.
        meta: ticketDisplayId({ id: tkt.id, reference: tkt.reference }, orgCode),
        status: tkt.status,
        onClick: () => {
          onClose();
          navigate(`/tickets?id=${tkt.id}`);
        },
      });
    }
    for (const note of contact.notes ?? []) {
      items.push({
        key: `n${note.id}`,
        kind: 'note',
        at: note.createdAt,
        title: `${note.authorFirstName ?? 'Someone'} added a note`,
        meta: note.content,
      });
    }
    return items.sort((lhs, rhs) => new Date(rhs.at).getTime() - new Date(lhs.at).getTime());
  }, [contact, navigate, onClose, orgCode]);

  return (
    <>
      {/* data-dialog-layer: a press on the panel or its backdrop is not a press on the page behind. */}
      <div
        data-dialog-layer=""
        className="fixed inset-0 z-[75] bg-black/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        data-dialog-layer=""
        className="flex fixed top-0 right-0 bottom-0 z-[80] flex-col w-[440px] max-w-[92vw] border-l shadow-2xl bg-card border-border"
      >
        {loading ? (
          <div className="p-6 space-y-3">
            {(['a', 'b', 'c'] as const).map((key) => (
              <div key={key} className="h-16 rounded animate-pulse bg-muted" />
            ))}
          </div>
        ) : !contact ? (
          <div className="flex flex-col gap-3 justify-center items-center h-full text-muted-foreground">
            Failed to load contact.
            <Button variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="flex-shrink-0 p-4 border-b border-border">
              <div className="flex gap-3 items-start">
                <ContactAvatar email={contact.primaryEmail} name={contact.displayName} size={48} />
                <div className="flex-1 min-w-0">
                  {editingName ? (
                    <div className="flex gap-1.5 items-center">
                      <Input
                        size="sm"
                        value={nameInput}
                        onChange={(event) => setNameInput(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') void handleSaveName();
                          if (event.key === 'Escape') setEditingName(false);
                        }}
                        autoFocus
                        placeholder="Display name"
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleSaveName()}
                        disabled={savingName}
                      >
                        Save
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      className="flex gap-1.5 justify-start items-center text-left p-0 h-auto font-normal hover:bg-transparent group/name"
                      onClick={() => {
                        setEditingName(true);
                        setNameInput(contact.displayName ?? '');
                      }}
                    >
                      <h2 className="font-display text-base font-bold tracking-tight truncate text-foreground">
                        {contact.displayName?.trim()
                          ? contact.displayName
                          : senderLabel(contact.primaryEmail)}
                      </h2>
                      <Settings2 className="w-3 h-3 opacity-0 text-muted-foreground group-hover/name:opacity-100" />
                    </Button>
                  )}
                  <p className="text-xs font-mono truncate text-muted-foreground mt-0.5">
                    {emailLabel(contact.primaryEmail)}
                  </p>
                  {contact.labels.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {contact.labels.map((label) => (
                        <span
                          key={label.id}
                          className={`inline-flex gap-1 items-center pl-1.5 pr-2 h-[18px] rounded-full text-[10.5px] font-medium ${tintedChip(label.color, 0.12).className}`}
                          style={tintedChip(label.color, 0.12).style}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ background: safeCssColor(label.color) }}
                          />
                          {label.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={onClose}
                  className="grid place-items-center w-7 h-7 p-0 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted flex-shrink-0"
                  title="Close"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* Key facts */}
            <div className="grid flex-shrink-0 grid-cols-2 gap-y-3 gap-x-4 px-4 py-3 border-b border-border bg-muted/40">
              <Fact label="Assigned to">
                {assigneeName ? (
                  <span className="inline-flex gap-1.5 items-center">
                    <span
                      className="grid place-items-center w-5 h-5 rounded-full text-[9px] font-semibold text-white"
                      style={{ background: avatarColor(assigneeName) }}
                    >
                      {getInitials(assigneeName)}
                    </span>
                    {assigneeName}
                  </span>
                ) : (
                  <span className="font-normal text-muted-foreground">Unassigned</span>
                )}
              </Fact>
              <Fact label="Threads">
                {contact.stats?.messageCount ?? 0}
                {openTickets > 0 && (
                  <span className="font-normal text-muted-foreground">
                    {' '}
                    · {openTickets} open ticket{openTickets === 1 ? '' : 's'}
                  </span>
                )}
              </Fact>
              <Fact label="Customer since">
                {since ? (
                  <>
                    <span className="font-mono">{formatAge(since)}</span> ago
                  </>
                ) : (
                  '—'
                )}
              </Fact>
              <Fact label="Last active">
                {contact.stats?.lastMessageAt
                  ? `${formatAge(contact.stats.lastMessageAt)} ago`
                  : '—'}
              </Fact>
            </div>

            {/* Tabs */}
            <div className="flex flex-shrink-0 gap-1 px-3 pt-2 border-b border-border">
              {(
                [
                  { id: 'activity', label: 'Activity' },
                  { id: 'details', label: 'Details' },
                  ...(lookups.available ? [{ id: 'lookups', label: lookups.label }] : []),
                ] as { id: 'activity' | 'details' | 'lookups'; label: string }[]
              ).map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setTab(entry.id)}
                  className={`font-display px-3 py-2 text-[12.5px] font-semibold border-b-2 -mb-px transition-colors ${
                    tab === entry.id
                      ? 'border-primary text-primary'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {entry.label}
                </button>
              ))}
            </div>

            {/* Body */}
            <div className="overflow-y-auto flex-1 p-4">
              {tab === 'activity' ? (
                <ContactProfileActivity activity={activity} />
              ) : tab === 'lookups' ? (
                /* SC5: the SAME lookup component as the thread's Lookups tab — one copy of every
                   outcome state (moved out of Details, spec 2026-10-09). */
                <CustomApiLookupPanel
                  contactId={contact.id}
                  customerEmail={contact.primaryEmail ?? undefined}
                />
              ) : (
                <ContactProfileDetails
                  contact={contact}
                  users={users}
                  availableLabels={availableLabels}
                  showLabelPicker={showLabelPicker}
                  setShowLabelPicker={setShowLabelPicker}
                  onAssign={handleAssign}
                  onAddLabel={handleAddLabel}
                  onRemoveLabel={handleRemoveLabel}
                  onCreateLabel={handleCreateLabel}
                  creatingLabel={creatingLabel}
                  noteInput={noteInput}
                  setNoteInput={setNoteInput}
                  addingNote={addingNote}
                  onAddNote={handleAddNote}
                  onDeleteNote={handleDeleteNote}
                  profileTypeInput={profileTypeInput}
                  setProfileTypeInput={setProfileTypeInput}
                  profileValueInput={profileValueInput}
                  setProfileValueInput={setProfileValueInput}
                  profileLabelInput={profileLabelInput}
                  setProfileLabelInput={setProfileLabelInput}
                  showProfileForm={showProfileForm}
                  setShowProfileForm={setShowProfileForm}
                  addingProfile={addingProfile}
                  onAddProfile={handleAddProfile}
                  onDeleteProfile={handleDeleteProfile}
                  linkEmailInput={linkEmailInput}
                  setLinkEmailInput={setLinkEmailInput}
                  linkingEmail={linkingEmail}
                  onLinkEmail={handleLinkEmail}
                  onUnlink={handleUnlink}
                />
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
