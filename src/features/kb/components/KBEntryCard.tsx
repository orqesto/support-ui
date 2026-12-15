import {
  Bot,
  CheckCircle,
  Eye,
  EyeOff,
  Maximize2,
  RotateCcw,
  Split,
  Trash2,
  MessageSquare,
  FileText,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { KBStatusBadge } from './KBStatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { REJECTED_RETENTION_DAYS } from '@/features/kb/lib/kbRejection';
import { kbSourceConversationId } from '@/features/kb/lib/kbSource';
import type { KBEntry, KbPendingDecision } from '@/features/kb/services/kb.service';
import { KbPendingDecisionBadge } from './KbPendingDecisionBadge';
import { KbReviewDecisionButton } from './KbReviewDecisionButton';
import {
  isCaseRow,
  isMergedOriginal,
  kbRef,
  mayRemoveCase,
  offersReviewActions,
} from '@/features/kb/lib/kbConsolidation';

import { RESTORE_AUTO_TITLE } from './KbStatusFilter';
import { KbAutoChangeKind, KbAutoUndoButton } from './KbAutoUndoButton';
import { autoUndoOf, type KbAutoRestore } from './useKbAutoRestore';
import { Highlight } from '@/components/ui/Highlight';

const getTypeIcon = (type: string) => {
  switch (type) {
    case 'qa_pair':
      return <MessageSquare className="w-4 h-4 text-muted-foreground" />;
    case 'document':
      return <FileText className="w-4 h-4 text-success" />;
    default:
      return <FileText className="w-4 h-4 text-muted-foreground" />;
  }
};

const getQualityColor = (score: number) => {
  if (score >= 0.8) return 'text-success';
  if (score >= 0.6) return 'text-warning';
  return 'text-destructive';
};

type KBEntryCardProps = {
  entry: KBEntry;
  onView: (entry: KBEntry) => void;
  onApprove: (id: number) => void;
  onHide: (id: number) => void;
  /**
   * Show a hidden entry again WITHOUT approving it (PATCH /unhide, D5). A REJECTED entry is not
   * unhidden: its eye is "Restore", which approves it (the backend clears the rejection).
   */
  onUnhide: (id: number) => void;
  onReject: (id: number) => void;
  onDelete: (entry: KBEntry) => void;
  /** May approve / reject / hide (manage_knowledge_base). Without it the server answers 403. */
  canReview: boolean;
  /** Undo a merged case (manage_knowledge_base). Shown only on case rows. */
  onUnmerge?: (entry: KBEntry) => void;
  /** Open the review for a merge / rewrite / removal suggestion waiting on this entry. */
  onReviewDecision?: (decision: KbPendingDecision) => void;
  /** Under "Removed automatically": a removed row's Restore undoes the automatic removal. */
  autoRestore?: KbAutoRestore;
  /** A row a person deleted (soft delete): its one action, Restore. */
  onRestoreDeleted?: (entry: KBEntry) => void;
  /** The typed search's words (the list's `search.terms`), marked in the title and preview. */
  searchTerms?: string[];
};

export const KBEntryCard = ({
  entry,
  onView,
  onApprove,
  onHide,
  onUnhide,
  onReject,
  onDelete,
  canReview,
  onUnmerge,
  onReviewDecision,
  autoRestore,
  onRestoreDeleted,
  searchTerms,
}: KBEntryCardProps) => (
  <Card className="p-4">
    <div className="flex gap-3">
      {/* Icon */}
      <div className="shrink-0">{getTypeIcon(entry.type)}</div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        {/* Header */}
        {/* Wraps on a narrow screen: several badges go to the next line, the title keeps its room. */}
        <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 mb-2">
          <h3 className="flex-1 min-w-[8rem] font-display font-medium text-sm truncate">
            <Highlight text={entry.title} terms={searchTerms} mode="anywhere" />
          </h3>
          {/* Approving an entry makes it retrievable ground truth for future AI
              answers, so a reviewer must be told when the "expert answer" they
              are about to bless was written by the model rather than a colleague. */}
          {entry.metadata?.authorProvenance === 'ai_drafted' && (
            <Badge
              variant="secondary"
              className="shrink-0 gap-1"
              title="This answer was drafted by AI and sent by an agent — review it before approving."
            >
              <Bot className="w-3 h-3" />
              AI-drafted
            </Badge>
          )}
          {/* Saved as Odly's copy without personal data: the reviewer checks it read right. */}
          {entry.metadata?.personalDataCleanedBy === 'odly' && (
            <Badge
              variant="secondary"
              className="shrink-0"
              title="Odly removed the personal data from this answer — check it reads right before approving."
            >
              Cleaned by Odly
            </Badge>
          )}
          <KBStatusBadge entry={entry} className="shrink-0" personalDataWithoutKinds />
        </div>

        <div className="mb-2 flex flex-wrap gap-1">
          <KbAutoChangeKind entry={entry} autoRestore={autoRestore} />
          <KbPendingDecisionBadge
            decision={entry.pendingDecision}
            others={entry.otherPendingDecisions}
            setAsideReason={entry.setAsideReason}
          />
        </div>

        {/* Preview */}
        <p className="text-sm text-muted-foreground line-clamp-2 mb-3">
          <Highlight text={entry.content} terms={searchTerms} mode="anywhere" />
        </p>

        {/* Metadata */}
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground mb-3">
          {/* The entry's own number — what the search box finds it by ("#KB-134"; an entry
              without a public id is "#77", which a bare "77" finds). */}
          <span className="font-mono">{kbRef(entry.publicId, entry.id)}</span>
          <span>•</span>
          <div className="flex items-center gap-1">
            <span className={`font-medium ${getQualityColor(entry.qualityScore)}`}>
              {(entry.qualityScore * 100).toFixed(0)}%
            </span>
          </div>
          <span>•</span>
          <Badge variant="secondary" className="text-xs">
            {entry.category}
          </Badge>
          {kbSourceConversationId(entry) !== null && (
            <>
              <span>•</span>
              <a
                href={`/threads?id=${kbSourceConversationId(entry)}`}
                className="font-mono text-primary hover:text-primary hover:underline"
                onClick={(event) => event.stopPropagation()}
              >
                #{kbSourceConversationId(entry)}
              </a>
            </>
          )}
          <span>•</span>
          <span>{entry.usageCount} uses</span>
        </div>

        {/* Actions */}
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => onView(entry)} className="flex-1">
            <Maximize2 className="w-4 h-4 mr-1" />
            View
          </Button>
          {entry.deletedAt ? (
            // Deleted: no decision applies to it; Restore is the only way back.
            canReview &&
            onRestoreDeleted && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onRestoreDeleted(entry)}
                title="Restore — puts the entry back as it was before it was deleted"
              >
                <RotateCcw className="w-4 h-4 mr-1" />
                Restore
              </Button>
            )
          ) : (
            <>
              <KbReviewDecisionButton entry={entry} onReview={onReviewDecision} />
              <KbAutoUndoButton entry={entry} autoRestore={autoRestore} />
              {canReview && offersReviewActions(entry) && !entry.approved && !entry.hidden && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onApprove(entry.id)}
                    title="Approve"
                    aria-label="Approve"
                  >
                    <CheckCircle className="w-4 h-4 mr-1" />
                    Approve
                  </Button>
                  {mayRemoveCase(entry) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onReject(entry.id)}
                      title={`Reject — hidden now, deleted after ${REJECTED_RETENTION_DAYS} days`}
                      aria-label="Reject"
                    >
                      <XCircle className="w-4 h-4" />
                    </Button>
                  )}
                </>
              )}
              {canReview &&
                offersReviewActions(entry) &&
                (entry.hidden || mayRemoveCase(entry)) &&
                (!entry.hidden ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onHide(entry.id)}
                    title="Hide"
                    aria-label="Hide"
                  >
                    <EyeOff className="w-4 h-4" />
                  </Button>
                ) : autoRestore && autoUndoOf(entry) ? null : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      entry.rejectedAt && autoRestore
                        ? autoRestore.restore(entry.id)
                        : entry.rejectedAt
                          ? onApprove(entry.id)
                          : onUnhide(entry.id)
                    }
                    title={
                      entry.rejectedAt && autoRestore
                        ? RESTORE_AUTO_TITLE
                        : entry.rejectedAt
                          ? 'Approve again — restores the rejected entry'
                          : 'Unhide'
                    }
                    disabled={autoRestore?.pending.has(entry.id) === true}
                    aria-label={
                      entry.rejectedAt ? (autoRestore ? 'Restore' : 'Approve again') : 'Unhide'
                    }
                  >
                    <Eye className="w-4 h-4" />
                  </Button>
                ))}
              {canReview && isCaseRow(entry) && mayRemoveCase(entry) && onUnmerge && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onUnmerge(entry)}
                  title="Unmerge — undo this case and restore its original entries"
                  aria-label="Unmerge"
                >
                  <Split className="w-4 h-4" />
                </Button>
              )}
              {!isMergedOriginal(entry) && mayRemoveCase(entry) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onDelete(entry)}
                  title="Delete"
                  aria-label="Delete"
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  </Card>
);
