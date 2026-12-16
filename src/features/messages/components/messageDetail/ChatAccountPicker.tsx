import { Select } from '@/components/ui/Select';
import type { ChatReplyAccount } from '@/services/message.service';

const ROW_LABEL = 'w-14 shrink-0 text-xs text-muted-foreground';

export type ChatAccountPickerProps = {
  /** The email accounts the agent may send this chat's first reply from. */
  sources: ChatReplyAccount['sources'];
  /** The account the reply goes from now (the agent's pick, else the widget's); null = none yet. */
  value: number | null;
  onChange: (sourceId: number) => void;
  disabled?: boolean;
};

/** How an account reads in the list: its name and its address, when the two differ. */
export const chatAccountLabel = (source: ChatReplyAccount['sources'][number]): string => {
  const { name, address } = source;
  if (!address) return name || `Account ${source.id}`;
  if (!name || name.toLowerCase() === address.toLowerCase()) return address;
  return `${name} (${address})`;
};

/**
 * "From" in the reply box of a website chat that has no email account yet (owner 2026-12-06): the
 * accounts the agent may send from, preset to the chat widget's. The first reply saves the choice
 * on the chat, so later replies go from it and this picker is not shown again.
 */
export function ChatAccountPicker({ sources, value, onChange, disabled }: ChatAccountPickerProps) {
  return (
    <div className="flex items-center gap-1.5 px-2 pt-2">
      <span className={ROW_LABEL}>From</span>
      <Select
        aria-label="Email account"
        size="sm"
        className="flex-1"
        placeholder="Choose an email account"
        value={value === null ? undefined : String(value)}
        onChange={(next) => {
          const sourceId = Number(next);
          if (Number.isInteger(sourceId) && sourceId > 0) onChange(sourceId);
        }}
        disabled={disabled}
        options={sources.map((source) => ({
          value: String(source.id),
          label: chatAccountLabel(source),
        }))}
      />
    </div>
  );
}
