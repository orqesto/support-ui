/** The load-test card's numbers in words. */
import { describe, expect, it } from 'vitest';
import { jobText, minutesText, numberIn, stepTimeLeft, toolText } from '../loadTestText';

const NOW = Date.parse('2026-12-30T12:00:00.000Z');
const progress = (done: number, startedMsAgo: number) => ({
  slug: 'lt-l-11',
  workspace: 1,
  workspaces: 7,
  step: 'threads',
  done,
  total: 1000,
  stepStartedAt: new Date(NOW - startedMsAgo).toISOString(),
});

describe('time left of a step', () => {
  it('comes from its own speed', () => {
    expect(stepTimeLeft(progress(250, 10 * 60_000), NOW)).toBe('30 min');
    expect(stepTimeLeft(progress(100, 10 * 60_000), NOW)).toBe('1 h 30 min');
  });
  it('is not guessed at the start, nor for a step that is done', () => {
    expect(stepTimeLeft(progress(0, 60_000), NOW)).toBeNull();
    expect(stepTimeLeft(progress(10, 5_000), NOW)).toBeNull();
    expect(stepTimeLeft(progress(1000, 60_000), NOW)).toBeNull();
  });
  it('is never "0 min"', () => {
    expect(minutesText(2_000)).toBe('1 min');
  });
});

it('a job that is waiting says for what; one that ended says nothing', () => {
  const job = {
    status: 'running' as const,
    startedAt: '',
    endedAt: null,
    error: null,
    kind: 'create' as const,
    scale: 'trial' as const,
    log: [],
    progress: null,
  };
  expect(jobText({ ...job, waiting: { for: 'lock' } }, NOW)).toMatch(/last step/);
  expect(jobText({ ...job, waiting: null }, NOW)).toBe('Starting');
  expect(jobText({ ...job, kind: 'remove', waiting: null }, NOW)).toMatch(/^Removing/);
  expect(jobText({ ...job, status: 'failed', waiting: null }, NOW)).toBeNull();
});

it('a tool that ends by time says when, one that ends by count how many', () => {
  const run = {
    status: 'running' as const,
    startedAt: '',
    endedAt: null,
    error: null,
    log: [],
    endsAt: null,
    progress: null,
  };
  expect(
    toolText(
      { ...run, settings: { minutes: 90 }, endsAt: new Date(NOW + 60 * 60_000).toISOString() },
      NOW
    )
  ).toBe('minutes 90 · ends in 1 h 0 min');
  expect(
    toolText({ ...run, settings: { messages: 1000 }, progress: { done: 10, total: 1000 } }, NOW)
  ).toBe('messages 1,000 · 10 of 1,000 sent');
  expect(toolText({ ...run, status: 'done', settings: { minutes: 2 } }, NOW)).toBe(
    'Last run: minutes 2'
  );
});

it.each([
  ['', null],
  ['0', null],
  ['721', null],
  ['1.5', null],
  ['abc', null],
  ['720', 720],
])('minutes "%s" → %s', (text, value) => {
  expect(numberIn(text, 1, 720)).toBe(value);
});
