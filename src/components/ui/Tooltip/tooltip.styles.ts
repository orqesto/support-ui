import { cva, type VariantProps } from 'class-variance-authority';

// Styled to read like the native browser tooltip (slightly translucent dark
// charcoal box, light text, subtle shadow, no arrow). Positioning is handled
// by the component via a body-level portal + inline `position: fixed`, so
// the `side` variant carries no class-level effect — it exists only to keep
// the typed prop on TooltipProps for the JS positioning logic to consume.
export const tooltipVariants = cva(
  'z-[9999] text-background bg-foreground/95 rounded shadow-md pointer-events-none transition-opacity duration-150',
  {
    variants: {
      side: {
        top: '',
        bottom: '',
        left: '',
        right: '',
      },
      // A long note wraps at a width that never depends on where the tip sits (so the edge clamp
      // in Tooltip.tsx stays one measurement): max-content, capped to the viewport.
      wrap: {
        true: 'w-max max-w-[min(20rem,calc(100vw-8px))] whitespace-normal',
        false: 'whitespace-nowrap',
      },
      size: {
        sm: 'text-[11px] px-2 py-1',
        md: 'text-xs px-2.5 py-1',
        lg: 'text-sm px-3 py-1.5',
      },
    },
    defaultVariants: {
      side: 'top',
      size: 'md',
      wrap: false,
    },
  }
);

export type TooltipVariantsType = VariantProps<typeof tooltipVariants>;

export const getTooltipClasses = (
  side?: TooltipVariantsType['side'],
  size?: TooltipVariantsType['size'],
  wrap?: TooltipVariantsType['wrap']
) => tooltipVariants({ side, size, wrap });
