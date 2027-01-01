import { describe, expect, it } from 'vitest';
import { SETTINGS_TABS_INFO, settingsSectionInfo, settingsTabInfo } from '@/lib/settingsMap';

describe('the Settings map', () => {
  it('names every tab once, and every section once within its tab', () => {
    const tabIds = SETTINGS_TABS_INFO.map((tab) => tab.id);
    expect(new Set(tabIds).size).toBe(tabIds.length);
    for (const tab of SETTINGS_TABS_INFO) {
      const sectionIds = tab.sections.map((section) => section.id);
      expect(new Set(sectionIds).size, tab.id).toBe(sectionIds.length);
    }
  });

  it('gives every tab and section a label and a description', () => {
    for (const tab of SETTINGS_TABS_INFO) {
      for (const entry of [tab, ...tab.sections]) {
        expect(entry.label.trim(), `${tab.id}/${entry.id}`).not.toBe('');
        expect(entry.description.trim(), `${tab.id}/${entry.id}`).not.toBe('');
      }
    }
  });

  it('finds a tab and a section by id, and refuses an id that is not there', () => {
    expect(settingsTabInfo('rules').label).toBe('Rules');
    expect(settingsSectionInfo('rules', 'spam').advanced).toBe(true);
    expect(settingsSectionInfo('rules', 'priority').advanced).toBeUndefined();
    expect(() => settingsTabInfo('no-such-tab')).toThrow('No Settings tab');
    expect(() => settingsSectionInfo('rules', 'no-such-section')).toThrow('No Settings section');
    // CONTROL: a section of another tab is not found under this one.
    expect(() => settingsSectionInfo('rules', 'auto-reply')).toThrow('No Settings section');
  });
});
