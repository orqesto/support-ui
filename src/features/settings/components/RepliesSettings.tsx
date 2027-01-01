import { useState } from 'react';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { Permission } from '@/types/roles';
import { AiDraftsSettings } from './AiDraftsSettings';
import { AutoReplyConfiguration } from './AutoReplyConfiguration';
import { BotTextsSection } from './BotTextsSection';
import { LeadQualificationGate } from './LeadQualificationGate';
import { ReplyTemplatesSettings } from './ReplyTemplatesSettings';
import { SettingsSections } from './SettingsSections';

type Props = {
  /** Section from the address (`/settings#replies/templates`). */
  section?: string;
};

/**
 * Settings › Replies: what Odly sends, or offers an agent, as a reply. Automatic replies, bot
 * texts and lead qualification came from the AI tab and reply templates from Rules (2026-12-31).
 * The "AI drafts off" switch sits above the sections and is the only copy of it.
 *
 * The tab needs VIEW_AI_SETTINGS, as the AI and Rules tabs did, so nobody gains a section by the
 * move; each section keeps the rule it had.
 */
export const RepliesSettings = ({ section }: Props) => {
  const { hasPermission } = usePermissions();
  const [alertDialog, setAlertDialog] = useState<{
    open: boolean;
    title: string;
    description: string;
    variant: 'success' | 'error' | 'warning' | 'info';
  }>({ open: false, title: '', description: '', variant: 'info' });

  const hidden = (sectionId: string): boolean => {
    // The backend refuses bot texts to everyone without MANAGE_AI_PROMPTS.
    if (sectionId === 'bot-texts') return !hasPermission(Permission.MANAGE_AI_PROMPTS);
    // Reply templates: every agent who can read messages uses them.
    if (sectionId === 'templates') return !hasPermission(Permission.VIEW_MESSAGES);
    return false;
  };

  return (
    <>
      <SettingsSections
        tabId="replies"
        section={section}
        hidden={hidden}
        pinned={<AiDraftsSettings />}
      >
        {(active) => (
          <>
            {active === 'auto-reply' && <AutoReplyConfiguration onShowAlert={setAlertDialog} />}
            {active === 'bot-texts' && <BotTextsSection />}
            {active === 'templates' && <ReplyTemplatesSettings />}
            {active === 'lead-qualification' && <LeadQualificationGate />}
          </>
        )}
      </SettingsSections>
      <AlertDialog
        open={alertDialog.open}
        onOpenChange={(open) => setAlertDialog({ ...alertDialog, open })}
        title={alertDialog.title}
        description={alertDialog.description}
        variant={alertDialog.variant}
      />
    </>
  );
};
