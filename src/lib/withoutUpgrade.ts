import { useHipaaModeStore } from '@/stores/hipaaModeStore';

/**
 * In HIPAA mode nobody can pay here: a sentence loses its offer to upgrade or buy. First the offer
 * beside another way out ("… or upgrade"), with what it is of ("to Pro", "at <address>"), then a
 * whole offer of its own. A dot inside an address or a number ends no sentence. Where nothing would
 * be left to stand alone, the text stays. Off: unchanged.
 */
export const withoutUpgrade = <T extends string | undefined>(text: T): T | string => {
  if (!text || !useHipaaModeStore.getState().hipaaMode) return text;
  const rest = text
    .replace(/,? or upgrade\b.*?(?=[.,;]\s|\.?$| to [a-su-z]\w\w)|[Uu]pgrade,? or /g, '')
    .replace(/[;—. ]*([^.;—]|\.\S)*\b(upgrad|buy)(e|ing)?\b([^.]|\.\S)*/gi, '')
    .replace(/\. c/, '. C');
  return /^\w/.test(rest) ? rest : text;
};
