import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useUpdateConfluenceRemovalHold } from '@/hooks/usePlatformSettings';
import type { PlatformSettings } from '@/services/platformSettings.service';
import { SourceBadge } from './SourceBadge';

export const CONFLUENCE_REMOVAL_HOLD_NOT_DEPLOYED =
  'This server does not have this setting yet — it arrives with the next backend release.';

/** A whole number from 1 to 100, or null — the same rule the backend validates by. */
const asPercent = (text: string): number | null => {
  const value = Number(text);
  return text.trim() !== '' && Number.isInteger(value) && value >= 1 && value <= 100 ? value : null;
};

/**
 * Platform Defaults → Confluence removals: the share of a source's pages at which one sync keeps
 * them and warns, because lost access looks like a large deletion. Absent on an older backend.
 */
export const ConfluenceRemovalHoldCard = ({
  setting,
}: {
  setting: PlatformSettings['confluenceRemovalHold'];
}) => {
  const save = useUpdateConfluenceRemovalHold();
  const saved = setting?.sharePercent.value;
  const [text, setText] = useState(String(saved ?? ''));
  // Re-seed when the saved value arrives or changes (the query refetches after a save).
  useEffect(() => setText(String(saved ?? '')), [saved]);
  const sharePercent = asPercent(text);
  return (
    <Card data-config-card="Confluence removals">
      <CardHeader>
        <CardTitle className="flex gap-2 items-center text-xl">
          <ShieldAlert className="w-5 h-5" />
          Confluence removals
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!setting ? (
          <p className="text-sm text-muted-foreground">{CONFLUENCE_REMOVAL_HOLD_NOT_DEPLOYED}</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Pages deleted in Confluence leave the Knowledge Base at the next sync. When one sync
              finds this share of a source&rsquo;s pages gone, it keeps them and shows a warning on
              the source instead: a token that lost its access looks the same as a large deletion.
              Sources with fewer than {setting.minPages} pages are not held.
            </p>
            <div className="space-y-1 max-w-xs">
              <Input
                type="number"
                min={1}
                max={100}
                step={1}
                label="Keep the pages from this share (%)"
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
              <SourceBadge source={setting.sharePercent.source} />
            </div>
            <Button
              disabled={save.isPending || sharePercent === null}
              onClick={() => sharePercent !== null && save.mutate(sharePercent)}
            >
              Save
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
};
