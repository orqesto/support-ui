/**
 * Tooltip `wrap` (round 20): a long note (a document's "Not yet checked" explanation, ~150
 * characters) wraps inside a width capped to the viewport instead of running off a narrow screen.
 * The cap is `w-max` + a max width, so the width never depends on where the tip sits (the edge
 * clamp measures it once). Every tooltip without the prop stays on one line.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { Button } from '@/components/ui/Button';
import { Tooltip } from '@/components/ui/Tooltip';

afterEach(cleanup);

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

const openTip = async (wrap?: boolean) => {
  render(
    // side="left": jsdom has no layout, and the top/bottom edge clamp never converges at 0×0.
    <Tooltip content="A long explanation" side="left" delayDuration={0} wrap={wrap}>
      <Button>chip</Button>
    </Tooltip>
  );
  act(() => screen.getByRole('button', { name: 'chip' }).focus());
  await settle();
  return screen.getByRole('tooltip');
};

describe('Tooltip wrap', () => {
  it('wraps, at most the viewport wide', async () => {
    const tip = await openTip(true);
    expect(tip).toHaveClass('whitespace-normal', 'w-max', 'max-w-[min(20rem,calc(100vw-8px))]');
    expect(tip).not.toHaveClass('whitespace-nowrap');
  });

  it('CONTROL: without it, one line as before', async () => {
    const tip = await openTip();
    expect(tip).toHaveClass('whitespace-nowrap');
    expect(tip).not.toHaveClass('whitespace-normal');
  });
});
