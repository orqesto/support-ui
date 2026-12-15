import { Button } from '@/components/ui/Button';
import { useRuleDraftRefresh } from './messageDetail/useRuleDraftRefresh';

/**
 * The notice on a keyword rule's kept draft whose rule was edited after it was written (BE
 * `ruleDraftRefresh` `ruleChanged`): one press re-writes it from the rule as it is now — the
 * stored draft is announced and the open thread re-reads it.
 */
export const RuleDraftChangedNotice = ({ conversationId }: { conversationId: number }) => {
  const ruleDraft = useRuleDraftRefresh(conversationId);
  return (
    <p
      className="flex flex-wrap items-center gap-1.5 text-[10.5px] leading-snug text-warning"
      data-testid="rule-draft-changed"
    >
      The keyword rule changed since this draft was written.
      <Button
        variant="ghost"
        size="sm"
        isLoading={ruleDraft.refreshing}
        onClick={() => void ruleDraft.refresh()}
        className="h-auto p-0 text-[10.5px] underline"
      >
        Refresh draft
      </Button>
      {ruleDraft.failed && (
        <span className="text-muted-foreground">— could not refresh, reload the thread</span>
      )}
    </p>
  );
};
