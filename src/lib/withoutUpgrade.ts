import { useHipaaModeStore } from '@/stores/hipaaModeStore';

/**
 * In HIPAA mode nobody can pay here: a sentence loses its offer to upgrade or buy. First the offer
 * beside another way out ("… or upgrade"), then a whole offer of its own. Off: unchanged.
 */
export const withoutUpgrade = <T extends string | undefined>(text: T): T | string =>
  text && useHipaaModeStore.getState().hipaaMode
    ? text
        .replace(/,? or upgrade( your plan)?|upgrade,? or /gi, '')
        .replace(/[;—. ]*[^.;—]*(upgrad|buy)[^.]*/gi, '')
        .replace(/\. c/, '. C')
    : text;
