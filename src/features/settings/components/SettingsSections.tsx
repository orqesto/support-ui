import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Tabs } from '@/components/ui/Tabs';
import { firstVisibleId, useShowAdvanced, visibleSections } from '@/features/settings/advanced';
import { settingsTabInfo, type SettingsSectionInfo } from '@/lib/settingsMap';
import { AdvancedToggle } from './AdvancedToggle';

type Props = {
  /** The tab in the Settings map whose sections these are. */
  tabId: string;
  /** The section the address asks for (`#<tab>/<section>`), if any. */
  section?: string;
  /** Sections this person may not see. Decided by the tab: the map holds no access rules. */
  hidden?: (sectionId: string) => boolean;
  /** Shown above the sections whatever is open. */
  pinned?: ReactNode;
  /** The content of the open section. */
  children: (active: string) => ReactNode;
};

/**
 * The sections of one Settings tab: which are shown, which is open, and the address that follows
 * it. One implementation for every tab that has sections and "Show advanced settings"; System,
 * which has neither a heading nor advanced sections, keeps its own short list.
 *
 * - Shown: every section the person may see; with "Show advanced settings" off, only the plain
 *   ones plus the one a link asked for.
 * - Open: the linked section when it is shown, else the first shown one.
 * - Turning Advanced off (the person's own click, never an effect) leaves a section it hides.
 */
export const SettingsSections = ({ tabId, section, hidden, pinned, children }: Props) => {
  const navigate = useNavigate();
  const tab = settingsTabInfo(tabId);
  const [showAdvanced] = useShowAdvanced();

  const allowed = tab.sections.filter((entry) => !hidden?.(entry.id));
  const linked = section && allowed.some((entry) => entry.id === section) ? section : undefined;
  const shown: SettingsSectionInfo[] = visibleSections([...allowed], showAdvanced, linked);
  const firstShown = shown[0]?.id ?? null;

  const [chosen, setChosen] = useState<string | null>(linked ?? firstShown);
  useEffect(() => {
    if (linked) setChosen(linked);
  }, [linked]);

  // Clamp at render: the open section is always one that is shown.
  const active = chosen !== null ? firstVisibleId(shown, chosen) : firstShown;

  const goTo = (next: string) => {
    setChosen(next);
    void navigate(`#${tab.id}/${next}`, { replace: true });
  };

  const onTurnOff = () => {
    const plain = visibleSections([...allowed], false);
    if (plain.some((entry) => entry.id === active)) return;
    const target = plain[0]?.id;
    if (target) goTo(target);
    else void navigate(`#${tab.id}`, { replace: true });
  };

  const hasAdvanced = allowed.some((entry) => entry.advanced);
  // What Advanced off leaves out of this tab, by name: a tab that shows one or two sections
  // says what else is in it, so nobody concludes the rest was removed.
  const notShown = allowed.filter((entry) => !shown.some((seen) => seen.id === entry.id));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:justify-between md:items-start">
        <div>
          <h2 className="font-display text-xl font-semibold">{tab.label}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{tab.description}</p>
        </div>
        {hasAdvanced && <AdvancedToggle onTurnOff={onTurnOff} />}
      </div>
      {pinned}
      {notShown.length > 0 && active !== null && (
        <p className="text-sm text-muted-foreground" data-testid="settings-also-here">
          Also here: {notShown.map((entry) => entry.label).join(', ')}. Show advanced settings to
          see {notShown.length === 1 ? 'it' : 'them'}.
        </p>
      )}
      {active === null ? (
        <p className="text-sm text-muted-foreground">
          {notShown.length > 0
            ? `Here: ${notShown.map((entry) => entry.label).join(', ')}. Show advanced settings to see ${notShown.length === 1 ? 'it' : 'them'}.`
            : 'Nothing to show here.'}
        </p>
      ) : (
        <Tabs<string>
          tabs={shown.map((entry) => ({
            id: entry.id,
            label: entry.label,
            description: entry.description,
          }))}
          activeTab={active}
          onTabChange={goTo}
          variant="simple"
          showIcons={false}
        >
          {children(active)}
        </Tabs>
      )}
    </div>
  );
};
