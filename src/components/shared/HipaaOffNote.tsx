import { ShieldAlert } from 'lucide-react';
import { HIPAA_OFF_TEXT } from '@/lib/hipaa';
import { Alert, AlertDescription } from '@/components/ui/Alert';

/** The plain note in place of something HIPAA mode switches off. */
export const HipaaOffNote = ({ what, detail }: { what?: string; detail?: string }) => (
  <Alert variant="warning" role="status" label={what ? `${what}: ${HIPAA_OFF_TEXT}` : HIPAA_OFF_TEXT}>
    <AlertDescription>
      <span className="flex gap-2 items-center font-medium">
        <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
        {what ? `${what}: ${HIPAA_OFF_TEXT}` : HIPAA_OFF_TEXT}
      </span>
      {detail && <span className="block mt-1">{detail}</span>}
    </AlertDescription>
  </Alert>
);
