import type { VariantProps } from 'class-variance-authority';
import type { badgeVariants } from './badge.styles';
import type { HTMLAttributes } from 'react';

export type BadgeProps = HTMLAttributes<HTMLDivElement> &
  VariantProps<typeof badgeVariants> & {
    /**
     * `span` where the badge sits inside inline content (a tooltip's trigger); `button` for a
     * badge that is a keyboard stop of its own (ExplainedBadge `focusable`: it opens its tooltip).
     */
    as?: 'div' | 'span' | 'button';
  };
