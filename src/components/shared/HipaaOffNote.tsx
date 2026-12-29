import { ShieldAlert } from 'lucide-react';
import { HIPAA_OFF_TEXT } from '@/lib/hipaa';
import { Alert, AlertDescription } from '@/components/ui/Alert';

/** Channels (and connection types) HIPAA mode switches off. Mail (`email`) stays on. */
const BLOCKED_TYPES: ReadonlySet<string> = new Set([
  'slack',
  'telegram',
  'whatsapp',
  'gmail',
  'jira',
  'confluence',
]);

export const isHipaaBlockedType = (type: string | null | undefined): boolean =>
  typeof type === 'string' && BLOCKED_TYPES.has(type.toLowerCase());

/** The plain note in place of something HIPAA mode switches off. */
export const HipaaOffNote = ({ what, detail }: { what?: string; detail?: string }) => (
  <Alert
    variant="warning"
    role="status"
    label={what ? `${what}: ${HIPAA_OFF_TEXT}` : HIPAA_OFF_TEXT}
  >
    <AlertDescription>
      <span className="flex gap-2 items-center font-medium">
        <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
        {what ? `${what}: ${HIPAA_OFF_TEXT}` : HIPAA_OFF_TEXT}
      </span>
      {detail && <span className="block mt-1">{detail}</span>}
    </AlertDescription>
  </Alert>
);
