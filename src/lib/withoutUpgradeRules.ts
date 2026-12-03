/** Loaded only in HIPAA mode (useSettleHipaaMode). */
export const dropUpgrade = (text: string): string => text
    .replace(/pause one or upgrade to add more/i, 'pause one to add more')
    .replace(/[;,]? (?:—|-) upgrade (?:to|your)[^.]*|; upgrade to[^.]*/i, '')
    .replace(/ Upgrade (?:to|your plan)[^.]*\./, '')
    .replace(/ Buying more messages or upgrading adds to it\./, '')
    .replace(/ Ask an admin to buy more messages or upgrade\./, '')
    .replace(/upgrade,? or connect/i, (match) => (match.startsWith('U') ? 'Connect' : 'connect'))
    .replace(/,? or upgrade(?: to [^.]*| your plan)?/i, '');
