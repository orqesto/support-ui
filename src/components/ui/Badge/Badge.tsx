import { cn } from '@/lib/utils';
import { getBadgeClasses } from './badge.styles';
import type { BadgeProps } from './badge.types';

export const Badge = ({ className, variant, size, as = 'div', ...props }: BadgeProps) => {
  // The props are the element-neutral HTML attributes (a `button` gets its `type` from the caller).
  const Tag = as as 'div';
  return <Tag className={cn(getBadgeClasses(variant, size), className)} {...props} />;
};
