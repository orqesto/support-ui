import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { getErrorStatus } from '@/lib/errorMessages';
import {
  teamBuilderService,
  type PresetRule,
  type PresetView,
} from '../../services/teamBuilder.service';
import { TEAM_FLOW_LABELS } from './teamLabels';

const SHOW_TEXT = 'Show the rules';
const HIDE_TEXT = 'Hide the rules';
const FAILED_TEXT = 'The rules could not be listed.';
/** An older backend has no preview yet (404): say so plainly, the apply itself still works. */
const NOT_YET_TEXT = 'The list of rules is not available yet.';
const EMPTY_TEXT = 'This preset has no rules.';
const WIDE_LABEL = 'Whole workspace';
const WIDE_TEXT = 'Rules marked "Whole workspace" apply to every team, not only this one.';

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

const byFlow = (items: PresetRule[]): [string, PresetRule[]][] => {
  const groups = new Map<string, PresetRule[]>();
  for (const item of items) groups.set(item.flow, [...(groups.get(item.flow) ?? []), item]);
  return [...groups.entries()];
};

/**
 * The rules a preset would copy, listed on request before it is applied: by rule family, with a
 * mark on the rules that are written for the whole workspace. Reads only.
 */
export const PresetRules = ({ preset }: { preset: PresetView }) => {
  const [open, setOpen] = useState(false);
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['team-preset-rules', preset.scope, preset.id],
    queryFn: () => teamBuilderService.previewPreset({ scope: preset.scope, id: preset.id }),
    enabled: open,
    retry: false,
  });
  const left = data ? data.retired + data.missing : 0;
  return (
    <div className="space-y-2" data-testid="preset-rules">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        {open ? HIDE_TEXT : SHOW_TEXT}
      </Button>
      {open && isLoading && <Spinner />}
      {open && isError && (
        <p className="text-xs text-muted-foreground">
          {getErrorStatus(error) === 404 ? NOT_YET_TEXT : FAILED_TEXT}
        </p>
      )}
      {open && data && (
        <div className="space-y-2">
          {data.items.length === 0 && <p className="text-xs text-muted-foreground">{EMPTY_TEXT}</p>}
          {byFlow(data.items).map(([flow, rules]) => (
            <div key={flow} className="space-y-1">
              <p className="text-xs font-medium">
                {TEAM_FLOW_LABELS[flow] ?? flow} ({rules.length})
              </p>
              <ul className="space-y-1">
                {rules.map((rule, index) => (
                  // A preset may hold two rules with one name: the position tells them apart.
                  // eslint-disable-next-line react/no-array-index-key
                  <li key={`${rule.name}:${index}`} className="text-xs text-muted-foreground">
                    <span className="text-foreground">{rule.name}</span>
                    {rule.workspaceWide && (
                      <Badge variant="warning" className="ml-2">
                        {WIDE_LABEL}
                      </Badge>
                    )}
                    {(rule.preview ?? rule.description) && (
                      <span className="block break-words">{rule.preview ?? rule.description}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {data.items.some((rule) => rule.workspaceWide) && (
            <p className="text-xs text-muted-foreground">{WIDE_TEXT}</p>
          )}
          {left > 0 && (
            <p className="text-xs text-muted-foreground">
              {plural(left, 'rule is', 'rules are')} left out: no longer in the library.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
