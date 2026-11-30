import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Toggle } from '@/components/ui/Toggle';
import { useUpdatePlatformRouting } from '@/hooks/usePlatformSettings';
import type { PlatformSettings } from '@/services/platformSettings.service';
import {
  AI_TEAM_CHOICE_CONFIDENCE_SPEC,
  specFieldError,
  type PlatformRoutingInput,
} from '@/services/routingSettings';
import { ROUTING_NOT_DEPLOYED } from './RoutingProposalsCard';
import { SourceBadge } from './SourceBadge';

const Settings = ({ settings }: { settings: NonNullable<PlatformSettings['aiTeamChoice']> }) => {
  const save = useUpdatePlatformRouting();
  const [enabled, setEnabled] = useState<boolean | undefined>(undefined);
  const [confidence, setConfidence] = useState<string | undefined>(undefined);
  const spec = AI_TEAM_CHOICE_CONFIDENCE_SPEC;
  const error = confidence === undefined ? null : specFieldError(spec, confidence);
  const changed: PlatformRoutingInput = {};
  if (enabled !== undefined && enabled !== settings.aiTeamChoiceEnabled.value)
    changed.aiTeamChoiceEnabled = enabled;
  if (
    confidence !== undefined &&
    !error &&
    Number(confidence) !== settings.aiTeamChoiceMinConfidence.value
  )
    changed.aiTeamChoiceMinConfidence = Number(confidence);
  const isOn = enabled ?? settings.aiTeamChoiceEnabled.value;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        When the routing rules cannot place an email, the AI picks the team from the teams linked to
        its mailbox (when it has two or more). Only customer mail is offered (not suspicious or
        promotional mail), and each thread is asked once. Below the confidence, or when it is off,
        the email waits for a person to route it.
      </p>
      <div className="flex gap-3 items-center">
        <Toggle
          checked={isOn}
          onChange={setEnabled}
          label={isOn ? 'On' : 'Off'}
          ariaLabel="AI picks the team"
        />
        <SourceBadge source={settings.aiTeamChoiceEnabled.source} />
      </div>
      <div className="space-y-1">
        <div className="flex gap-3 items-end">
          <div className="flex-1 min-w-0">
            <Input
              type="number"
              label={spec.label}
              min={spec.min}
              max={spec.max}
              step="any"
              value={confidence ?? String(settings.aiTeamChoiceMinConfidence.value)}
              error={error ?? undefined}
              onChange={(event) => setConfidence(event.target.value)}
            />
          </div>
          <SourceBadge source={settings.aiTeamChoiceMinConfidence.source} />
        </div>
        <p className="text-xs text-muted-foreground">
          {spec.help} Default {spec.defaultValue}; allowed {spec.min} to {spec.max}.
        </p>
      </div>
      {Object.keys(changed).length > 0 && <p className="text-xs text-warning">Not saved yet</p>}
      <Button
        disabled={save.isPending || Boolean(error) || Object.keys(changed).length === 0}
        onClick={() =>
          save.mutate(changed, {
            onSuccess: () => {
              setEnabled(undefined);
              setConfidence(undefined);
            },
          })
        }
      >
        Save AI team choice
      </Button>
    </div>
  );
};

/** Platform Defaults → AI team choice (BE 2026-11-30): its switch and confidence, one PATCH. */
export const AiTeamChoiceCard = ({ settings }: { settings: PlatformSettings['aiTeamChoice'] }) => (
  <Card data-config-card="AI team choice">
    <CardHeader>
      <CardTitle className="flex gap-2 items-center text-xl">
        <Sparkles className="w-5 h-5" />
        AI team choice
      </CardTitle>
    </CardHeader>
    <CardContent>
      {settings ? (
        <Settings settings={settings} />
      ) : (
        <p className="text-sm text-muted-foreground">{ROUTING_NOT_DEPLOYED}</p>
      )}
    </CardContent>
  </Card>
);
