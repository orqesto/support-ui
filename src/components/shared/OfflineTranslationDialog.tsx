import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { offlineWarning, type OfflineMark } from '@/lib/offlineTranslation';

export type OfflineTranslationShown = { text: string; mark: OfflineMark };

/** A backup translation of text that may be sent: shown to read, the text itself stays as it was. */
export const OfflineTranslationDialog = ({
  shown,
  onClose,
}: {
  shown: OfflineTranslationShown | null;
  onClose: () => void;
}) =>
  shown && (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Translation to read</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 min-w-0">
          <p role="note" className="text-sm font-semibold text-warning">
            {offlineWarning(shown.mark)}
          </p>
          <p className="text-sm text-muted-foreground">Your text was not changed.</p>
          <div className="overflow-y-auto p-3 text-sm whitespace-pre-line break-words rounded border max-h-[50vh] border-border bg-muted">
            {shown.text}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
