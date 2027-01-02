import { useHipaaMode } from '@/hooks/useHipaaMode';
import { HipaaOffNote, isHipaaBlockedType } from '@/components/shared/HipaaOffNote';
import { HIPAA_OFF_TEXT } from '@/lib/hipaa';
import { useCallback, useEffect, useState } from 'react';
import { AtSign, Building2, Check, ChevronDown, Hash, Mail, MessageCircle, Send } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { isConnectedChannel } from '@/components/onboarding/connectedChannel';
import { EmailIntegrationCard, GmailIntegrationCard, MicrosoftIntegrationCard, SlackIntegrationCard, TelegramIntegrationCard, WhatsAppIntegrationCard, type AlertState } from '@/features/settings';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { GMAIL_OAUTH_PENDING_CONFIG_KEY, useGmailOAuthAvailability, useMicrosoftCard } from '@/features/settings';
import { integrationsService, type Integration } from '@/services/integrations.service';
import { isMicrosoftSource } from '@/lib/mailSource';
import { microsoftHandoff } from '@/lib/oauthHandoff';
import { pausedSourceState } from '@/lib/pausedSourceState';
import { logger } from '@/lib/logger';
import { cn } from '@/lib/utils';

type Props = {
  /** Notifies the wizard whether at least one message source is connected (for the Next label). */
  onConnectedChange: (connected: boolean) => void;
};

type ChannelKey = 'gmail' | 'microsoft' | 'email' | 'telegram' | 'slack' | 'whatsapp';

const CHANNELS: {
  key: ChannelKey;
  label: string;
  description: string;
  icon: LucideIcon;
}[] = [
  { key: 'gmail', label: 'Gmail', description: 'Connect a Google inbox with OAuth', icon: Mail },
  {
    key: 'microsoft',
    label: 'Microsoft 365',
    description: 'Connect a Microsoft 365 mailbox',
    icon: Building2,
  },
  { key: 'email', label: 'Email (IMAP)', description: 'Any mailbox via IMAP/SMTP', icon: AtSign },
  {
    key: 'telegram',
    label: 'Telegram',
    description: 'Receive messages from a Telegram bot',
    icon: Send,
  },
  { key: 'slack', label: 'Slack', description: 'Connect a Slack workspace', icon: Hash },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    description: 'Connect a WhatsApp Business number',
    icon: MessageCircle,
  },
];

/** A Microsoft 365 mailbox is a source of type `email`, with a row of its own here. */
const channelOf = (item: Integration): string => (isMicrosoftSource(item) ? 'microsoft' : item.type);

/**
 * The row to open on a return from a blocked-popup sign-in: its card must be mounted to finish it.
 * Microsoft by the code that came back (a left-over config says nothing), Gmail as ever.
 */
const returningChannel = (): ChannelKey | null => {
  if (typeof window === 'undefined') return null;
  const held = (key: string) => Boolean(window.sessionStorage.getItem(key));
  if (held(microsoftHandoff.pendingConfigKey) && held(microsoftHandoff.payloadKey)) {
    return 'microsoft';
  }
  return held(GMAIL_OAUTH_PENDING_CONFIG_KEY) ? 'gmail' : null;
};

/**
 * Step 4 — connect message channels. A light chooser: one compact row per channel
 * with its connected count; expanding a row reveals that channel's existing
 * connect card (only one open at a time), so the step isn't four stacked cards.
 * Optional — connect one or more now, or skip and add them later in Settings.
 */
export const ChannelsStep = ({ onConnectedChange }: Props) => {
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [loading, setLoading] = useState(true);
  const [openKey, setOpenKey] = useState<ChannelKey | null>(returningChannel);
  const [alertDialog, setAlertDialog] = useState<AlertState>({
    open: false,
    title: '',
    description: '',
    variant: 'info',
  });

  const fetchIntegrations = useCallback(async () => {
    try {
      const response = await integrationsService.getAll();
      // An unsuccessful read keeps the rows on screen and REJECTS, like the Settings page's read:
      // this is the Gmail row's `onRefresh`, and a start whose re-read failed must know it, or the
      // stale row keeps saying "waiting for review" for a mailbox that has started.
      if (!response.success || !response.data) {
        throw new Error(response.error ?? 'Failed to fetch integrations');
      }
      const list = response.data;
      setIntegrations(list);
      // ⛔ Deliberately NOT `&& !item.isKnowledgeBase`. A mailbox marked as a Knowledge
      // Base source is still a connected channel: everything arriving AFTER its cutoff is
      // live mail, which is exactly how the largest client deployment is configured (one
      // mailbox, badged both Support and Knowledge Base).
      //
      // Excluding them made this step contradict its own instructions. The tip above tells
      // the user to tick "Use as Knowledge Base source" when adding a mailbox; doing so set
      // `isKnowledgeBase`, which hid the mailbox from the list, reported "Not connected",
      // and blocked "Finish setup" on step 6 with "connect a channel" — for a channel they
      // had just connected. Confirmed on staging: the source existed the whole time.
      onConnectedChange(list.some(isConnectedChannel));
    } catch (error) {
      logger.error('Failed to fetch integrations:', error);
      throw error;
    } finally {
      setLoading(false);
    }
  }, [onConnectedChange]);

  useEffect(() => {
    // Logged in fetchIntegrations; the first read has no one else to tell.
    fetchIntegrations().catch(() => undefined);
  }, [fetchIntegrations]);

  const microsoft = useMicrosoftCard(integrations);
  const { connectedRow } = microsoft;
  const rows = connectedRow ? [...integrations, connectedRow] : integrations;
  // After every read of the list, which says "not connected" while it leaves this one out.
  useEffect(() => {
    if (connectedRow) onConnectedChange(true);
  }, [connectedRow, integrations, onConnectedChange]);

  // Counts every mailbox on the channel, KB-marked or not — see the note in
  // fetchIntegrations. A row that says "Not connected" above a mailbox the user just added
  // is worse than no count at all.
  const countFor = (key: ChannelKey) => rows.filter((item) => channelOf(item) === key).length;
  // A just-connected Gmail mailbox is saved paused until its message count is reviewed. A
  // green "1 connected" over it said the opposite of the truth: nothing was syncing. Only that
  // mailbox has a review to open; a switched-off IMAP box, bot or Slack source is just not
  // syncing. The live ones are still counted beside it.
  const notSyncingFor = (key: ChannelKey) =>
    rows.filter((item) => channelOf(item) === key && !item.enabled).length;
  const awaitingReviewFor = (key: ChannelKey) =>
    rows.filter(
      (item) => channelOf(item) === key && pausedSourceState(item) === 'awaiting_review'
    ).length;

  const cardProps = {
    integrations,
    onRefresh: fetchIntegrations,
    onShowAlert: setAlertDialog,
  };

  // Gmail OAuth is Enterprise-only pre-CASA — drop it from onboarding for regular clients
  // (who use IMAP). null until known; only hide on an explicit false.
  const hipaaMode = useHipaaMode();
  const gmailAvailable = useGmailOAuthAvailability();
  const visibleChannels = CHANNELS.filter(
    ({ key }) =>
      (key !== 'gmail' || gmailAvailable !== false) && (key !== 'microsoft' || microsoft.visible)
  );

  const renderCard = (key: ChannelKey) => {
    if (hipaaMode && isHipaaBlockedType(key)) return <HipaaOffNote />;
    switch (key) {
      // No `defaultKB` on either mailbox card — the same way Settings mounts them.
      // `defaultKB={false}` made the card's own list filter to `isKnowledgeBase === false`, so
      // a mailbox added with the KB box ticked disappeared behind "No … accounts configured"
      // the moment it was created, while the row header (isConnectedChannel) said "1 connected".
      // #260 fixed that for IMAP only; Gmail kept it until 2026-09-18 (prod test-workspace:
      // a Gmail mailbox, KB-marked, listed in Settings, "No Gmail accounts connected" in the
      // wizard). The prop's other jobs are unchanged: `undefined` already falls back to a
      // non-KB create form and the plain heading.
      case 'gmail':
        return <GmailIntegrationCard {...cardProps} />;
      case 'email':
        return <EmailIntegrationCard {...cardProps} provider="password" />;
      case 'microsoft':
        return <MicrosoftIntegrationCard {...cardProps} canConnect={microsoft.canConnect} />;
      case 'telegram':
        return <TelegramIntegrationCard {...cardProps} />;
      case 'slack':
        return <SlackIntegrationCard {...cardProps} />;
      case 'whatsapp':
        return <WhatsAppIntegrationCard {...cardProps} />;
    }
  };

  if (loading) {
    return <div className="py-8 text-center text-muted-foreground">Loading…</div>;
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Connect the channels your customers reach you on — messages are fetched, analyzed and routed
        to your teams. Set up one or more now, or skip and add them anytime in Settings.
      </p>
      <p className="text-xs text-muted-foreground">
        Tip: when adding a mailbox, tick “Use as Knowledge Base source” to also learn answers from
        its past emails — no cutoff to pick, we index history from the moment you enable it.
      </p>

      <div className="divide-y divide-border overflow-hidden rounded-md border border-border">
        {visibleChannels.map(({ key, label, description, icon: Icon }) => {
          const count = countFor(key);
          const notSyncing = notSyncingFor(key);
          const open = openKey === key;
          return (
            <div key={key}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={open}
                onClick={() => setOpenKey(open ? null : key)}
                className="w-full items-center gap-3 p-3 h-auto text-left rounded-none hover:bg-muted/40"
              >
                <Icon className="h-5 w-5 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-foreground">{label}</div>
                  <div className="truncate text-sm text-muted-foreground">
                    {hipaaMode && isHipaaBlockedType(key) ? HIPAA_OFF_TEXT : description}
                  </div>
                </div>
                {count > notSyncing && (
                  <span className="flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                    <Check className="h-3 w-3" />
                    {count - notSyncing} connected
                  </span>
                )}
                {notSyncing > 0 && (
                  <Badge variant="warning" className="shrink-0">
                    {notSyncing} not syncing{awaitingReviewFor(key) > 0 ? ' — open to review' : ''}
                  </Badge>
                )}
                {count === 0 && (
                  <span className="shrink-0 text-xs text-muted-foreground">Not connected</span>
                )}
                <ChevronDown
                  className={cn(
                    'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
                    open && 'rotate-180'
                  )}
                  aria-hidden
                />
              </Button>
              {/* Closed during a Microsoft sign-in, its card stays mounted to show the result. */}
              {(open || (key === 'microsoft' && microsoft.busy)) && (
                <div hidden={!open} className="border-t border-border bg-muted/20 p-3">
                  {renderCard(key)}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <AlertDialog
        open={alertDialog.open}
        onOpenChange={(open) => setAlertDialog({ ...alertDialog, open })}
        title={alertDialog.title}
        description={alertDialog.description}
        variant={alertDialog.variant}
      />
    </div>
  );
};
