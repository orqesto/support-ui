import { expect, it } from 'vitest';
import { concernsTicket } from '../useTicketGuards';

it('which writes are about the open ticket', () => {
  expect(concernsTicket(5, '/api/tickets/5')).toBe(true);
  expect(concernsTicket(5, '/api/tickets/5/replies')).toBe(true);
  expect(concernsTicket(5, '/api/assignments/tickets/5/assign')).toBe(true);
  expect(concernsTicket(5, '/api/tickets/5/comments')).toBe(false);
  expect(concernsTicket(5, '/api/tickets/55')).toBe(false);
});
