import { MICROSOFT_LABEL } from '@/lib/mailSource';

export type ComposeSource = {
  id: number;
  name: string;
  type: string;
  /** Absent from an older backend. */
  emailProvider?: 'microsoft' | null;
  addresses?: string[];
};

/*
  From lists each address a source sends from (reply from alias, 2026-12-02): one option per source
  × address, valued `${id}|${address}`. A source with no readable addresses — or a backend that does
  not send them — keeps today's single option (its id). The first address is the source's main one:
  picking it sends no `fromAddress`, exactly as before.
*/
export const fromOptionsOf = (src: ComposeSource) => {
  const microsoft = src.emailProvider === 'microsoft';
  if (!src.addresses || src.addresses.length === 0) {
    return [
      { value: String(src.id), label: `${src.name} (${microsoft ? MICROSOFT_LABEL : src.type})` },
    ];
  }
  return src.addresses.map((address) => {
    // A Microsoft mailbox is usually named after its address: not said twice.
    const named = src.name === address ? MICROSOFT_LABEL : `${src.name}, ${MICROSOFT_LABEL}`;
    return {
      value: `${src.id}|${address}`,
      label: `${address} (${microsoft ? named : src.name})`,
    };
  });
};
