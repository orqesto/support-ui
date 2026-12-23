import { useState } from 'react';
import { Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Toggle } from '@/components/ui/Toggle';
import { useUpdatePlatformDrafts } from '@/hooks/usePlatformSettings';
import type {
  DraftFileTextInput,
  DraftFileTextNumber,
  DraftFileTextSetting,
} from '@/services/draftFileText.settings';
import { SourceBadge } from './SourceBadge';

export const DRAFT_FILE_TEXT_NOT_DEPLOYED =
  'AI drafts reading attached files arrives with the next backend release.';

const fmt = (num: number) => num.toLocaleString('en-US');

/** A whole number inside the server's own bounds, or the words for what is wrong. */
const boundedError = (typed: string, min: number, max: number): string | null => {
  const value = Number(typed.trim());
  return typed.trim() !== '' && Number.isInteger(value) && value >= min && value <= max
    ? null
    : `Enter a whole number from ${fmt(min)} to ${fmt(max)}.`;
};

/** Each number: its label (with the unit) and what it does, in plain words for an admin. */
const NUMBERS: { key: DraftFileTextNumber; label: string; help: string }[] = [
  {
    key: 'waitSeconds',
    label: 'Stored draft waits for a file still being read (seconds)',
    help: 'The draft written when an email arrives waits this long for its files to be read, checking once a minute, then is written anyway and says a file is still being read. 0 = never waits. Pressing AI draft, compose and auto-replies never wait.',
  },
  {
    key: 'chatWaitSeconds',
    label: 'Chat bot waits for a file still being read (seconds)',
    help: 'The chat bot waits this long for a file of the message it answers, then answers anyway and says the file arrived and is still being read. 0 = never waits.',
  },
  {
    key: 'longFileRankMs',
    label: 'Time to pick the parts of a long file (milliseconds)',
    help: 'A file longer than the writer reads: the parts closest to the question are picked within this time. Past it, or at 0 (off), the writer gets the start of the file.',
  },
];

const Settings = ({ setting }: { setting: DraftFileTextSetting }) => {
  const save = useUpdatePlatformDrafts();
  const [enabled, setEnabled] = useState<boolean | undefined>(undefined);
  const [typed, setTyped] = useState<Partial<Record<DraftFileTextNumber, string>>>({});
  const errors = Object.fromEntries(
    NUMBERS.map(({ key }) => {
      const text = typed[key];
      return [
        key,
        text === undefined ? null : boundedError(text, setting[key].min, setting[key].max),
      ];
    })
  ) as Record<DraftFileTextNumber, string | null>;
  const hasError = NUMBERS.some(({ key }) => errors[key]);
  const changed: DraftFileTextInput = {};
  if (enabled !== undefined && enabled !== setting.enabled.value) changed.enabled = enabled;
  for (const { key } of NUMBERS) {
    const text = typed[key];
    if (text !== undefined && !errors[key] && Number(text) !== setting[key].value)
      changed[key] = Number(text);
  }
  const isOn = enabled ?? setting.enabled.value;
  const unsaved = Object.keys(changed).length > 0;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        On: AI drafts, auto-replies and the chat bot get the text already read from the
        customer&apos;s attached files (up to 8,000 characters of each file and 12,000 in all, fixed
        in this release). Off: they get the file names only. For every workspace; a workspace with
        AI drafts off still gets no drafts.
      </p>
      <div className="flex gap-3 items-center">
        <Toggle
          checked={isOn}
          onChange={setEnabled}
          label={isOn ? 'On' : 'Off'}
          ariaLabel="AI drafts read attached files"
        />
        <SourceBadge source={setting.enabled.source} />
      </div>
      {NUMBERS.map(({ key, label, help }) => (
        <div key={key} className="space-y-1">
          <div className="flex gap-3 items-end">
            <div className="flex-1 min-w-0">
              <Input
                type="number"
                label={label}
                min={setting[key].min}
                max={setting[key].max}
                step={1}
                value={typed[key] ?? String(setting[key].value)}
                error={errors[key] ?? undefined}
                onChange={(event) => setTyped((prev) => ({ ...prev, [key]: event.target.value }))}
              />
            </div>
            <SourceBadge source={setting[key].source} />
          </div>
          <p className="text-xs text-muted-foreground">
            {help} Allowed {fmt(setting[key].min)} to {fmt(setting[key].max)}.
          </p>
        </div>
      ))}
      <div className="flex gap-3 items-center">
        <Button
          disabled={save.isPending || hasError || !unsaved}
          onClick={() =>
            save.mutate(
              { draftFileText: changed },
              {
                onSuccess: () => {
                  setEnabled(undefined);
                  setTyped({});
                },
              }
            )
          }
        >
          Save file reading
        </Button>
        {unsaved && <span className="text-xs text-warning">Not saved yet</span>}
      </div>
    </div>
  );
};

/** Platform Defaults → AI drafts read attached files (BE 2026-12-21): one partial PUT /settings/drafts. */
export const DraftFileTextCard = ({ setting }: { setting: DraftFileTextSetting | undefined }) => (
  <Card data-config-card="AI drafts read attached files">
    <CardHeader>
      <CardTitle className="flex gap-2 items-center text-xl">
        <Paperclip className="w-5 h-5" />
        AI drafts read attached files
      </CardTitle>
    </CardHeader>
    <CardContent>
      {setting ? (
        <Settings setting={setting} />
      ) : (
        <p className="text-sm text-muted-foreground">{DRAFT_FILE_TEXT_NOT_DEPLOYED}</p>
      )}
    </CardContent>
  </Card>
);
