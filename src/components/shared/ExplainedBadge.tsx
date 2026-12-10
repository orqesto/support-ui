import { useId } from 'react';
import { Badge } from '@/components/ui/Badge';
import type { BadgeProps } from '@/components/ui/Badge/badge.types';
import { Tooltip } from '@/components/ui/Tooltip';

/**
 * A badge with an explanation: a tooltip that wraps on hover (and on keyboard focus when
 * `focusable`), and the same words exactly ONCE for screen readers — a visually hidden note after
 * the badge, which a focused badge names as its description. No `title` beside it: a title and the
 * hidden text were both read.
 *
 * `focusable` makes the badge a real `<button type="button">` (keyboard focus or hover opens the
 * tooltip; it has no click handler, so a press does nothing more), named by its label and
 * described by the note —
 * not a `tabIndex` on a non-interactive element, which a screen reader announces as nothing
 * actionable.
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
      {focusable ? (
        <Badge
          as="button"
          {...badge}
          // The DOM attribute: BadgeProps (div attributes) has no `type`.
          {...{ type: 'button' }}
          aria-describedby={noteId}
        >
          {children}
        </Badge>
      ) : (
        <Badge as="span" {...badge}>
          {children}
        </Badge>
      )}
      <span id={noteId} className="sr-only">
        {note}
      </span>
    </Tooltip>
  );
};
