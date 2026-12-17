import { Cog } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Tooltip } from '@/components/ui/Tooltip';
import type { Message } from '@/types';
import { CHIP_LABELS, KB_FILTER_LABEL, KB_OUTCOME_LABELS, type KbOutcome } from './signalLabels';

const isKbOutcome = (value: unknown): value is KbOutcome =>
  typeof value === 'string' && Object.hasOwn(KB_OUTCOME_LABELS, value);

const MARK_CLASS =
  'flex gap-1 items-center h-5 px-1.5 text-muted-foreground bg-muted hover:bg-muted';

/**
 * The marks beside a thread's chips: a keyword rule replied ("Keyword auto-reply"), and what the
 * KB save came to ("KB: Saved"). Each reads the words of the filter that lists exactly those
 * threads (`signalLabels`). A field an older backend does not send, null, or a value this app does
 * not know shows nothing.
 */
export const SignalMarks = ({ message }: { message: Message }) => {
  const rule = message.keywordReply;
  const kb = message.kbOutcome;
  const showRule = typeof rule?.ruleName === 'string';
  const showKb = isKbOutcome(kb);
  if (!showRule && !showKb) return null;
  return (
    <>
      {showRule && (
        <Tooltip content={`Keyword rule "${rule.ruleName}"`} size="sm">
          <Badge variant="default" className={MARK_CLASS}>
            <Cog className="w-2.5 h-2.5" />
            {CHIP_LABELS.keyword_reply}
          </Badge>
        </Tooltip>
      )}
      {showKb && (
        <Badge variant="default" className={MARK_CLASS}>
          {`${KB_FILTER_LABEL}: ${KB_OUTCOME_LABELS[kb]}`}
        </Badge>
      )}
    </>
  );
};
