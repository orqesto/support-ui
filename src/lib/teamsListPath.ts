import { settingsPath } from '@/lib/settingsMap';

/** Settings › Teams, the list. */
export const TEAMS_LIST_PATH = settingsPath('teams');

/** One team's page; not the new-team page. */
export const isTeamPagePath = (pathname: string): boolean =>
  /^\/settings\/teams\/\d+\/?$/.test(pathname);
