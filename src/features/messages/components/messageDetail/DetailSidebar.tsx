import type { ReactNode, Ref } from 'react';

/**
 * v4: the sidebar grows with the window — 312px (the v3 width, and what 1024px leaves room for) up
 * to 520px, 30% of the VIEWPORT between (vw, so the sidebar tops out at 520px however wide the page
 * is). The slide-over is narrower than the window: the ticket sheet's share of the PANEL, or a wide
 * screen would leave the thread less room than its sidebar.
 */
export function DetailSidebar({
  isSideOver,
  metaRef,
  children,
}: {
  isSideOver: boolean;
  metaRef: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <aside
      data-testid="detail-sidebar"
      className={`flex flex-col flex-none ${isSideOver ? 'w-[clamp(312px,31%,380px)]' : 'w-[clamp(312px,30vw,520px)]'} min-h-0 border-l border-border bg-card`}
    >
      <div ref={metaRef} className="flex-none" />
      {children}
    </aside>
  );
}
