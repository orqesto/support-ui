import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Textarea';
import { EXAMPLE_MAX, MAX_EXAMPLES } from './teamLabels';

type Props = { value: string[]; onChange: (next: string[]) => void };

const HINT_ID = 'team-examples-hint';

/** Up to three example emails a team should get, as typed (the caller cleans them). */
export const ExampleEmails = ({ value, onChange }: Props) => {
  const addButton = useRef<HTMLButtonElement>(null);
  const lastText = useRef<HTMLTextAreaElement>(null);
  // Where the keyboard goes after an add or a remove: the pressed button may be gone.
  const [focus, setFocus] = useState<'last' | 'add' | null>(null);
  useEffect(() => {
    if (focus === 'last') lastText.current?.focus();
    if (focus === 'add') addButton.current?.focus();
    if (focus) setFocus(null);
  }, [focus]);

  return (
    <div role="group" aria-labelledby="team-examples-title" className="space-y-2">
      <h3 id="team-examples-title" className="text-sm font-medium">
        Example emails
      </h3>
      <p id={HINT_ID} className="text-xs text-muted-foreground">
        Optional, up to {MAX_EXAMPLES}. Paste emails this team should get. The AI reads the first
        200 characters of each.
      </p>
      {value.map((text, index) => (
        // The rows have no id of their own and hold no state, so the position is their key.
        <div key={`example-${index + 1}`} className="space-y-1">
          <Textarea
            ref={index === value.length - 1 ? lastText : undefined}
            aria-label={`Example email ${index + 1}`}
            aria-describedby={HINT_ID}
            rows={3}
            maxLength={EXAMPLE_MAX}
            value={text}
            onChange={(event) =>
              onChange(value.map((one, at) => (at === index ? event.target.value : one)))
            }
          />
          <div className="flex gap-2 justify-between items-center">
            <p className="text-xs text-muted-foreground">
              {text.length} of {EXAMPLE_MAX} characters
            </p>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Remove example email ${index + 1}`}
              onClick={() => {
                onChange(value.filter((_, at) => at !== index));
                setFocus('add');
              }}
            >
              Remove
            </Button>
          </div>
        </div>
      ))}
      {value.length < MAX_EXAMPLES && (
        <Button
          ref={addButton}
          variant="outline"
          size="sm"
          onClick={() => {
            onChange([...value, '']);
            setFocus('last');
          }}
        >
          Add an example
        </Button>
      )}
    </div>
  );
};
