import { Fragment, useMemo } from 'react';
import { X } from 'lucide-react';
import { ColumnMenu } from '@/components/shared/ColumnMenu';
import { MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/Menu';
import {
  buildFilterDefs,
  type FilterDef,
  type FilterOption,
} from '@/features/messages/components/filters/filterSchema';
import { useFilterOptions } from '@/features/messages/components/filters/useFilterOptions';
import {
  LEGACY_REVIEW_FLAG,
  REVIEW_FAMILY_VALUES,
  type AiStateSection,
  type AiStateValue,
} from '@/features/messages/components/aiStateOptions';
import { presetToSorting, sortingToPreset } from '@/features/messages/components/sortPresets';
import { COLUMNS } from '@/features/messages/components/kanbanColumns';
import { useLeadsHidden } from '@/features/messages/hooks/useLeadsHidden';
import type { FilterState, SortingState } from '@/features/messages/stores/messagesStore';
import { fitClass, threadTableGrid, type TableFit } from './threadTableParts';
import { TRIAGE_IDS } from './ThreadViews';

type Sort = [preset: string, label: string];
type Column = {
  label: string;
  /** Sort presets offered by this column (`sortPresets.ts` — the cards' select uses the same). */
  sorts?: Sort[];
  /**
   * Filter sections: a schema key, under a heading — or, as `group`, one row named by the heading
   * that opens the options in place.
   */
  sections: Array<[heading: string, key: string, as?: 'group']>;
  /**
   * Fold the options' own sub-headings (the AI state's): the review section becomes one row that
   * opens in place, the other sub-headings go (owner 2026-12-18: the flat list was taller than
   * the screen). An older backend's list has no sub-headings and stays flat.
   */
  foldSubsections?: boolean;
  /** On/off filters (flags). */
  flags?: string[];
  alignEnd?: boolean;
  showFilterIcon?: boolean;
};

/** The design's header menus (messages-list-table.js `HM`), on the app's own filter keys. */
const COLUMN: Record<'pri' | 'from' | 'sig' | 'st' | 'as' | 'up', Column> = {
  pri: {
    label: 'P',
    sorts: [
      ['priority', 'Highest first'],
      ['priority_low', 'Lowest first'],
      ['priority_sla', 'Priority, then SLA'],
    ],
    sections: [['Priority', 'priority']],
    showFilterIcon: false,
  },
  from: {
    label: 'From',
    sections: [
      ['Team', 'departmentId'],
      ['Source', 'messageSourceId'],
    ],
  },
  sig: {
    label: 'Signals',
    sorts: [
      ['sla', 'SLA: most urgent'],
      ['sla_low', 'SLA: least urgent'],
    ],
    // The chips and marks this column shows; the marks' filters exist only once the workspace
    // has one (filterSchema, `signals`), and a missing one is left out below.
    sections: [
      ['AI state', 'aiState'],
      ['KB', 'kbOutcome', 'group'],
    ],
    foldSubsections: true,
    flags: ['slaBreached', 'slaAtRisk', 'hasAttachments', 'hasMergedThreads', 'alsoMatchedTeam'],
  },
  st: { label: 'Status', sections: [['Status', 'lifecycle']] },
  as: { label: 'Assignee', sections: [['Show only', 'assigneeId']], alignEnd: true },
  up: {
    label: 'Updated',
    sorts: [
      ['newest', 'Newest first'],
      ['oldest', 'Oldest first'],
      ['last_client_reply', 'Latest client reply'],
      ['last_our_reply', 'Latest our reply'],
    ],
    sections: [['Received', 'received']],
    alignEnd: true,
  },
};

const valueOf = (filters: FilterState, key: string): string | undefined => {
  if (key === 'received')
    return filters.ageRange && filters.ageRange !== 'all' ? filters.ageRange : undefined;
  const raw = (filters as Record<string, unknown>)[key];
  if (raw === true) return 'true';
  return typeof raw === 'string' && raw !== 'all' && raw !== '' ? raw : undefined;
};

/**
 * The values a multi filter holds. An old link's `needs_review` (the whole review flag) reads as
 * the values it stands for, so each of them shows its tick and a pick writes them out one by one:
 * the same threads, until the agent changes one.
 */
const pickedValues = (filters: FilterState, def: FilterDef): string[] => {
  const current = valueOf(filters, def.key);
  const values = current ? current.split(',') : [];
  if (def.key !== 'aiState') return values;
  return [
    ...new Set(
      values.flatMap((value) =>
        LEGACY_REVIEW_FLAG.includes(value) ? REVIEW_FAMILY_VALUES : [value]
      )
    ),
  ];
};

/** What picking `value` in `key` writes — the same exclusivity the token bar applies. */
export const pickPatch = (
  filters: FilterState,
  def: FilterDef,
  value: string
): Partial<FilterState> => {
  const current = valueOf(filters, def.key);
  if (def.key === 'received') {
    return {
      ageRange: (current === value ? 'all' : value) as FilterState['ageRange'],
      receivedFrom: undefined,
      receivedTo: undefined,
    };
  }
  if (def.multi) {
    const set = new Set(pickedValues(filters, def));
    if (set.has(value)) set.delete(value);
    else set.add(value);
    return { [def.key]: set.size ? [...set].join(',') : 'all' } as Partial<FilterState>;
  }
  const next = current === value ? 'all' : value;
  // A status and a queue or triage lane partition disjoint sets: one clears the others.
  if (def.key === 'lifecycle')
    return { lifecycle: next as FilterState['lifecycle'], queue: 'all', columnId: 'all' };
  return { [def.key]: next } as Partial<FilterState>;
};

/** What picking several values at once writes: all of them, or none when all were picked. */
export const pickAllPatch = (
  filters: FilterState,
  def: FilterDef,
  values: string[]
): Partial<FilterState> => {
  const set = new Set(pickedValues(filters, def));
  const allOn = values.every((value) => set.has(value));
  for (const value of values) {
    if (allOn) set.delete(value);
    else set.add(value);
  }
  return { [def.key]: set.size ? [...set].join(',') : 'all' } as Partial<FilterState>;
};

/** The AI state's sub-heading whose reasons fold into one row of that name. */
const REVIEW_SECTION: AiStateSection = 'Needs review';
/** A review chip kept on the top level: a draft waits to be sent — it is not a reason. */
const REVIEW_KEPT_ON_TOP: AiStateValue = 'review_draft';
/** The plain chip, flagged with no named reason: in the group, said apart from "Any reason". */
const REVIEW_PLAIN: AiStateValue = 'review';

/** The table's column titles; each opens its own filters and, where the list can, its sorts. */
export const ThreadTableHeader = ({
  filters,
  sorting,
  onFilterPatch,
  onSort,
  fit,
}: {
  filters: FilterState;
  sorting: SortingState;
  onFilterPatch: (patch: Partial<FilterState>) => void;
  onSort: (sorting: SortingState) => void;
  /** The rows' fit in a measured column (the split pane); unset: the window breakpoints. */
  fit?: TableFit;
}) => {
  const dynamic = useFilterOptions();
  const leadsHidden = useLeadsHidden();
  const defs = useMemo(() => buildFilterDefs({ ...dynamic, leadsHidden }), [dynamic, leadsHidden]);
  const preset = sortingToPreset(sorting);

  /**
   * The options without their sub-headings, the review section's reasons in one row that opens in
   * place: "Any reason", then each of the section's chips but AI suggested, which stays on the top
   * level. "Any reason" is exactly the rows inside: ticked when all are, adds the missing ones,
   * takes all of them away (AI suggested untouched). Membership is the options' own `section`, so
   * a new reason lands in the row by itself.
   */
  const foldedOptions = (
    def: FilterDef,
    options: FilterOption[],
    isOn: (value: string) => boolean,
    pick: (option: FilterOption, hint?: string, inGroup?: boolean) => JSX.Element
  ) => {
    const inReview = options.filter((option) => option.section === REVIEW_SECTION);
    const folded = inReview.filter((option) => option.value !== REVIEW_KEPT_ON_TOP);
    if (!folded.length) return options.map((option) => pick(option));
    const inside = folded.map((option) => option.value);
    const count = folded.filter((option) => isOn(option.value)).length;
    const group = (
      <MenuGroup
        key={`${def.key}-review`}
        label={REVIEW_SECTION}
        defaultOpen={count > 0}
        count={count}
      >
        <MenuItem
          checked={inside.every(isOn) ? true : inside.some(isOn) ? 'mixed' : false}
          // In a group, as the rows under it: a closed menu would reopen with the group shut.
          keepOpen
          onSelect={() => onFilterPatch(pickAllPatch(filters, def, inside))}
        >
          Any reason
        </MenuItem>
        {folded.map((option) =>
          pick(option, option.value === REVIEW_PLAIN ? 'no named reason' : undefined, true)
        )}
      </MenuGroup>
    );
    const first = options.indexOf(folded[0]);
    return options.flatMap((option, optionIndex) =>
      optionIndex === first ? [group] : folded.includes(option) ? [] : [pick(option)]
    );
  };

  const menu = (id: keyof typeof COLUMN, className: string) => {
    const column = COLUMN[id];
    const sectionDefs = column.sections
      .map(([heading, key, as]) => [heading, defs.find((def) => def.key === key), as] as const)
      .filter(
        (entry): entry is readonly [string, FilterDef, 'group' | undefined] =>
          !!entry[1]?.options?.length
      );
    const flagDefs = (column.flags ?? [])
      .map((key) => defs.find((def) => def.key === key))
      .filter((def): def is FilterDef => !!def);
    const triage = id === 'st';
    const filtered =
      sectionDefs.some(([, def]) => valueOf(filters, def.key) !== undefined) ||
      flagDefs.some((def) => valueOf(filters, def.key) !== undefined) ||
      (triage && (TRIAGE_IDS as readonly string[]).includes(filters.columnId ?? ''));
    const sorted = !!column.sorts?.some(([value]) => value === preset);
    const clearPatch: Partial<FilterState> = {};
    for (const [, def] of sectionDefs)
      Object.assign(
        clearPatch,
        def.key === 'received'
          ? { ageRange: 'all', receivedFrom: undefined, receivedTo: undefined }
          : { [def.key]: 'all' }
      );
    for (const def of flagDefs) Object.assign(clearPatch, { [def.key]: false });
    if (triage) clearPatch.columnId = 'all';
    return (
      <div className={className}>
        <ColumnMenu
          label={column.label}
          filtered={filtered}
          sorted={sorted}
          sortable={!!column.sorts}
          alignEnd={column.alignEnd}
          showFilterIcon={column.showFilterIcon}
        >
          {column.sorts && (
            <>
              <MenuLabel>Sort</MenuLabel>
              {column.sorts.map(([value, label]) => (
                <MenuItem
                  key={value}
                  checked={preset === value}
                  onSelect={() => onSort(presetToSorting(value))}
                >
                  {label}
                </MenuItem>
              ))}
            </>
          )}
          {sectionDefs.map(([heading, def, as], index) => {
            const current = valueOf(filters, def.key);
            const picked = def.multi ? pickedValues(filters, def) : [];
            const isOn = (value: string) =>
              def.multi ? picked.includes(value) : current === value;
            const options = def.options ?? [];
            // A row inside a group keeps the menu open even for a single filter: a closed menu
            // opens again at its top with the group shut, so the next pick starts over.
            const pick = (option: FilterOption, hint?: string, inGroup?: boolean) => (
              <MenuItem
                key={option.value}
                checked={isOn(option.value)}
                keepOpen={def.multi === true || inGroup === true}
                hint={hint}
                wrap={inGroup}
                onSelect={() => onFilterPatch(pickPatch(filters, def, option.value))}
              >
                {option.label}
              </MenuItem>
            );
            if (as === 'group') {
              const count = options.filter((option) => isOn(option.value)).length;
              return (
                <MenuGroup key={def.key} label={heading} defaultOpen={count > 0} count={count}>
                  {options.map((option) => pick(option, undefined, true))}
                </MenuGroup>
              );
            }
            return (
              <div key={def.key}>
                {(index > 0 || column.sorts) && <MenuSeparator />}
                <MenuLabel>{heading}</MenuLabel>
                {column.foldSubsections
                  ? foldedOptions(def, options, isOn, pick)
                  : options.map((option, optionIndex) => {
                      // The AI state's options sit under their sections, as in the filter menu.
                      const showSection =
                        option.section && option.section !== options[optionIndex - 1]?.section;
                      return (
                        <Fragment key={option.value}>
                          {showSection && <MenuLabel>{option.section}</MenuLabel>}
                          {pick(option)}
                        </Fragment>
                      );
                    })}
              </div>
            );
          })}
          {triage && (
            <>
              <MenuSeparator />
              <MenuLabel>Triage</MenuLabel>
              {TRIAGE_IDS.map((lane) => (
                <MenuItem
                  key={lane}
                  checked={filters.columnId === lane}
                  onSelect={() =>
                    onFilterPatch(
                      filters.columnId === lane
                        ? { columnId: 'all' }
                        : { columnId: lane, lifecycle: 'all', queue: 'all' }
                    )
                  }
                >
                  {COLUMNS.find((column) => column.id === lane)?.label ?? lane}
                </MenuItem>
              ))}
            </>
          )}
          {flagDefs.length > 0 && (
            <>
              <MenuSeparator />
              {flagDefs.map((def) => (
                // On/off filters add up, as a multi filter's values do: the menu stays open.
                <MenuItem
                  key={def.key}
                  checked={valueOf(filters, def.key) !== undefined}
                  keepOpen
                  onSelect={() =>
                    onFilterPatch({
                      [def.key]: valueOf(filters, def.key) === undefined,
                    } as Partial<FilterState>)
                  }
                >
                  {def.label}
                </MenuItem>
              ))}
            </>
          )}
          {filtered && (
            <>
              <MenuSeparator />
              <MenuItem
                icon={<X className="w-3.5 h-3.5" />}
                onSelect={() => onFilterPatch(clearPatch)}
              >
                Clear {column.label.toLowerCase()} filters
              </MenuItem>
            </>
          )}
        </ColumnMenu>
      </div>
    );
  };

  return (
    <div
      className={`${fitClass(fit, 'md:grid')} items-center gap-x-3.5 h-8 pl-4 pr-11 border-b border-hair ${threadTableGrid(fit)}`}
    >
      {menu('pri', 'flex')}
      {menu('from', 'flex')}
      <span className="font-display text-[10.5px] font-semibold tracking-wider uppercase text-muted-foreground">
        Subject
      </span>
      {menu('sig', fitClass(fit, 'xl:flex'))}
      {menu('st', 'flex')}
      {menu('as', 'flex justify-end')}
      {menu('up', 'flex justify-end')}
    </div>
  );
};
