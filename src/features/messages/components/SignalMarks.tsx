import { Cog, Target } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Tooltip } from '@/components/ui/Tooltip';
import type { Message } from '@/types';
import { CHIP_LABELS } from './signalLabels';

const MARK_CLASS =
  'flex gap-1 items-center h-5 px-1.5 text-muted-foreground bg-muted hover:bg-muted';

const autoHandledTooltip = (message: Message): string =>
  message.autoReplyMadeBy === 'keyword_rule'
    ? 'A keyword rule sent an automatic reply on this thread'
    : message.autoReplyMadeBy === 'ai'
      ? 'AI sent an automatic reply on this thread'
      : 'An automatic reply was sent on this thread';

/**
 * The quiet facts beside a thread's chip (thread signals design 2026-12-22 §3.2), each the served
 * value the filter of the same name lists: "Auto-handled" (an automatic reply was sent, sticky
 * after resolve) and "Lead" (served only where lead qualification is set up). An older backend
 * sends neither: nothing shows. The keyword rule and KB save marks are no card signals any more:
 * a keyword rule's reply is inside Suggestion / Auto-handled, and KB outcomes stay a filter.
 */
export const SignalMarks = ({ message }: { message: Message }) => {
  const autoHandled = typeof message.autoHandledAt === 'string';
  const lead = message.lead === true;
  if (!autoHandled && !lead) return null;
  return (
    <>
      {autoHandled && (
        <Tooltip content={autoHandledTooltip(message)} size="sm">
          <Badge variant="default" className={MARK_CLASS}>
            <Cog className="w-2.5 h-2.5" />
            {CHIP_LABELS.bot_handled}
          </Badge>
        </Tooltip>
      )}
      {lead && (
        <Badge variant="default" className={MARK_CLASS}>
          <Target className="w-2.5 h-2.5" />
          {CHIP_LABELS.lead}
        </Badge>
      )}
    </>
  );
};
