import { safeCssColor } from '@/lib/utils';
import { useEffect, useRef, useState } from 'react';
import { Plus, Code, Trash2, Edit, Power, Globe, Palette, MessageSquare, Copy, Check } from 'lucide-react';
import DepartmentBadge from '@/components/admin/DepartmentBadge';
import { chatWidgetService, type ChatWidget } from '@/features/settings/services/chatWidget.service';
import { useHipaaMode } from '@/hooks/useHipaaMode';
import { HipaaOffNote } from '@/components/shared/HipaaOffNote';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { AI_ANSWERS_HELP, ChatWidgetModal } from './modals/ChatWidgetModal';
import { ChatWidgetChats } from './ChatWidgetChats';
import { Toggle } from '@/components/ui/Toggle';
import { EmbedCodeModal } from './modals/EmbedCodeModal';
import { logger } from '@/lib/logger';
import { useAiDraftsOff } from '@/features/settings/hooks/useAiDraftsOff';

export const ChatWidgetSettings = () => {
  const [widgets, setWidgets] = useState<ChatWidget[]>([]);
  const hipaaMode = useHipaaMode();
  const { off: aiDraftsOff } = useAiDraftsOff();
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingWidget, setEditingWidget] = useState<ChatWidget | null>(null);
  const [embedCodeWidget, setEmbedCodeWidget] = useState<ChatWidget | null>(null);
  /** The widget whose chats are open (read-only list + transcript). */
  const [chatsWidget, setChatsWidget] = useState<ChatWidget | null>(null);
  const [chatsSession, setChatsSession] = useState<number | null>(null);
  // A link to one chat (`#integrations/chat-widgets?widget=5&chat=900`, from an audit row of a
  // chat that is not in the inbox): once the widgets are listed, that widget's Chats open on it.
  const linkedRef = useRef(false);
  useEffect(() => {
    if (linkedRef.current || widgets.length === 0) return;
    const query = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    const widgetId = Number(query.get('widget'));
    const sessionId = Number(query.get('chat'));
    const linked = widgets.find((row) => row.id === widgetId);
    if (!linked || !Number.isInteger(sessionId) || sessionId <= 0) return;
    linkedRef.current = true;
    setChatsSession(sessionId);
    setChatsWidget(linked);
  }, [widgets]);
  const [deletingWidget, setDeletingWidget] = useState<ChatWidget | null>(null);
  // The widgets whose "AI answers" save is in flight (and the re-read after it): their switch is
  // out of use, so two quick clicks cannot send two saves that race. The ref also stops a second
  // click that lands before the re-render.
  const [aiAnswersSaving, setAiAnswersSaving] = useState<ReadonlySet<number>>(() => new Set());
  const aiAnswersSavingRef = useRef<Set<number>>(new Set());
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [alertDialog, setAlertDialog] = useState<{
    open: boolean;
    title: string;
    description: string;
    variant: 'info' | 'warning' | 'error' | 'success';
  }>({
    open: false,
    title: '',
    description: '',
    variant: 'info',
  });

  useEffect(() => {
    fetchWidgets().catch((err) => { logger.error(err); });
  }, []);

  const fetchWidgets = async () => {
    try {
      const response = await chatWidgetService.getAll();
      if (response.success && response.data) {
        setWidgets(response.data);
      }
    } catch (error) {
      logger.error('Failed to fetch chat widgets:', error);
      setAlertDialog({
        open: true,
        title: 'Error',
        description: 'Failed to load chat widgets',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  /** The card's "AI answers" switch: saved at once, and shown as the server stored it. */
  const handleAiAnswers = async (widget: ChatWidget, next: boolean) => {
    if (aiAnswersSavingRef.current.has(widget.id)) return;
    aiAnswersSavingRef.current.add(widget.id);
    setAiAnswersSaving(new Set(aiAnswersSavingRef.current));
    try {
      await chatWidgetService.update(widget.id, { aiAnswersEnabled: next });
    } catch (err) {
      logger.error('Failed to switch AI answers:', err);
      setAlertDialog({
        open: true,
        title: 'Error',
        description: 'The AI answers switch could not be saved.',
        variant: 'error',
      });
    }
    try {
      await fetchWidgets().catch((err: unknown) => logger.error(err));
    } finally {
      aiAnswersSavingRef.current.delete(widget.id);
      setAiAnswersSaving(new Set(aiAnswersSavingRef.current));
    }
  };

  const handleToggle = async (widget: ChatWidget) => {
    try {
      await chatWidgetService.update(widget.id, { enabled: !widget.enabled });
      await fetchWidgets();
      setAlertDialog({
        open: true,
        title: 'Success',
        description: `Widget ${!widget.enabled ? 'enabled' : 'disabled'} successfully`,
        variant: 'success',
      });
    } catch (error) {
      logger.error('Failed to toggle widget:', error);
      setAlertDialog({
        open: true,
        title: 'Error',
        description: 'Failed to update widget',
        variant: 'error',
      });
    }
  };

  const handleDeleteClick = (widget: ChatWidget) => {
    setDeletingWidget(widget);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingWidget) return;

    try {
      await chatWidgetService.delete(deletingWidget.id);
      await fetchWidgets();
      setAlertDialog({
        open: true,
        title: 'Success',
        description: 'Widget deleted successfully',
        variant: 'success',
      });
    } catch (error) {
      logger.error('Failed to delete widget:', error);
      setAlertDialog({
        open: true,
        title: 'Error',
        description: 'Failed to delete widget',
        variant: 'error',
      });
    } finally {
      setDeletingWidget(null);
    }
  };

  const handleCopyKey = async (widget: ChatWidget) => {
    try {
      await navigator.clipboard.writeText(widget.widgetKey);
      setCopiedId(widget.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (error) {
      logger.error('Failed to copy:', error);
    }
  };

  if (loading) {
    return <div className="py-12 text-center">Loading chat widgets...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold">Chat Widgets</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {aiDraftsOff
              ? 'Embeddable chat widgets for your website. AI drafts are off, so they collect the visitor’s email and hand the chat to your people.'
              : 'Embeddable AI-powered chat widgets for your website'}
          </p>
        </div>
        {!hipaaMode && (
          <Button onClick={() => setShowCreateModal(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Create Widget
          </Button>
        )}
      </div>

      {hipaaMode && <HipaaOffNote />}

      {widgets.length === 0 ? (
        <Card className="p-12 text-center">
          <MessageSquare className="mx-auto h-12 w-12 text-muted-foreground" />
          <h3 className="font-display mt-4 text-lg font-semibold">No chat widgets yet</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Create your first chat widget to embed on your website
          </p>
          {!hipaaMode && (
            <Button className="mt-4" onClick={() => setShowCreateModal(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Create Widget
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {widgets.map((widget) => (
            <Card key={widget.id} className="p-6">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display font-semibold">{widget.name}</h3>
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-1 text-xs font-medium ${
                        widget.enabled
                          ? 'bg-success-muted text-success'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {widget.enabled ? 'Active' : 'Disabled'}
                    </span>
                    {widget.aiAnswersEnabled === false && (
                      <Badge variant="secondary" title={AI_ANSWERS_HELP}>
                        AI answers off
                      </Badge>
                    )}
                    {/* Strictly null: an older backend omits the field, and "unknown" is not
                        "missing". With drafts off the widget only hands chats over, and without
                        an account nobody can answer the visitor by email. */}
                    {aiDraftsOff && widget.escalationSourceId === null && (
                      <Badge
                        variant="warning"
                        title="AI drafts are off, so this widget hands chats to your people — but with no email account selected, they cannot reply to visitors by email."
                      >
                        No email account for replies
                      </Badge>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                    <DepartmentBadge departmentId={widget.departmentId} />
                    <span className="capitalize">{widget.position.replace('-', ' ')}</span>
                  </div>
                </div>
                {(!hipaaMode || widget.enabled) && (
                  <Button
                    aria-label="Enable or pause this widget"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleToggle(widget)}
                    title={widget.enabled ? 'Disable' : 'Enable'}
                  >
                    <Power
                      className={`h-4 w-4 ${widget.enabled ? 'text-success' : 'text-faint-foreground'}`}
                    />
                  </Button>
                )}
              </div>

              <div className="mt-4 space-y-2">
                {widget.welcomeMessage && (
                  <div className="flex items-start gap-2 text-sm">
                    <MessageSquare className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground line-clamp-2">
                      {widget.welcomeMessage}
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-2 text-sm">
                  <Palette className="h-4 w-4 text-muted-foreground" />
                  <span className="text-muted-foreground">Color:</span>
                  <div
                    className="h-4 w-4 rounded border"
                    style={{ backgroundColor: safeCssColor(widget.primaryColor) }}
                  />
                  <span className="font-mono text-xs">{widget.primaryColor}</span>
                </div>
                {widget.allowedDomains.length > 0 && (
                  <div className="flex items-start gap-2 text-sm">
                    <Globe className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground">
                      {widget.allowedDomains.length} allowed domain(s)
                    </span>
                  </div>
                )}
              </div>

              {/* Only on a backend that has the switch (it sends the field). */}
              {!hipaaMode && widget.aiAnswersEnabled !== undefined && (
                <div className="mt-4 flex gap-3 justify-between items-start">
                  <div>
                    <p className="text-sm font-medium">
                      AI answers
                    </p>
                    <p className="text-[11px] text-muted-foreground">{AI_ANSWERS_HELP}</p>
                  </div>
                  <Toggle
                    ariaLabel={`AI answers for ${widget.name}`}
                    checked={widget.aiAnswersEnabled}
                    disabled={aiAnswersSaving.has(widget.id)}
                    onChange={(next) => void handleAiAnswers(widget, next)}
                  />
                </div>
              )}

              {!hipaaMode && (
                <div className="mt-4 flex items-center gap-2 rounded bg-muted p-2">
                  <Code className="h-4 w-4 text-muted-foreground" />
                  <code className="flex-1 truncate text-xs font-mono">{widget.widgetKey}</code>
                  <Button
                    aria-label="Copy widget key"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleCopyKey(widget)}
                    title="Copy widget key"
                  >
                    {copiedId === widget.id ? (
                      <Check className="h-4 w-4 text-success" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              )}

              <div className="mt-4 flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  onClick={() => setChatsWidget(widget)}
                >
                  <MessageSquare className="mr-2 h-4 w-4" />
                  Chats
                </Button>
                {!hipaaMode && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    onClick={() => setEmbedCodeWidget(widget)}
                  >
                    <Code className="mr-2 h-4 w-4" />
                    Embed Code
                  </Button>
                )}
                {!hipaaMode && (
                  <Button
                    aria-label="Edit widget"
                    title="Edit widget"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingWidget(widget)}
                  >
                    <Edit className="h-4 w-4" />
                  </Button>
                )}
                <Button
                  aria-label="Delete widget"
                  title="Delete widget"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDeleteClick(widget)}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <ChatWidgetModal
        open={showCreateModal || !!editingWidget}
        widget={editingWidget}
        onClose={() => {
          setShowCreateModal(false);
          setEditingWidget(null);
        }}
        onSuccess={() => {
          setShowCreateModal(false);
          setEditingWidget(null);
          fetchWidgets().catch((err) => { logger.error(err); });
        }}
        onShowAlert={setAlertDialog}
      />

      <ChatWidgetChats
        widget={chatsWidget}
        initialSessionId={chatsSession}
        onClose={() => {
          setChatsWidget(null);
          setChatsSession(null);
        }}
      />

      <EmbedCodeModal
        widget={embedCodeWidget}
        onClose={() => setEmbedCodeWidget(null)}
      />

      <ConfirmDialog
        open={!!deletingWidget}
        onOpenChange={(open) => !open && setDeletingWidget(null)}
        onConfirm={handleDeleteConfirm}
        title="Delete Chat Widget"
        description={`Delete widget "${deletingWidget?.name}"? This will also delete all associated sessions and messages.`}
        confirmText="Delete"
        cancelText="Cancel"
        variant="danger"
      />

      <AlertDialog
        open={alertDialog.open}
        title={alertDialog.title}
        description={alertDialog.description}
        variant={alertDialog.variant}
        onOpenChange={(open) => setAlertDialog({ ...alertDialog, open })}
      />
    </div>
  );
};
