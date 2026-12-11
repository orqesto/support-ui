import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { ExplainedBadge } from '@/components/shared/ExplainedBadge';
import { Badge } from '@/components/ui/Badge';
import {
  caseHref,
  caseRef,
  isCaseRow,
  isMergedOriginal,
  isSourceRemoved,
} from '@/features/kb/lib/kbConsolidation';
import { KBApprovalBadge } from './KBApprovalProvenance';
import { Short } from '@/features/kb/components/KbPendingDecisionBadge';
import {
  AUTO_SUPERSEDED_NOTE,
  formatPurgeDate,
  isAutoSupersededReject,
} from '@/features/kb/lib/kbRejection';
import {
  isUnreadableOnly,
  personalDataKindsText,
  personalDataLabel,
} from '@/features/kb/lib/personalDataKinds';
import {
  couldNotCheckNote,
  heldForPersonalDataNote,
  NOT_YET_CHECKED_NOTE,
} from '@/features/kb/lib/personalDataNotes';
import type { KBEntry } from '@/features/kb/services/kb.service';
import type { BadgeProps } from '@/components/ui/Badge/badge.types';

/**
 * A personal-data badge: explained (tooltip + the note once for screen readers) where nothing
 * else on screen says it — the card and the table — or a plain badge where the same words are
 * shown as text beside it (the drawer's note), so a screen reader reads them once (round 23).
 */
const PersonalDataBadge = ({
  note,
  noteShownBeside,
  children,
  ...badge
}: Omit<BadgeProps, 'title' | 'as'> & { note: string; noteShownBeside: boolean }) =>
  noteShownBeside ? (
    <Badge as="span" {...badge}>
      {children}
    </Badge>
  ) : (
    <ExplainedBadge focusable note={note} {...badge}>
      {children}
    </ExplainedBadge>
  );

/**
 * Status words are the agent words of KB engine §8 (`KB_FILTER_STATUS_LABEL`): Live, Not live
 * yet, Hidden, Turned down. KB rows only (card, table, drawer).
 *
 * One entry's review state, the same on the card, the table and the detail drawer.
 *
 * ⛔ "Rejected" is checked BEFORE "Hidden". A rejected entry is also hidden, and labelling it
 * "Hidden" would tell a reviewer it was tucked away by hand when it is in fact on a 90-day
 * clock to deletion — the one thing about it they most need to know.
 *
 * `compact` is the KB table's narrow Status column (a wrapped `rounded-full` pill turned
 * "Rejected · deleted after …" into a circle and the automatic-duplicate note into a tall oval,
 * prod 2026-10-20): short labels, long wording in the `title`, the purge date under the pill as
 * plain text so it stays visible, and a `rounded-md` tag for a label that may still wrap.
 *
 * Neutral states use `variant="secondary"`, never the default (primary) fill with
 * `text-muted-foreground` on top: muted grey on the pale primary pill was near-illegible in dark.
 */
export const KBStatusBadge = ({
  entry,
  pendingLabel = 'Not live yet',
  className = '',
  withProvenance = true,
  compact = false,
  personalDataWithoutKinds = false,
  personalDataNoteShown = false,
}: {
  entry: KBEntry;
  pendingLabel?: string;
  className?: string;
  /** The detail drawer renders the full provenance block itself; the compact badge would repeat it. */
  withProvenance?: boolean;
  /** Short labels for the table's narrow Status column; the full wording moves to `title`. */
  compact?: boolean;
  /**
   * The personal-data badge says "Contains personal data" without the kinds (the card, where the
   * list squeezes the title); the kinds stay in its title, its screen-reader text and the drawer.
   */
  personalDataWithoutKinds?: boolean;
  /**
   * The personal-data note is shown as text beside the badge (the drawer, `personalDataNoteOf`):
   * plain badges, no tooltip or screen-reader copy of the same words.
   */
  personalDataNoteShown?: boolean;
}) => {
  // One-word labels never wrap; the longer ones ("merged into #KB-208", "Auto duplicate") do not
  // fit the table's Status column on one line, so they may wrap — on a `rounded-md` tag, never
  // a `rounded-full` blob.
  const cls = compact ? `whitespace-nowrap ${className}` : className;
  const wrapCls = compact ? `rounded-md ${className}` : className;
  // Deleted by a person (soft delete): first — it is out of every answer and on a 90-day clock
  // to deletion for good, whatever else it says; Restore (under Deleted) puts it back.
  if (entry.deletedAt) {
    const gone = formatPurgeDate(entry.deletedAt);
    const deletedOn = new Date(entry.deletedAt).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const by = entry.deletedByName ? ` by ${entry.deletedByName}` : '';
    return (
      <>
        <Badge
          variant="danger"
          className={cls}
          title={`Deleted${by} on ${deletedOn} — the AI never uses it.${gone ? ` Gone for good after ${gone} unless restored.` : ''}`}
        >
          {gone && !compact ? `Deleted · restore before ${gone}` : 'Deleted'}
        </Badge>
        {compact && (
          <span className="w-full text-xs text-muted-foreground">
            {by ? `${by.trim()}, ` : ''}
            {deletedOn}
          </span>
        )}
      </>
    );
  }
  // Source removed: never used, whatever else it says — not "Approved · Case", and not "merged
  // into #X" as if that case were live.
  if (isSourceRemoved(entry)) {
    return (
      <Badge
        variant="secondary"
        className={wrapCls}
        title="Its source is no longer in the knowledge base, so it is not used."
      >
        {compact ? 'Source removed' : 'Source removed — not used'}
      </Badge>
    );
  }
  if (entry.rejectedAt) {
    const purge = formatPurgeDate(entry.rejectedAt);
    return (
      <>
        <Badge
          variant="danger"
          className={cls}
          title={
            purge
              ? `Turned down — the AI never uses it. Deleted by the daily cleanup after ${purge} unless approved again.`
              : 'Turned down — the AI never uses it.'
          }
        >
          {/* "after", not "on": the purge is a daily job and takes the row on its first run past
              the date, not at the stroke of it. */}
          {purge && !compact ? `Turned down · deleted after ${purge}` : 'Turned down'}
        </Badge>
        {purge && compact && (
          <span className="w-full text-xs text-muted-foreground">deleted after {purge}</span>
        )}
        {/* Nobody rejected it: the backend retired a duplicate automatic capture. */}
        {isAutoSupersededReject(entry) && (
          <Badge
            variant="secondary"
            // The full sentence wraps wherever it is shown: `rounded-md` in both modes.
            className={`rounded-md ${className}`}
            title={AUTO_SUPERSEDED_NOTE}
          >
            {compact ? (
              <Short short="Auto duplicate" full={AUTO_SUPERSEDED_NOTE} />
            ) : (
              AUTO_SUPERSEDED_NOTE
            )}
          </Badge>
        )}
      </>
    );
  }
  // KB consolidation (#873): a merged original is hidden because it lives on in its case —
  // "Hidden" would invite an Unhide the server refuses. Say where it went, and link there.
  const consolidation = entry.consolidation ?? null;
  if (isMergedOriginal(entry)) {
    const caseId = consolidation?.caseId ?? entry.consolidatedInto ?? null;
    const ref = consolidation ? caseRef(consolidation) : `#${caseId}`;
    return (
      <Badge
        variant="secondary"
        className={wrapCls}
        title="Part of a merged case. To change it on its own, Unmerge the case."
      >
        {caseId !== null ? (
          <Link
            to={caseHref(caseId)}
            className="text-inherit hover:underline"
            onClick={(event) => event.stopPropagation()}
          >
            merged into {ref}
          </Link>
        ) : (
          'merged into a case'
        )}
      </Badge>
    );
  }
  // Held by the personal-data check (saved with no AI set up, checked once AI was): its own
  // state, with the kinds, not a plain "Hidden" — what to fix is the point. Before "detached":
  // a detached entry it holds stays out of answers for the personal data, whatever the case says.
  if (entry.personalData && entry.hidden) {
    const { kinds } = entry.personalData;
    return (
      <PersonalDataBadge
        noteShownBeside={personalDataNoteShown}
        variant="warning"
        className={`gap-1 ${wrapCls}`}
        note={heldForPersonalDataNote(entry.personalData)}
      >
        <ShieldAlert className="w-3 h-3" aria-hidden="true" />
        {compact || isUnreadableOnly(kinds)
          ? personalDataLabel(kinds, true)
          : personalDataWithoutKinds
            ? personalDataLabel(kinds)
            : `${personalDataLabel(kinds)} (${personalDataKindsText(kinds)})`}
      </PersonalDataBadge>
    );
  }
  const unchecked = entry.personalDataUnchecked ?? null;
  // Held because the check could not run: its own state, not a person's "Hidden" — before
  // "detached", like personal data: a detached entry it holds stays out for the check.
  if (unchecked?.held && entry.hidden) {
    return (
      <PersonalDataBadge
        noteShownBeside={personalDataNoteShown}
        variant="warning"
        className={`gap-1 ${wrapCls}`}
        note={couldNotCheckNote(true, unchecked.retryAt)}
      >
        <ShieldAlert className="w-3 h-3" aria-hidden="true" />
        Could not be checked yet
      </PersonalDataBadge>
    );
  }
  // Detached is a HIDDEN state (the backend sends it only while hidden). An entry shown again
  // reads by its own state — Approved / Pending — never "detached … it stays hidden".
  if (consolidation?.state === 'detached' && entry.hidden) {
    return (
      <Badge
        variant="secondary"
        className={wrapCls}
        title="Its thread moved to another mailbox, so it left the case. It stays hidden."
      >
        {consolidation.caseExists
          ? `detached from case ${caseRef(consolidation)}`
          : 'detached (case removed)'}
      </Badge>
    );
  }
  // The check could not run on an entry it did not hold, or saved with no AI set up and not
  // checked yet: shown beside whatever state it is in.
  // "Could not be checked yet" before "Not yet checked", as the drawer's note (personalDataNoteOf).
  const notYetChecked = unchecked ? (
    <PersonalDataBadge
      noteShownBeside={personalDataNoteShown}
      variant="secondary"
      className={wrapCls}
      note={couldNotCheckNote(false, unchecked.retryAt)}
    >
      Could not be checked yet
    </PersonalDataBadge>
  ) : entry.personalDataWaiting ? (
    <PersonalDataBadge
      noteShownBeside={personalDataNoteShown}
      variant="secondary"
      className={wrapCls}
      note={NOT_YET_CHECKED_NOTE}
    >
      Not yet checked
    </PersonalDataBadge>
  ) : null;
  if (entry.hidden) {
    return (
      <>
        <Badge variant="secondary" className={cls}>
          Hidden
        </Badge>
        {notYetChecked}
      </>
    );
  }
  if (entry.approved && isCaseRow(entry)) {
    return (
      <>
        <Badge className={`bg-success text-success-foreground ${cls}`}>Live</Badge>
        <Badge variant="secondary" className={cls} title="A merged case">
          Case
        </Badge>
        {notYetChecked}
        {withProvenance && <KBApprovalBadge entry={entry} />}
      </>
    );
  }
  if (entry.approved) {
    return (
      <>
        <Badge className={`bg-success text-success-foreground ${cls}`}>Live</Badge>
        {notYetChecked}
        {/* "Live" alone hides whether anyone looked. */}
        {withProvenance && <KBApprovalBadge entry={entry} />}
      </>
    );
  }
  return (
    <>
      <Badge className={cls}>{pendingLabel}</Badge>
      {notYetChecked}
    </>
  );
};
