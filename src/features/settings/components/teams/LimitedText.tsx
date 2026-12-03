import { useState, type Ref } from 'react';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { aiReadsText, cutText } from './teamLabels';

type Props = {
  id?: string;
  label?: string;
  ariaLabel?: string;
  /** Id of a text that explains the field. */
  describedBy?: string;
  value: string;
  max: number;
  onChange: (next: string) => void;
  /** Lines of a multi-line field; left out = one line. */
  rows?: number;
  placeholder?: string;
  textRef?: Ref<HTMLTextAreaElement>;
  inputRef?: Ref<HTMLInputElement>;
  /** The AI reads only this many characters; said once the text is longer. */
  aiReads?: number;
  counter?: boolean;
};

/**
 * A text field with a limit that says when it cut a long paste (the browser's own `maxlength` cuts
 * in silence, and may cut an emoji in half).
 */
export const LimitedText = ({
  id,
  label,
  ariaLabel,
  describedBy,
  value,
  max,
  onChange,
  rows,
  placeholder,
  textRef,
  inputRef,
  aiReads,
  counter = true,
}: Props) => {
  // The text a cut left; another value (typed, or another row's) has not been cut.
  const [cutResult, setCutResult] = useState<string | null>(null);
  const field = {
    id,
    label,
    'aria-label': ariaLabel,
    'aria-describedby': describedBy,
    value,
    placeholder,
    onChange: (event: { target: { value: string } }) => {
      const typed = event.target.value;
      const kept = cutText(typed, max);
      setCutResult(kept === typed ? null : kept);
      onChange(kept);
    },
  };
  return (
    <div className="space-y-1">
      {rows === undefined ? (
        <Input ref={inputRef} {...field} />
      ) : (
        <Textarea ref={textRef} rows={rows} {...field} />
      )}
      {counter && (
        <p className="text-xs text-muted-foreground">{`${value.length} of ${max} characters`}</p>
      )}
      <div aria-live="polite">
        {cutResult !== null && cutResult === value && (
          <p className="text-xs text-warning">{`It was cut to ${value.length} characters.`}</p>
        )}
        {aiReads !== undefined && value.trim().length > aiReads && (
          <p className="text-xs text-warning">{aiReadsText(aiReads)}</p>
        )}
      </div>
    </div>
  );
};
