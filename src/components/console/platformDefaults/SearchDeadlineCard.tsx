import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Toggle } from '@/components/ui/Toggle';
import { useUpdatePlatformSearchDeadline } from '@/hooks/usePlatformSettings';
import type { PlatformSettings } from '@/services/platformSettings.service';
import { SEARCH_DEADLINE_BOUNDS } from '@/services/searchDeadlineSettings';

export const SEARCH_DEADLINE_NOT_DEPLOYED =
  'This server does not have this setting yet — it arrives with the next backend release.';

/** A whole number inside the bounds, or null — the same rule the backend validates by. */
const asMs = (text: string, bounds: { min: number; max: number }): number | null => {
  const value = Number(text);
  return text.trim() !== '' && Number.isInteger(value) && value >= bounds.min && value <= bounds.max
    ? value
    : null;
};

/**
 * Platform Defaults → Search time limit (`searchRequestDeadline`): when on, one thread search
 * request stops its extra reads (count, scope, snippets) at the limit and still returns the page,
 * which gets at least its floor. The list then says "The result may be incomplete" with "Load all
 * results". Absent from an older backend's settings, and then nothing here can be edited.
 */
export const SearchDeadlineCard = ({
  setting,
}: {
  setting: PlatformSettings['searchRequestDeadline'];
}) => {
  const save = useUpdatePlatformSearchDeadline();
  const [enabled, setEnabled] = useState(setting?.enabled ?? false);
  const [budget, setBudget] = useState(String(setting?.budgetMs ?? ''));
  const [floor, setFloor] = useState(String(setting?.pageFloorMs ?? ''));
  // Re-seed when the saved values arrive or change (the query refetches after a save).
  useEffect(() => {
    setEnabled(setting?.enabled ?? false);
    setBudget(String(setting?.budgetMs ?? ''));
    setFloor(String(setting?.pageFloorMs ?? ''));
  }, [setting?.enabled, setting?.budgetMs, setting?.pageFloorMs]);
  const budgetMs = asMs(budget, SEARCH_DEADLINE_BOUNDS.budgetMs);
  const pageFloorMs = asMs(floor, SEARCH_DEADLINE_BOUNDS.pageFloorMs);
  return (
    <Card data-config-card="Search time limit">
      <CardHeader>
        <CardTitle className="flex gap-2 items-center text-xl">
          <Timer className="w-5 h-5" />
          Search time limit
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!setting ? (
          <p className="text-sm text-muted-foreground">{SEARCH_DEADLINE_NOT_DEPLOYED}</p>
        ) : (
          <>
            <div className="flex gap-4 justify-between items-start">
              <p className="text-sm text-muted-foreground">
                When on, a thread search stops its extra reads (count, scope, snippets) at the limit
                and still shows the page. The list then says the result may be incomplete and offers
                Load all results.
              </p>
              <Toggle
                checked={enabled}
                onChange={setEnabled}
                label={enabled ? 'On' : 'Off'}
                disabled={save.isPending}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                type="number"
                min={SEARCH_DEADLINE_BOUNDS.budgetMs.min}
                max={SEARCH_DEADLINE_BOUNDS.budgetMs.max}
                step={1}
                label="Request time limit (ms, 500–10000)"
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
              />
              <Input
                type="number"
                min={SEARCH_DEADLINE_BOUNDS.pageFloorMs.min}
                max={SEARCH_DEADLINE_BOUNDS.pageFloorMs.max}
                step={1}
                label="Time always left for the page (ms, 100–5000)"
                value={floor}
                onChange={(event) => setFloor(event.target.value)}
              />
            </div>
            <Button
              disabled={save.isPending || budgetMs === null || pageFloorMs === null}
              onClick={() => {
                if (budgetMs !== null && pageFloorMs !== null) {
                  save.mutate({ enabled, budgetMs, pageFloorMs });
                }
              }}
            >
              Save
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
};
