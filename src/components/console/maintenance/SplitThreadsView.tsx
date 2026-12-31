import type { RepairResult } from '@/services/maintenance.service';

/**
 * Result of "Split threads where several customers replied to one email" (BE
 * `POST /api/system/split-campaign-threads`), in plain words. Only a backup undoes this repair, so
 * Check names the threads Apply would split.
 */
type SplitThread = {
  conversationId: number;
  publicId: string | null;
  customers: number;
  moving: number;
  action: 'split' | 'would_split' | 'needs_person';
};

type SplitThreadsResult = {
  applied?: boolean;
  checked?: number;
  mixed?: number;
  splittable?: number;
  needsPerson?: number;
  recipientsUnknown?: number;
  split?: number;
  threads?: SplitThread[];
  createdConversationIds?: number[];
  failedConversationIds?: number[];
  unkeyedConversationIds?: number[];
  moreRemaining?: boolean;
};

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

const need = (count: number): string => (count === 1 ? 'needs' : 'need');

const threadIds = (ids: number[]): string =>
  `${ids.length === 1 ? 'thread' : 'threads'} ${ids.join(', ')}`;

const threadLine = (thread: SplitThread): string => {
  const name = thread.publicId ?? `Thread ${thread.conversationId}`;
  if (thread.action === 'needs_person') return `${name}: needs a person, Apply leaves it as it is`;
  const verb = thread.action === 'split' ? 'got' : 'would get';
  return `${name}: ${thread.moving} of ${plural(thread.customers, 'customer')} ${verb} their own thread`;
};

export const SplitThreadsView = ({ title, result }: { title: string; result: RepairResult }) => {
  const data = result as SplitThreadsResult;
  const applied = data.applied === true;
  const needsPerson = data.needsPerson ?? 0;
  const unknown = data.recipientsUnknown ?? 0;
  const split = data.split ?? 0;
  const threads = data.threads ?? [];
  const failed = data.failedConversationIds ?? [];
  const unkeyed = data.unkeyedConversationIds ?? [];
  // A thread that failed is named on its own line and is not in `threads`.
  const total = applied ? split + needsPerson : (data.mixed ?? 0);
  const found = applied ? total + failed.length : total;
  return (
    <div className="p-3 mt-2 space-y-1 text-sm rounded-md bg-muted/40">
      <p className="mb-1 font-medium text-foreground">{title}</p>
      <p>Checked {plural(data.checked ?? 0, 'thread')}.</p>
      {found === 0 && <p>No thread needs splitting.</p>}
      {found > 0 && !applied && (
        <p>
          {`${plural(total, 'thread')} ${total === 1 ? 'holds' : 'hold'} other customers: ${data.splittable ?? 0} can be split, ${needsPerson} ${need(needsPerson)} a person.`}
        </p>
      )}
      {found > 0 && applied && (
        <p>
          {split === 0
            ? 'No thread was split.'
            : `${plural(split, 'thread')} ${split === 1 ? 'was' : 'were'} split into ${plural(data.createdConversationIds?.length ?? 0, 'new thread')}.`}
        </p>
      )}
      {threads.length > 0 && (
        <ul className="space-y-0.5" data-testid="split-threads">
          {threads.map((thread) => (
            <li key={thread.conversationId}>{threadLine(thread)}</li>
          ))}
        </ul>
      )}
      {threads.length < total && (
        <p>{`Showing ${threads.length} of ${plural(total, 'thread')}.`}</p>
      )}
      {unknown > 0 && (
        <p>
          {`${plural(unknown, 'thread')} ${need(unknown)} a person because the recipients of a message were never stored.`}
        </p>
      )}
      {failed.length > 0 && (
        <p className="text-warning">{`Could not be split: ${threadIds(failed)}.`}</p>
      )}
      {unkeyed.length > 0 && (
        <p className="text-warning">
          {`Look at these: the customer may now have two threads: ${threadIds(unkeyed)}.`}
        </p>
      )}
      {data.moreRemaining === true && <p>More threads remain: check the next batch.</p>}
    </div>
  );
};
