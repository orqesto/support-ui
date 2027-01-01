import { Link } from 'react-router-dom';
import { useAiDraftsOff } from '@/features/settings/hooks/useAiDraftsOff';
import { settingsPath, settingsPathText } from '@/lib/settingsMap';

/**
 * Settings › AI: says that AI drafts are switched off for the workspace, and where the switch is.
 * Read-only on purpose: the one switch lives in Settings › Replies. Shown only on a real answer
 * that drafts are off, never while loading or after a failed read.
 */
export const AiDraftsOffNotice = () => {
  const { off, resolved } = useAiDraftsOff();
  if (!resolved || !off) return null;
  return (
    <p
      className="p-3 text-sm rounded-lg border border-border bg-muted/40 text-muted-foreground"
      data-testid="ai-drafts-off-notice"
    >
      AI drafts are switched off for this workspace, so the AI writes no replies. The switch is in{' '}
      <Link to={settingsPath('replies')} className="font-medium underline text-foreground">
        {settingsPathText('replies')}
      </Link>
      .
    </p>
  );
};
