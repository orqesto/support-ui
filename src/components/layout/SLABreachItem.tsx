import { Link } from 'react-router-dom';
import { AlertTriangle, Clock, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { type SLABreachNotification } from '@/hooks/useSLANotifications';
import { formatBreachAmount, minutesOver } from '@/components/layout/notificationFormat';
import { useNow } from '@/hooks/useNow';
import { senderLabel } from '@/lib/visitorEmail';
import { settingsPath, settingsPathText } from '@/lib/settingsMap';

/**
 * ⚠️ The default arm is load-bearing, not defensive padding. The bell's kind filter is
 * deliberately fail-OPEN (a real breach must never be hidden by a denylist), so any kind
 * without its own surface lands here — `ai_provider_down` and `mailbox_address_undeclared`
 * do today. With no default this returned `undefined` and the row rendered as an amber
 * breach with a blank label: worse than either showing it properly or not showing it,
 * because a blank row tells the reader nothing AND looks like a bug.
 */
/** `auto_reply_check_unreadable`: the reply check could not be read, so replies are being held. */
const AUTO_REPLY_CHECK = 'auto_reply_check';
/** `kb_action_switched_back`: the nightly check moved a KB action from Automatic to Shadow. */
const KB_AUTOMATIC_ACTION = 'kb_automatic_action';

export const typeLabel = (type: SLABreachNotification['type']): string => {
  switch (type) {
    case 'message':
    case 'conversation':
      return 'Thread SLA';
    case 'message_resolution':
      return 'Thread — Resolution';
    case 'ticket':
      return 'Ticket SLA';
    case 'ticket_first_response':
      return 'Ticket — First Response';
    case 'ticket_resolution':
      return 'Ticket — Resolution';
    case 'slack_connection':
    case 'slack_channel_route':
      return 'Slack notifications';
    default:
      if ((type as string) === AUTO_REPLY_CHECK) return 'Automatic replies';
      if ((type as string) === KB_AUTOMATIC_ACTION) return 'Knowledge base';
      return 'Notification';
  }
};

export const SLABreachItem = ({
  notification,
  onDismiss,
}: {
  notification: SLABreachNotification;
  onDismiss: (id: number) => void;
}) => {
  // The minutes over keep growing while the bell is open (the server no longer rewrites the row).
  const now = useNow(60_000);
  const isCritical = notification.severity === 'critical';
  // `slack_connection_broken`: the whole connection (token revoked) or one channel (bot removed,
  // channel archived) stopped working. Not a breach — no overrun, no SLA target — and the fix is
  // on the settings page, so it links there instead of to a thread or ticket.
  const isSlack =
    notification.type === 'slack_connection' || notification.type === 'slack_channel_route';
  // Not a breach either: no overrun, and its entity is the workspace — it links to the AI
  // providers (Settings › Integrations), where the model that checks the replies is set.
  const isReplyCheck = (notification.type as string) === AUTO_REPLY_CHECK;
  const isKbAction = (notification.type as string) === KB_AUTOMATIC_ACTION;
  const isNotice = isSlack || isReplyCheck || isKbAction;
  const href = isReplyCheck
    ? settingsPath('ai', 'ai-providers')
    : isKbAction
      ? '/settings#ai/automatic-actions'
      : isSlack
        ? '/settings#notifications'
        : notification.type === 'message' ||
            notification.type === 'message_resolution' ||
            notification.type === 'conversation'
          ? `/threads/${notification.entityId}`
          : `/tickets/${notification.entityId}`;
  return (
    <div
      className={cn(
        'relative flex gap-3 items-start p-3 text-sm rounded-lg border transition-opacity hover:opacity-90',
        isCritical
          ? 'bg-destructive-muted border-destructive-line'
          : 'bg-warning-muted border-warning-line'
      )}
    >
      <AlertTriangle
        className={cn('mt-0.5 w-4 h-4 shrink-0', isCritical ? 'text-destructive' : 'text-warning')}
      />
      <div className="flex-1 min-w-0">
        <div className="flex gap-2 justify-between items-center">
          <span className="font-medium text-foreground">{typeLabel(notification.type)}</span>
          <div className="flex gap-1 items-center shrink-0">
            {!isNotice && (
              <span
                className={cn(
                  'text-xs font-semibold shrink-0',
                  isCritical ? 'text-destructive' : 'text-warning'
                )}
              >
                {formatBreachAmount(minutesOver(notification, now))}
              </span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => onDismiss(notification.id)}
              className="relative z-[2] flex justify-center items-center w-4 h-4 p-0 rounded hover:bg-black/10 dark:hover:bg-white/10 text-muted-foreground"
              title="Dismiss"
              aria-label="Dismiss"
            >
              <X className="w-3 h-3" />
            </Button>
          </div>
        </div>
        <p className="mt-0.5 truncate text-muted-foreground">
          {notification.details.title ??
            notification.details.subject ??
            senderLabel(notification.details.sender)}
        </p>
        {isReplyCheck ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Replies that could not be checked are kept as drafts for a person, not sent. Check the
            AI provider in {settingsPathText('ai', 'ai-providers')}.
          </p>
        ) : isKbAction ? (
          <p className="mt-1 text-xs text-muted-foreground">{notification.details.subject}</p>
        ) : isSlack ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {notification.details.subject ??
              (notification.type === 'slack_channel_route'
                ? `Check the Slack channel in ${settingsPathText('notifications', 'slack')}.`
                : `Open ${settingsPathText('notifications', 'slack')} to reconnect Slack.`)}
          </p>
        ) : (
          <div className="flex gap-2 items-center mt-1 text-xs text-muted-foreground">
            {notification.details.channel && (
              <span className="capitalize">{notification.details.channel}</span>
            )}
            {notification.details.priority && (
              <span className="capitalize">{notification.details.priority} priority</span>
            )}
            <span className="flex gap-1 items-center ml-auto">
              <Clock className="w-3 h-3" />
              {notification.details.targetMinutes !== null &&
              notification.details.targetMinutes !== undefined
                ? `SLA: ${notification.details.targetMinutes < 60 ? `${notification.details.targetMinutes}m` : `${Math.round(notification.details.targetMinutes / 60)}h`}`
                : ''}
            </span>
          </div>
        )}
      </div>
      <Link
        to={href}
        className="absolute inset-0 z-[1] rounded-lg"
        aria-label={typeLabel(notification.type)}
      />
    </div>
  );
};
