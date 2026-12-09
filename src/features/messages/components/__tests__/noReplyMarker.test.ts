import { describe, expect, it } from 'vitest';
import { readNoReplyMarker } from '../noReplyMarker';

describe('readNoReplyMarker kind', () => {
  it('reads the not_asked_of_us kind', () => {
    expect(readNoReplyMarker({ noReplyNeeded: { eventId: 5, kind: 'not_asked_of_us' } })).toEqual({
      eventId: 5,
      kind: 'not_asked_of_us',
    });
  });

  it.each([['thanks'], [''], [7], [null], [{}]])('ignores other kind %j (plain marker)', (kind) => {
    expect(readNoReplyMarker({ noReplyNeeded: { eventId: 5, kind } })).toEqual({ eventId: 5 });
  });

  it('control: no kind (older backend) and no marker still read as before', () => {
    expect(readNoReplyMarker({ noReplyNeeded: { eventId: 5 } })).toEqual({ eventId: 5 });
    expect(
      readNoReplyMarker({ noReplyNeeded: { eventId: '5', kind: 'not_asked_of_us' } })
    ).toBeNull();
    expect(readNoReplyMarker({})).toBeNull();
  });
});
