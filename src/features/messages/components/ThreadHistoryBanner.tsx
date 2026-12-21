/** The note above a thread that starts with our own message (the rule: `historyBanner.ts`). */
export const ThreadHistoryBanner = () => (
  <div className="flex-shrink-0 px-4 py-1.5 text-[11px] text-warning bg-warning-muted border-b border-warning-line">
    This thread starts with an outbound message — older history may be missing.
  </div>
);
