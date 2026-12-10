import type { VariantProps } from 'class-variance-authority';
import type { badgeVariants } from './badge.styles';
import type { HTMLAttributes } from 'react';

export type BadgeProps = HTMLAttributes<HTMLDivElement> &
  VariantProps<typeof badgeVariants> & {
    /** `span` where the badge sits inside inline content (a tooltip's trigger). */
    as?: 'div' | 'span';
  };
