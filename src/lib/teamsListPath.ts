/** Settings › Teams, the list. */
export const TEAMS_LIST_PATH = '/settings#teams';

/** One team's page; not the new-team page. */
export const isTeamPagePath = (pathname: string): boolean =>
  /^\/settings\/teams\/\d+\/?$/.test(pathname);
