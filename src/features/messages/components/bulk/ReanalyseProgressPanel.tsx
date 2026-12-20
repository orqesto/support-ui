import { X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Progress } from '@/components/ui/Progress';
import { Spinner } from '@/components/ui/Spinner';
import type { ReanalyseProgressState } from '../../hooks/useReanalyseProgress';
import { describeReanalyseProgress } from './reanalyseEta';

/**
 * A bulk Reanalyse's progress, above the bulk action bar at the bottom of the thread list (BulkDock)
 * while it runs: a bar, "12 of 40 done · about 3 min left", and Hide. Each thread still shows its own result when it finishes;
 * this only says how far the whole run has got. Absent when nothing is tracked or the server has
 * no progress route.
 */
export const ReanalyseProgressPanel = ({ state }: { state: ReanalyseProgressState }) => {
  if (!state.active) return null;
  const { progress, samples, failed } = state;
  const finished = progress !== null && progress.pending === 0;
  let line = 'Checking how far the Reanalyse has got…';
  if (failed)
    line =
      'The progress of the Reanalyse could not be checked. Each thread still shows its result.';
  else if (progress) line = describeReanalyseProgress(progress, samples);
  return (
    <Card
      variant="elevated"
      className="w-80 max-w-full space-y-1.5 p-3"
      data-testid="reanalyse-progress"
    >
      <div className="flex gap-2 items-center justify-between">
        <span className="flex gap-2 items-center text-sm font-medium">
          {!finished && !failed && <Spinner size={14} />}
          {finished ? 'Reanalyse finished' : 'Reanalysing threads'}
        </span>
        <Button
          variant="ghost"
          size="sm"
          onClick={state.dismiss}
          aria-label="Hide Reanalyse progress"
        >
          <X className="w-4 h-4" />
        </Button>
      </div>
      {progress && (
        <Progress
          value={progress.done}
          max={Math.max(progress.total, 1)}
          aria-label="Reanalyse progress"
          variant={finished ? 'success' : 'default'}
        />
      )}
      {/* The live region is this line only: it carries every change ("12 of 40 done …", the
          finished sentence, the failure). The whole card, with its Hide button, would be read
          out again on each 10 s check. */}
      <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
        {line}
      </p>
    </Card>
  );
};
