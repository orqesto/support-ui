import { Select } from '@/components/ui/Select';

const ROW_LABEL = 'w-14 shrink-0 text-xs text-muted-foreground';

export type ReplyFromPickerProps = {
  /** The mailbox's own addresses, main first. */
  options: string[];
  /** What the reply goes from now (the preset until the agent picks). */
  value: string | null;
  onChange: (address: string) => void;
  disabled?: boolean;
};

/**
 * "From" in the reply composer: shown only when there is a choice (two addresses or more) — a
 * mailbox with one address, a chat channel or a Compose-started thread with none has nothing to
 * pick, and the reply goes from the server's default.
 */
export function ReplyFromPicker({ options, value, onChange, disabled }: ReplyFromPickerProps) {
  if (options.length < 2) return null;
  return (
    <div className="flex items-center gap-1.5 px-2 pt-2">
      <span className={ROW_LABEL}>From</span>
      <Select
        aria-label="From"
        size="sm"
        className="flex-1"
        value={value ?? options[0]}
        onChange={(next) => {
          if (typeof next === 'string' && next) onChange(next);
        }}
        disabled={disabled}
        options={options.map((address) => ({ value: address, label: address }))}
      />
    </div>
  );
}
