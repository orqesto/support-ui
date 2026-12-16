import { useState } from 'react';
import type { CustomApiConnection, CustomApiEndpoint } from '@/features/custom-api/shell';
import { BotStatusFields, useBotStatus } from './BotStatusFields';
import type { EndpointInitial } from './endpointWizardProps';
import { NoMatchHintField, useNoMatchHint } from './NoMatchHintField';
import { ReferenceNameField } from './ReferenceNameField';
import { useReferenceName } from './useReferenceName';

/**
 * The words agents read about a lookup that the ADMIN writes: the reference name (D4) and, since
 * 2026-10-21, what to tell the agent when nothing is found. One hook and one block so the wizard
 * (at its line ceiling) carries both with a single payload spread.
 */
export const useAgentWords = (
  endpoint: CustomApiEndpoint | undefined,
  initial: EndpointInitial | undefined,
  paramSource: string
) => {
  const reference = useReferenceName(endpoint, initial, paramSource);
  const noMatchHint = useNoMatchHint(endpoint, initial);
  // ODL-25 (2026-11-05): what the Telegram bot may tell a customer — the status, by number.
  const bot = useBotStatus(endpoint);
  /**
   * The lookup AS SAVED, which the bot block reads (its blockers are the backend's). ⛔ Not the
   * page's `endpoint` prop: that stays undefined for a lookup the first Test created, because the
   * editor is not remounted (the admin's unsaved fields would go), so the switch only appeared
   * after Save and reopening (owner, 2026-12-16: it must appear after the first Test).
   */
  const [saved, setSaved] = useState(endpoint);
  const noteSaved = (view: CustomApiConnection, id: number) =>
    setSaved((before) => view.endpoints.find((one) => one.id === id) ?? before);
  return {
    reference,
    noMatchHint,
    bot,
    endpoint: saved,
    noteSaved,
    payload: { ...reference.payload, ...noMatchHint.payload, ...bot.payload },
  };
};

export type AgentWords = ReturnType<typeof useAgentWords>;

/**
 * ⛔ The hint and the bot switch appear once the lookup EXISTS (an edit, or after the first Test,
 * which saves it) — the same "later step" rule as roles and formats: a new lookup starts with a
 * name, an address and nothing else. Hidden, the hint's box is blank and the switch is off, so a
 * new lookup is created with no hint (null), the bot off, and loses nothing.
 */
export const AgentWordsFields = ({ words, saved }: { words: AgentWords; saved: boolean }) => (
  <>
    <ReferenceNameField reference={words.reference} />
    {saved && <NoMatchHintField hint={words.noMatchHint} />}
    {saved && <BotStatusFields bot={words.bot} endpoint={words.endpoint} />}
  </>
);
