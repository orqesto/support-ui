import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import DOMPurify from 'dompurify';
import { QueryClientProvider } from '@tanstack/react-query';
import { evictQueriesOnIdentityChange, pauseQueriesWhileIdle, queryClient } from '@/lib/queryClient';
import './index.css';
import './styles/tiptap.css';
import App from './App.tsx';
import { HipaaModeReader } from './hooks/useHipaaMode';
import { IdleSignOutWarningGate } from './components/shared/IdleSignOutWarningGate';
import { ThemeProvider } from './contexts/ThemeContext';
import { startIdleSignOut } from './lib/idleSignOut';
import { startUserIdleWatch } from './lib/userIdle';
import { startSessionRenewal } from './lib/sessionRenewal';
import { installStaleChunkReload } from './lib/lazyWithReload';
import { pruneUnsentDraftsOnce } from './lib/unsentDrafts';

// Force rel="noopener noreferrer" and target="_blank" on every anchor tag sanitized by DOMPurify.
// Guard prevents duplicate registration on HMR reloads.
if (!DOMPurify.isSupported || !(DOMPurify as { _anchorHookRegistered?: boolean })._anchorHookRegistered) {
  (DOMPurify as { _anchorHookRegistered?: boolean })._anchorHookRegistered = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      node.setAttribute('rel', 'noopener noreferrer');
      node.setAttribute('target', '_blank');
    }
  });
}

// Unsent drafts past their time go before anything can show them (lib/unsentDrafts).
pruneUnsentDraftsOnce();

// Nobody touches this tab for 10 minutes: it stops asking the server anything.
startUserIdleWatch();
pauseQueriesWhileIdle();
// On a server with an automatic sign-out: after its time without input. Elsewhere it does nothing.
startIdleSignOut();

// Renew the access token on a timer rather than letting a background poller discover its
// death with a 401. Started before render so a tab restored into an authenticated session
// schedules immediately.
startSessionRenewal();

// A chunk the last deploy removed (Vite's preload): reload once for the new build.
installStaleChunkReload();

// The cache is emptied when the signed-in user or the selected workspace changes (E-H3).
evictQueriesOnIdentityChange(queryClient);

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Failed to find the root element');
}

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <HipaaModeReader />
      <IdleSignOutWarningGate />
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>
);
