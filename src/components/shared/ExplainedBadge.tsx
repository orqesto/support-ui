import { useId } from 'react';
import { Badge } from '@/components/ui/Badge';
import type { BadgeProps } from '@/components/ui/Badge/badge.types';
import { Tooltip } from '@/components/ui/Tooltip';

/**
 * A badge with an explanation: a tooltip that wraps on hover (and on keyboard focus when
 * `focusable`), and the same words exactly ONCE for screen readers — a visually hidden note after
 * the badge, which a focused badge names as its description. No `title` beside it: a title and the
 * hidden text were both read.
 */
export const ExplainedBadge = ({
  note,
  focusable = false,
  children,
  ...badge
}: Omit<BadgeProps, 'title' | 'as'> & { note: string; focusable?: boolean }) => {
  const noteId = useId();
  return (
    <Tooltip content={note} wrap>
      <Badge
        as="span"
        {...badge}
        {...(focusable ? { tabIndex: 0, role: 'note', 'aria-describedby': noteId } : {})}
      >
        {children}
      </Badge>
      <span id={noteId} className="sr-only">
        {note}
      </span>
    </Tooltip>
  );
};
