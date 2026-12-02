import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

type Props = { dirty: boolean; description: string; children: ReactNode };

/** Asks before a link inside it, or a reload, throws unsaved changes away. */
export const LeaveGuard = ({ dirty, description, children }: Props) => {
  const navigate = useNavigate();
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  const onClickCapture = (event: MouseEvent) => {
    // A modified click opens another tab: nothing is lost.
    if (!dirty || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest('a[href^="/"]');
    const href = link?.getAttribute('href');
    if (!href || link?.getAttribute('target') === '_blank') return;
    event.preventDefault();
    event.stopPropagation();
    setTarget(href);
  };

  return (
    <div role="presentation" onClickCapture={onClickCapture}>
      {children}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        onConfirm={() => target !== null && navigate(target)}
        title="Discard changes?"
        description={description}
        confirmText="Discard"
        cancelText="Keep editing"
        variant="warning"
      />
    </div>
  );
};
