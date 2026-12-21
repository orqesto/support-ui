import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COLUMNS, LIFECYCLE_COLUMN_BADGE } from '@/lib/kanbanColumns';
import {
  FILTER_NAME_LABELS,
  HIDDEN_BUCKET_LABELS,
  LIFECYCLE_LABELS,
  QUEUE_LABELS,
  SLA_LABELS,
  THREAD_MARK_LABELS,
} from '@/lib/threadStateLabels';
import { ALL_FILTER_SIGNALS, aiStateOptions } from '../aiStateOptions';
import { NEEDS_REVIEW_REASON_LABELS } from '../aiFlagCopy';
import { buildFilterDefs, EMPTY_DYNAMIC_OPTIONS, type FilterDef } from '../filters/filterSchema';
import { BUILT_IN_VIEWS } from '../filters/savedViews';
import { getFilteredCategoryMeta } from '@/lib/messageHelpers';
import { AUTO_REPLY_REASON_FILTERS } from '../autoReplyReasons';
import {
  closedStatusMeta,
  getRoutingBadge,
  getSuspicionBadge,
  WORKFLOW_STATUS_META,
} from '../inboxCardHelpers';
import { getInboxBadge } from '../messageDetailHeader/headerDerived';
import { STATUS_DISPLAY, STATUS_MENU_LABELS } from '../messageDetailConstants/statusDisplay';
import { CHIP_LABELS, KB_FILTER_LABEL, KB_OUTCOME_LABELS } from '../signalLabels';

/**
 * One concept, one label (owner, label audit 2026-12-21): the chip, the filter option, the
 * kanban column and card badge, the hidden bucket and the dashboard card all show the same
 * string. Every value here is read from the real exported maps; files whose label table is
 * not exported (the bucket menus, the dashboard, the notification setting) are read as source
 * text and must name the shared map, never a string of their own.
 */

const SRC = path.resolve(__dirname, '../../../..');
const source = (file: string): string => readFileSync(path.join(SRC, file), 'utf8');

const defs = buildFilterDefs({ ...EMPTY_DYNAMIC_OPTIONS, signals: ALL_FILTER_SIGNALS });
const def = (key: string): FilterDef => {
  const found = defs.find((entry) => entry.key === key);
  if (!found) throw new Error(`no filter ${key}`);
  return found;
};
const option = (key: string, value: string): string | undefined =>
  def(key).options?.find((entry) => entry.value === value)?.label;
const column = (id: string): string | undefined => COLUMNS.find((col) => col.id === id)?.label;

describe('one label per lifecycle state', () => {
  // [concept, filter `lifecycle` value, kanban column id, chip (WORKFLOW_STATUS_META) key]
  const rows: Array<
    [keyof typeof LIFECYCLE_LABELS, string, string, keyof typeof WORKFLOW_STATUS_META]
  > = [
    ['open', 'open', 'open', 'open'],
    ['in_progress', 'in_progress', 'in_progress', 'in_progress'],
    ['awaiting', 'awaiting', 'awaiting', 'pending'],
    ['on_hold', 'pending', 'on_hold', 'on_hold'],
    ['resolved', 'resolved', 'resolved', 'resolved'],
  ];
  it.each(rows)(
    '%s: chip, filter option, kanban column and card badge agree',
    (concept, filterValue, columnId, chipKey) => {
      const label = LIFECYCLE_LABELS[concept];
      expect(WORKFLOW_STATUS_META[chipKey].label).toBe(label);
      expect(option('lifecycle', filterValue)).toBe(label);
      expect(column(columnId)).toBe(label);
      expect(LIFECYCLE_COLUMN_BADGE[columnId]?.label).toBe(label);
    }
  );

  it('the kanban status filter, the status control and its menu use the same words', () => {
    expect(option('threadStatus', 'open')).toBe(LIFECYCLE_LABELS.open);
    expect(option('threadStatus', 'in_progress')).toBe(LIFECYCLE_LABELS.in_progress);
    expect(option('threadStatus', 'pending')).toBe(LIFECYCLE_LABELS.on_hold);
    expect(option('threadStatus', 'closed')).toBe(LIFECYCLE_LABELS.closed);
    expect(STATUS_DISPLAY.pending.label).toBe(LIFECYCLE_LABELS.on_hold);
    expect(STATUS_MENU_LABELS.pending).toBe(LIFECYCLE_LABELS.on_hold);
    expect(STATUS_DISPLAY.in_progress.label).toBe(STATUS_MENU_LABELS.in_progress);
    expect(closedStatusMeta({ status: 'closed', metadata: {} } as never)?.label).toBe(
      LIFECYCLE_LABELS.closed
    );
    expect(option('lifecycle', 'needs_us')).toBe(LIFECYCLE_LABELS.needs_us);
  });

  it('the "Pending" bucket is the Pending lane', () => {
    expect(HIDDEN_BUCKET_LABELS.awaitingOrReplied).toBe(column('awaiting'));
  });
});

describe('one label per queue', () => {
  const queues: Array<keyof typeof QUEUE_LABELS> = ['not_analysed', 'archived', 'spam', 'no_lane'];
  it.each(queues)('%s: queue filter option and kanban triage column agree', (queue) => {
    expect(option('queue', queue)).toBe(QUEUE_LABELS[queue]);
    expect(column(queue)).toBe(QUEUE_LABELS[queue]);
  });

  it('the spam halves, suspicious and outbound echo filter options read the map', () => {
    for (const queue of [
      'suspicious',
      'spam_unconfirmed',
      'spam_confirmed',
      'outbound_echo',
    ] as const) {
      expect(option('queue', queue)).toBe(QUEUE_LABELS[queue]);
    }
  });

  it('the routing chip, status control and status menu say "Needs routing"', () => {
    expect(getRoutingBadge({ status: 'needs_routing' })?.label).toBe(QUEUE_LABELS.needs_routing);
    expect(STATUS_DISPLAY.needs_routing.label).toBe(QUEUE_LABELS.needs_routing);
    expect(STATUS_MENU_LABELS.needs_routing).toBe(QUEUE_LABELS.needs_routing);
  });
});

describe('the hidden buckets name the state they hold', () => {
  it.each([
    ['knowledgeBase', THREAD_MARK_LABELS.from_kb],
    ['needsRouting', QUEUE_LABELS.needs_routing],
    ['spam', QUEUE_LABELS.spam],
    ['suspicious', QUEUE_LABELS.suspicious],
    ['notAnalysed', QUEUE_LABELS.not_analysed],
    ['archived', QUEUE_LABELS.archived],
    ['orphanOutgoing', QUEUE_LABELS.outbound_echo],
  ] as const)('%s', (bucket, label) => {
    expect(HIDDEN_BUCKET_LABELS[bucket]).toBe(label);
  });

  it('"Also found in other views" uses the bucket map as its titles', () => {
    expect(source('features/messages/components/list/OutsideViewMatches.tsx')).toMatch(
      /const PLACE_TITLE: Record<Place, string> = HIDDEN_BUCKET_LABELS;/
    );
  });

  it('every "Not shown" row is labelled from the bucket map under its own key', () => {
    const text = source('features/messages/components/ListScopeNotice.tsx');
    const rows = [...text.matchAll(/key: '(\w+)',\s*label: ([^,\n]+),/g)];
    expect(rows.map(([, key]) => key).sort()).toEqual(Object.keys(HIDDEN_BUCKET_LABELS).sort());
    for (const [, key, label] of rows) expect(label).toBe(`HIDDEN_BUCKET_LABELS.${key}`);
  });
});

describe('flags, SLA and the dashboard', () => {
  it('the filter flags and filter names read the map', () => {
    expect(def('slaBreached').label).toBe(SLA_LABELS.breached);
    expect(def('slaAtRisk').label).toBe(SLA_LABELS.at_risk);
    expect(def('showKBOnly').label).toBe(THREAD_MARK_LABELS.from_kb);
    expect(def('alsoMatchedTeam').label).toBe(THREAD_MARK_LABELS.also_matched_team);
    expect(def('aiState').label).toBe(FILTER_NAME_LABELS.aiState);
    expect(def('kbOutcome').label).toBe(FILTER_NAME_LABELS.kbOutcome);
    expect(KB_FILTER_LABEL).toBe(FILTER_NAME_LABELS.kbOutcome);
  });

  it('the SLA saved-view pill is named like the SLA filter', () => {
    expect(BUILT_IN_VIEWS.find((view) => view.filters.slaBreached)?.name).toBe(
      def('slaBreached').label
    );
  });

  it('the dashboard thread and SLA cards are titled from the map', () => {
    const text = source('pages/DashboardPage.tsx');
    for (const ref of [
      'SLA_LABELS.breached',
      'SLA_LABELS.at_risk',
      'LIFECYCLE_LABELS.in_progress',
      'LIFECYCLE_LABELS.awaiting',
      'LIFECYCLE_LABELS.resolved',
      'QUEUE_LABELS.suspicious',
      'QUEUE_LABELS.not_analysed',
    ]) {
      expect(text).toContain(`title: ${ref},`);
    }
    // "Active" counts every unfinished thread (BE ACTIVE_STATUSES), not the Open lifecycle, so it
    // keeps its own word: titling it "Open" put two different counts under one name.
    expect(text).toContain("title: 'Active',");
    expect(text).not.toContain('title: LIFECYCLE_LABELS.open,');
    for (const old of [
      'SLA Breach',
      'SLA At Risk',
      'Client Replied',
      'Awaiting Response',
      'Not Analysed',
    ]) {
      expect(text).not.toContain(`'${old}'`);
    }
  });

  it('the notification setting for one-sided outbound is named like its chip', () => {
    expect(source('features/settings/components/notificationKindLabels.ts')).toContain(
      'one_sided_outbound: THREAD_MARK_LABELS.no_reply_yet,'
    );
    expect(source('features/messages/components/MessageListItem.tsx')).toContain(
      '{THREAD_MARK_LABELS.no_reply_yet}'
    );
  });

  it('the legacy AI-state options carry the chip words', () => {
    const legacy = aiStateOptions(null, false);
    expect(legacy.find((entry) => entry.value === 'needs_review')?.label).toBe(CHIP_LABELS.review);
    expect(legacy.find((entry) => entry.value === 'needs_info')?.label).toBe(
      CHIP_LABELS.needs_info
    );
    expect(legacy.find((entry) => entry.value === 'no_reply_needed')?.label).toBe(
      CHIP_LABELS.no_reply_needed
    );
  });
});

describe('the other places that name a state', () => {
  it('the suspicious chip on a row and in the thread header read the map', () => {
    expect(getSuspicionBadge({ isSuspicious: true })?.label).toBe(QUEUE_LABELS.suspicious);
    const badge = getInboxBadge({ status: 'open', metadata: {} } as never, {
      isSpam: false,
      isFiltered: false,
      isSuspicious: true,
      aiReanalysisInFlight: false,
    });
    expect(badge?.label).toBe(QUEUE_LABELS.suspicious);
  });

  it('the Needs routing page heading reads the map', () => {
    expect(source('pages/NeedsRoutingPage.tsx')).toContain('{QUEUE_LABELS.needs_routing}');
  });

  it('an archived transactional mail is called Archived', () => {
    expect(getFilteredCategoryMeta('transactional').statusText).toBe(
      `${QUEUE_LABELS.archived} · System / transactional email`
    );
  });

  it('the Audit Logs reason filter names each review reason like its chip', () => {
    const shared = AUTO_REPLY_REASON_FILTERS.filter((entry) =>
      Object.hasOwn(NEEDS_REVIEW_REASON_LABELS, entry.value)
    );
    expect(shared.length).toBeGreaterThanOrEqual(14);
    for (const entry of shared) expect(entry.label).toBe(NEEDS_REVIEW_REASON_LABELS[entry.value]);
  });
});

describe('label values follow the rules', () => {
  const maps: Record<string, Record<string, string>> = {
    LIFECYCLE_LABELS,
    QUEUE_LABELS,
    THREAD_MARK_LABELS,
    SLA_LABELS,
    FILTER_NAME_LABELS,
    HIDDEN_BUCKET_LABELS,
    CHIP_LABELS,
    KB_OUTCOME_LABELS,
    NEEDS_REVIEW_REASON_LABELS,
    STATUS_MENU_LABELS,
    STATUS_DISPLAY: Object.fromEntries(
      Object.entries(STATUS_DISPLAY).map(([key, val]) => [key, val.label])
    ),
    WORKFLOW_STATUS_META: Object.fromEntries(
      Object.entries(WORKFLOW_STATUS_META).map(([key, val]) => [key, val.label])
    ),
    LIFECYCLE_COLUMN_BADGE: Object.fromEntries(
      Object.entries(LIFECYCLE_COLUMN_BADGE).map(([key, val]) => [key, val.label])
    ),
    COLUMNS: Object.fromEntries(COLUMNS.map((col) => [col.id, col.label])),
  };
  const entries = Object.entries(maps).flatMap(([map, values]) =>
    Object.entries(values).map(([key, label]) => [`${map}.${key}`, label] as const)
  );

  it('found the labels it checks', () => {
    expect(entries.length).toBeGreaterThan(60);
  });

  it.each(entries)('%s has no em or en dash', (_name, label) => {
    expect(label).not.toMatch(/[–—]/);
  });

  it.each(entries)('%s is not ALL CAPS', (_name, label) => {
    // Two or more capital letters and no lower-case letter: "OPEN", "ON-HOLD". "SLA breached" passes.
    expect(/[A-Z].*[A-Z]/.test(label) && !/[a-z]/.test(label)).toBe(false);
  });
});
