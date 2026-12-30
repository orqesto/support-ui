import { X } from 'lucide-react';
import { Button } from '../Button';
import { getDrawerBackdropClasses, getDrawerContentClasses } from './drawer.styles';
import type { DrawerProps } from './drawer.types';

export const Drawer = ({
  open,
  onClose,
  title,
  children,
  footer,
  header,
  bodyClassName = 'p-6',
  side = 'right',
  size = 'lg',
  blur = 'none',
}: DrawerProps) => {
  if (!open) return null;

  return (
    <>
      {/* data-dialog-layer (backdrop and sheet): a press on it is not a press on the page behind. */}
      <div
        data-dialog-layer=""
        className={getDrawerBackdropClasses(blur)}
        style={{ zIndex: 68 }}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* data-drawer: single-key shortcuts behind it (the KB question card) stay quiet. */}
      <div className={getDrawerContentClasses(side, size)} data-drawer="open" data-dialog-layer="">
        {header !== undefined ? (
          header
        ) : (
          <div className="flex justify-between items-center p-4 border-b border-border bg-muted">
            <h2 className="font-display text-lg font-semibold">{title}</h2>
            <Button
              aria-label="Close"
              title="Close"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="p-0 w-8 h-8"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        )}

        <div className={`relative overflow-y-auto overflow-x-hidden flex-1 ${bodyClassName}`}>
          {children}
        </div>

        {footer && <div className="p-4 border-t border-border bg-muted">{footer}</div>}
      </div>
    </>
  );
};
