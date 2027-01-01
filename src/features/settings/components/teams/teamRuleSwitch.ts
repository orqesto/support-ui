import { detectionRuleService } from '@/features/settings/services/detectionRule.service';
import { priorityRuleService } from '@/features/settings/services/priorityRule.service';
import { routingRuleService } from '@/features/settings/services/routingRule.service';
import { settingsService } from '@/services/settings.service';

/**
 * Switching one rule on or off from the team page. Each flow goes through the same call its
 * Settings page makes, sending only the flag, so the backend does for it what it does there
 * (caches, history, the checks that can refuse a switch). A flow that is not here has no such
 * call and keeps a read-only state on the team page.
 */
const SWITCHES: Record<string, (id: number, on: boolean) => Promise<unknown>> = {
  spam: (id, on) => settingsService.updateSpamRule(id, { active: on }),
  detection: (id, on) => detectionRuleService.update(id, { active: on }),
  priority: (id, on) => priorityRuleService.update(id, { active: on }),
  prompts: (id, on) => settingsService.updatePromptTemplate(id, { active: on }),
  routing: (id, on) => routingRuleService.update(id, { enabled: on }),
};

export const canSwitchRules = (flow: string): boolean => Object.hasOwn(SWITCHES, flow);

export const switchTeamRule = (flow: string, id: number, on: boolean): Promise<unknown> => {
  const run = SWITCHES[flow];
  if (!run) return Promise.reject(new Error(`Rules of ${flow} cannot be switched here`));
  return run(id, on);
};
