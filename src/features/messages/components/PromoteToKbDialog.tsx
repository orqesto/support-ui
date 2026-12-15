import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BookOpen, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { Spinner } from '@/components/ui/Spinner';
import { Textarea } from '@/components/ui/Textarea';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { logger } from '@/lib/logger';
import {
  kbPromoteService,
  type KbPromoteOutcome,
  type KbQaCandidate,
} from '@/features/messages/services/kbPromote.service';

/**
 * Promote an already-resolved thread into the knowledge base.
 *
 * "Resolve & Save to KB" captures at the moment of resolving and is otherwise the only door: a
 * thread resolved with "Resolve (no KB)", or one whose capture found nothing that day, could
 * never be added afterwards however good the answer was.
 *
 * The agent CONFIRMS what gets stored, which is what makes the resulting entry different from a
 * mined one: it is saved approved and attributed to them, and it is the first KB content anyone
 * has actually read before it went in. So the dialog opens on what was extracted, lets each pair
 * be edited or dropped, and saves only what is left.
 */

type Props = {
  messageId: number;
  isOpen: boolean;
  onClose: () => void;
  /** Fired after entries were created, so the KB tab and counters can refresh. */
  onPromoted?: (knowledgeBaseIds: number[]) => void;
};

type EditablePair = KbQaCandidate & { keep: boolean };

/**
 * The toast says what the saved entries ARE, from the backend's per-state `outcome` — never from
 * the ids alone. The backend puts each row in exactly ONE bucket (promoteOutcome.ts), so no row
 * is said twice. "Added" only for what the AI now serves. One entry in one state reads as a
 * plain sentence; otherwise every part carries its count, in the right number.
 */
export const promoteToastText = (ids: number[], outcome: KbPromoteOutcome): string => {
  if (ids.length === 0) return 'Already in the knowledge base — nothing new was added';
  const { approved, hidden, retired, pendingReview, rejected, partOfCaseEntries, partOfCase } =
    outcome;
  const merged = partOfCaseEntries;
  const buckets = [approved, pendingReview, hidden, retired, rejected, merged];
  const single =
    buckets.filter((count) => count > 0).length === 1 &&
    buckets.reduce((sum, count) => sum + count, 0) === 1 &&
    ids.length === 1;
  const entries = (count: number) => `${count} ${count === 1 ? 'entry' : 'entries'}`;
  const isAre = (count: number) => (count === 1 ? 'is' : 'are');
  const itThem = (count: number) => (count === 1 ? 'it' : 'them');
  const parts: string[] = [];
  if (approved > 0)
    parts.push(
      single ? 'Added to the knowledge base' : `${entries(approved)} added to the knowledge base`
    );
  if (pendingReview > 0)
    parts.push(
      `${single ? 'Saved' : `${entries(pendingReview)} saved`} and sent for review — the AI uses ${itThem(pendingReview)} once a reviewer approves`
    );
  if (hidden > 0)
    parts.push(
      single
        ? 'Already in the knowledge base but hidden — ask a KB reviewer to restore it'
        : `${entries(hidden)} ${isAre(hidden)} already in the knowledge base but hidden — ask a KB reviewer to restore ${itThem(hidden)}`
    );
  if (retired > 0)
    parts.push(
      single
        ? 'Already in the knowledge base, but its source was removed — it is not used'
        : `${entries(retired)} ${isAre(retired)} already in the knowledge base, but ${retired === 1 ? 'its source was' : 'their sources were'} removed — ${retired === 1 ? 'it is' : 'they are'} not used`
    );
  if (rejected > 0)
    parts.push(
      single
        ? 'This answer was already rejected — ask a KB reviewer to restore it'
        : `${entries(rejected)} ${rejected === 1 ? 'was' : 'were'} already rejected — ask a KB reviewer to restore ${itThem(rejected)}`
    );
  if (merged > 0) {
    const mergedEntry = partOfCase.length > 1 ? 'merged entries' : 'a merged entry';
    const answers = partOfCase.length > 1 ? 'they answer' : 'it answers';
    parts.push(
      single
        ? 'Already part of a merged entry — it answers this'
        : `${entries(merged)} ${isAre(merged)} already part of ${mergedEntry} — ${answers} ${itThem(merged)}`
    );
  }
  return parts.length > 0 ? parts.join('. ') : 'Saved to the knowledge base';
};

export const PromoteToKbDialog = ({ messageId, isOpen, onClose, onPromoted }: Props) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pairs, setPairs] = useState<EditablePair[]>([]);
  // B4a: pairs the backend would not save (a reply that reports something done for one
  // customer). Shown in plain words with the server's reason — never dropped silently.
  const [refused, setRefused] = useState<Array<{ key: string; question: string; reason: string }>>(
    []
  );

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    setLoading(true);
    setLoadError(null);
    setPairs([]);
    setRefused([]);

    kbPromoteService
      .candidates(messageId)
      .then((candidates) => {
        if (cancelled) return;
        setPairs(candidates.map((candidate) => ({ ...candidate, keep: true })));
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logger.error('Failed to load KB candidates:', error);
        setLoadError(getApiErrorMessage(error) ?? 'Could not read this thread.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, messageId]);

  const update = useCallback((index: number, patch: Partial<EditablePair>) => {
    setPairs((current) =>
      current.map((pair, idx) => (idx === index ? { ...pair, ...patch } : pair))
    );
  }, []);

  const kept = pairs.filter((pair) => pair.keep && pair.question.trim() && pair.answer.trim());

  const handleSave = async () => {
    setSaving(true);
    setRefused([]);
    try {
      const result = await kbPromoteService.promote(
        messageId,
        kept.map((pair) => ({
          questionMessageId: pair.questionMessageId,
          answerMessageId: pair.answerMessageId,
          question: pair.question.trim(),
          answer: pair.answer.trim(),
          subject: (pair.subject ?? '').trim(),
          ...(pair.odlyCleaned ? { cleanedByOdly: true } : {}),
        }))
      );
      const { ids, outcome } = result;
      const notSaved = result.refused ?? [];
      if (notSaved.length === 0) {
        toast.success(promoteToastText(ids, outcome));
        onPromoted?.(ids);
        onClose();
        return;
      }
      // Some pairs were refused: keep the dialog open so the agent sees which ones and why.
      if (ids.length > 0) {
        toast.success(promoteToastText(ids, outcome));
        onPromoted?.(ids);
      }
      const refusedKeys = new Set(
        notSaved.map((item) => `${item.questionMessageId}-${item.answerMessageId}`)
      );
      setRefused(
        notSaved.map((item) => {
          const key = `${item.questionMessageId}-${item.answerMessageId}`;
          const pair = pairs.find(
            (candidate) => `${candidate.questionMessageId}-${candidate.answerMessageId}` === key
          );
          return { key, question: pair?.question.trim() ?? '', reason: item.reason };
        })
      );
      // What was saved is done; leave only the refused pairs in the dialog.
      setPairs((current) =>
        current.filter((pair) =>
          refusedKeys.has(`${pair.questionMessageId}-${pair.answerMessageId}`)
        )
      );
    } catch (error) {
      toast.error(getApiErrorMessage(error) ?? 'Could not add to the knowledge base');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogHeader>
        <DialogTitle>Add this thread to the knowledge base</DialogTitle>
        <DialogClose onClose={onClose} />
      </DialogHeader>
      <DialogContent>
        {loading ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : loadError ? (
          <Alert variant="danger">{loadError}</Alert>
        ) : pairs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing to add — no question and answer could be read from this thread.
          </p>
        ) : (
          <div className="space-y-4">
            {refused.length > 0 && (
              <Alert variant="warning">
                <ul className="space-y-1">
                  {refused.map((item) => (
                    <li key={item.key}>
                      Not saved — {item.reason}
                      {item.question ? `: “${item.question}”` : ''}
                    </li>
                  ))}
                </ul>
              </Alert>
            )}
            <p className="text-sm text-muted-foreground">
              Edit anything that should read differently. What you keep is saved as reviewed by you.
            </p>

            {pairs.map((pair, index) => (
              <div
                key={`${pair.questionMessageId}-${pair.answerMessageId}`}
                className={`p-3 space-y-3 rounded-md border ${
                  pair.keep ? 'border-border' : 'border-dashed border-border opacity-60'
                }`}
              >
                {pair.odlyCleaned ? (
                  <Alert variant="info">Personal data removed by Odly — check and save.</Alert>
                ) : pair.personalData && pair.personalDataNotChecked ? (
                  <Alert variant="warning">
                    {pair.personalData.charAt(0).toUpperCase() + pair.personalData.slice(1)}
                  </Alert>
                ) : pair.personalData ? (
                  <Alert variant="warning">
                    Holds personal data: {pair.personalData}. Edit it before saving.
                  </Alert>
                ) : null}
                <div className="space-y-1.5">
                  {/* The entry's title. The thread's subject can name the customer, so it is
                      editable like the rest, and only what is sent is checked. */}
                  <Label htmlFor={`kb-s-${index}`}>Title (from the subject)</Label>
                  <Input
                    id={`kb-s-${index}`}
                    value={pair.subject ?? ''}
                    disabled={!pair.keep}
                    maxLength={500}
                    onChange={(event) => update(index, { subject: event.target.value })}
                  />
                </div>

                <div className="flex gap-2 justify-between items-start">
                  <div className="flex-1 space-y-1.5">
                    <Label htmlFor={`kb-q-${index}`}>Question</Label>
                    <Textarea
                      id={`kb-q-${index}`}
                      rows={2}
                      value={pair.question}
                      disabled={!pair.keep}
                      onChange={(event) => update(index, { question: event.target.value })}
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={pair.keep ? 'Discard this pair' : 'Keep this pair'}
                    onClick={() => update(index, { keep: !pair.keep })}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={`kb-a-${index}`}>Answer</Label>
                  <Textarea
                    id={`kb-a-${index}`}
                    rows={4}
                    value={pair.answer}
                    disabled={!pair.keep}
                    onChange={(event) => update(index, { answer: event.target.value })}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          onClick={() => void handleSave()}
          isLoading={saving}
          disabled={kept.length === 0 || saving}
        >
          <BookOpen className="mr-2 w-4 h-4" />
          {kept.length > 1 ? `Add ${kept.length} entries` : 'Add to knowledge base'}
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
