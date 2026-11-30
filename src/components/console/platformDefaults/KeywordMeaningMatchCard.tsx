import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Toggle } from '@/components/ui/Toggle';
import { useUpdatePlatformDrafts } from '@/hooks/usePlatformSettings';
import type {
  KeywordMeaningMatchInput,
  KeywordMeaningMatchSetting,
} from '@/services/keywordMeaningMatch.settings';
import { SourceBadge } from './SourceBadge';

export const KEYWORD_MEANING_MATCH_NOT_DEPLOYED =
  'Matching keyword rules by meaning arrives with the next backend release.';

/** A whole number inside the server's own bounds, or the words for what is wrong. */
const maxRulesError = (typed: string, min: number, max: number): string | null => {
  const value = Number(typed.trim());
  return typed.trim() !== '' && Number.isInteger(value) && value >= min && value <= max
    ? null
    : `Enter a whole number from ${min} to ${max}.`;
};

const Settings = ({ setting }: { setting: KeywordMeaningMatchSetting }) => {
  const save = useUpdatePlatformDrafts();
  const [enabled, setEnabled] = useState<boolean | undefined>(undefined);
  const [maxRules, setMaxRules] = useState<string | undefined>(undefined);
  const { min, max } = setting.maxRules;
  const error = maxRules === undefined ? null : maxRulesError(maxRules, min, max);
  const changed: KeywordMeaningMatchInput = {};
  if (enabled !== undefined && enabled !== setting.enabled.value) changed.enabled = enabled;
  if (maxRules !== undefined && !error && Number(maxRules) !== setting.maxRules.value)
    changed.maxRules = Number(maxRules);
  const isOn = enabled ?? setting.enabled.value;
  const unsaved = Object.keys(changed).length > 0;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        A keyword rule that has a description also answers an email that means the same, in any
        language, even with none of its keywords. Nothing changes for a workspace until an admin
        writes a description on a rule. Off: rules match their keywords only.
      </p>
      <div className="flex gap-3 items-center">
        <Toggle
          checked={isOn}
          onChange={setEnabled}
          label={isOn ? 'On' : 'Off'}
          ariaLabel="Match rules by meaning"
        />
        <SourceBadge source={setting.enabled.source} />
      </div>
      <div className="space-y-1">
        <div className="flex gap-3 items-end">
          <div className="flex-1 min-w-0">
            <Input
              type="number"
              label="Described rules shown to one email's analysis"
              min={min}
              max={max}
              step={1}
              value={maxRules ?? String(setting.maxRules.value)}
              error={error ?? undefined}
              onChange={(event) => setMaxRules(event.target.value)}
            />
          </div>
          <SourceBadge source={setting.maxRules.source} />
        </div>
        <p className="text-xs text-muted-foreground">
          Each described rule adds to the cost of every analysed email of its workspace. Allowed{' '}
          {min} to {max}.
        </p>
      </div>
      <div className="flex gap-3 items-center">
        <Button
          disabled={save.isPending || Boolean(error) || !unsaved}
          onClick={() =>
            save.mutate(
              { keywordMeaningMatch: changed },
              {
                onSuccess: () => {
                  setEnabled(undefined);
                  setMaxRules(undefined);
                },
              }
            )
          }
        >
          Save matching by meaning
        </Button>
        {unsaved && <span className="text-xs text-warning">Not saved yet</span>}
      </div>
    </div>
  );
};

/** Platform Defaults → Match rules by meaning (BE 2026-11-30): one partial PUT /settings/drafts. */
export const KeywordMeaningMatchCard = ({
  setting,
}: {
  setting: KeywordMeaningMatchSetting | undefined;
}) => (
  <Card data-config-card="Match rules by meaning">
    <CardHeader>
      <CardTitle className="flex gap-2 items-center text-xl">
        <Sparkles className="w-5 h-5" />
        Match rules by meaning
      </CardTitle>
    </CardHeader>
    <CardContent>
      {setting ? (
        <Settings setting={setting} />
      ) : (
        <p className="text-sm text-muted-foreground">{KEYWORD_MEANING_MATCH_NOT_DEPLOYED}</p>
      )}
    </CardContent>
  </Card>
);
