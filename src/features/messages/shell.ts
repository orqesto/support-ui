/**
 * The light public entry of this feature: leaf files only, never `./index`. Use it from the app
 * shell (App and its route helpers, the layout, the processing indicator: code every page loads
 * first; CI `npm run check:shell`) and from any other feature that needs a small non-UI piece
 * (a hook, constant or helper). Importing the index instead loads the whole feature, in the
 * page's bundle and in every test that renders the importer. UI comes from `@/features/messages`.
 */
export { bareStatusLabel, hashNameToLabelColor } from './components/inboxCardHelpers';
export {
  autoReplySentLabel,
  autoReplyWithheldLabel,
  holdWhyOf,
} from './components/messageActivityTimeline';
export {
  AUTO_REPLY_CHANNEL_LABEL,
  AUTO_REPLY_REASON_FILTERS,
  WOULD_SEND,
  allowedByWords,
  anyAutoReplyReasonLabel,
  reasonFilterQuery,
} from './components/autoReplyReasons';
export {
  addNoopenerHook,
  answerToEditorHtml,
  channelName,
  COMPOSER_AI_TOOL,
  COMPOSER_TOOL,
  LABEL,
  proxyRemoteImages,
  relativeTime,
} from './components/messageDetailConstants';
export { useIsPhone, useSafeMediaQuery } from './hooks/useIsPhone';
export { useSharedLinkWorkspace } from './hooks/useSharedLinkWorkspace';
export { useMessagesStore } from './stores/messagesStore';
export { usePresenceReport } from './presence/usePresenceReport';
/** The threads merged away in this tab (never read again; an unmerge takes one off). */
export { markMergedAway, markRestored, wasMergedAway } from './components/mergedAwayThreads';
