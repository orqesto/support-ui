import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ThreadBubble } from '../ThreadBubble';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';

const MAIL =
  '<div style="background-image:url(https://c.example/bg.png)">' +
  '<p>Hello</p><img src="https://c.example/a.png" alt="remote"><img src="cid:logo1" alt="logo"></div>';
const show = (html = MAIL) =>
  render(<ThreadBubble content="Hello" html={html} isAgent={false} eventId={7} />).container;

afterEach(() => useHipaaModeStore.setState({ hipaaMode: false, settled: false }));

describe('pictures in mail', () => {
  it('on: remote pictures are not asked for, a note says so, and cid pictures stay', () => {
    useHipaaModeStore.setState({ hipaaMode: true, settled: true });
    const root = show();
    expect(root.innerHTML).not.toContain('c.example');
    expect(root.querySelectorAll('img')).toHaveLength(1);
    expect(root.querySelector('img')?.getAttribute('src')).toContain('?cid=logo1');
    expect(screen.getByRole('note').textContent).toContain('Off in HIPAA mode');
    expect(screen.getByText('Hello')).toBeInTheDocument();
  });
  it('on: a mail with no remote picture has no note', () => {
    useHipaaModeStore.setState({ hipaaMode: true, settled: true });
    show('<p>Hello <img src="cid:logo1"></p>');
    expect(screen.queryByRole('note')).toBeNull();
  });
  it('off: every picture goes through our server and there is no note', () => {
    const root = show();
    expect(root.querySelectorAll('img')).toHaveLength(2);
    expect(root.innerHTML).toContain('image?src=https%3A%2F%2Fc.example%2Fa.png');
    expect(screen.queryByRole('note')).toBeNull();
  });
});
