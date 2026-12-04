import type { ReactNode } from 'react';
import { useWakeCheck } from '@/components/shared/useWakeCheck';
import { ticketService } from '@/features/tickets/services/ticket.service';
import type { Ticket } from '@/types';

/** Writes that decide nothing about the ticket. */
const HARMLESS = /^\/(comments|attachments|drafts|compose-update|replies\/preview)/;

export const concernsTicket = (id: number, path: string): boolean => {
  const own = `/api/tickets/${id}`;
  if (path === own || path === `/api/assignments/tickets/${id}/assign`) return true;
  return path.startsWith(`${own}/`) && !HARMLESS.test(path.slice(own.length));
};

/**
 * The open ticket's two questions: a colleague is writing a reply (useWritingGuard), and the ticket
 * changed while this tab was idle (lib/wakeCheck: it is read again at the first input).
 */
export const useTicketGuards = <Guard extends { dialog: ReactNode }>(
  writing: Guard,
  ticket: Ticket,
  onRefresh: (() => void | Promise<void>) | undefined
): Guard => {
  const wakeDialog = useWakeCheck({
    concerns: (path) => concernsTicket(ticket.id, path),
    check: async () => {
      const now = (await ticketService.getById(ticket.id)).data;
      if (!now || now.updatedAt === ticket.updatedAt) return null;
      await onRefresh?.();
      return 'This ticket changed';
    },
  });
  return {
    ...writing,
    dialog: (
      <>
        {writing.dialog}
        {wakeDialog}
      </>
    ),
  };
};
