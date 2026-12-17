/** The help above a filter's values: a string stays one paragraph, a list is one line per entry. */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { FilterHelp } from '../FilterHelp';

afterEach(cleanup);

describe('FilterHelp', () => {
  it('draws a plain string as one paragraph, no list', () => {
    render(<FilterHelp help="Pick one — it matches." label="Pick" className="x" />);
    const para = screen.getByText('Pick one — it matches.');
    expect(para.tagName).toBe('P');
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('draws a list as one line per entry, in a bounded box with its own scroll', () => {
    render(<FilterHelp help={['A — one', 'B — two', 'C — three']} label="Pick" className="x" />);
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'A — one',
      'B — two',
      'C — three',
    ]);
    const list = screen.getByRole('list');
    expect(list.tagName).toBe('UL');
    // The scroller is the focusable, labelled region, so a keyboard can scroll it.
    const region = screen.getByRole('region', { name: 'Pick help' });
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(region.className).toContain('max-h-36');
    expect(region.className).toContain('overflow-y-auto');
    expect(region.contains(list)).toBe(true);
  });
});
