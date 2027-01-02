import { HipaaOffNote } from '@/components/shared/HipaaOffNote';
import { useHipaaMode } from '@/hooks/useHipaaMode';
import { Button } from '@/components/ui/Button';
import { ConsolePageHeader } from '@/components/console/ConsolePageHeader';
import { ManagedAiDefaultsCard } from '@/components/console/platformDefaults/ManagedAiDefaultsCard';
import { DefaultStorageCard } from '@/components/console/platformDefaults/DefaultStorageCard';
import { ReasoningCard } from '@/components/console/platformDefaults/ReasoningCard';
import { KbCaptureCard } from '@/components/console/platformDefaults/KbCaptureCard';
import { AiDraftsCard } from '@/components/console/platformDefaults/AiDraftsCard';
import { CommentConditionGateCard } from '@/components/console/platformDefaults/CommentConditionGateCard';
import { ConfluenceRemovalHoldCard } from '@/components/console/platformDefaults/ConfluenceRemovalHoldCard';
import { CustomApiHealthCard } from '@/components/console/platformDefaults/CustomApiHealthCard';
import { SearchDeadlineCard } from '@/components/console/platformDefaults/SearchDeadlineCard';
import { AnalysisHourlyCard } from '@/components/console/platformDefaults/AnalysisHourlyCard';
import { FreeStarterCard } from '@/components/console/platformDefaults/FreeStarterCard';
import { OfflineTranslationCard } from '@/components/console/platformDefaults/OfflineTranslationCard';
import { EmbeddingThreadsCard } from '@/components/console/platformDefaults/EmbeddingThreadsCard';
import { IngestionCard } from '@/components/console/platformDefaults/IngestionCard';
import { PresenceCard } from '@/components/console/platformDefaults/PresenceCard';
import { RoutingProposalsCard } from '@/components/console/platformDefaults/RoutingProposalsCard';
import { SkillPatternsCard } from '@/components/console/platformDefaults/SkillPatternsCard';
import { AiTeamChoiceCard } from '@/components/console/platformDefaults/AiTeamChoiceCard';
import { KeywordMeaningMatchCard } from '@/components/console/platformDefaults/KeywordMeaningMatchCard';
import { DraftFileTextCard } from '@/components/console/platformDefaults/DraftFileTextCard';
import { ConsoleLoading } from '@/components/console/ConsoleLoading';
import { Alert } from '@/components/ui/Alert';
import { usePlatformSettings } from '@/hooks/usePlatformSettings';

/**
 * Platform Defaults (Epic #2) — global-admin console section. Lets an admin set the
 * managed-AI model/cost defaults and the default-storage target (incl. encrypted
 * secrets) live, without a deploy or a droplet .env edit. Every value resolves
 * DB → env → const on the BE; the source badges show which layer is in effect.
 */
export const PlatformDefaults = () => {
  const hipaaMode = useHipaaMode();
  const query = usePlatformSettings();

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        title="Platform Defaults"
        description="Managed-AI models, cost rates, default storage, knowledge-base capture, AI drafts, custom API health, mail-import limits, routing proposals and skill routing patterns — resolved DB → environment → built-in default."
      />

      {query.isLoading ? (
        <ConsoleLoading />
      ) : query.isError || !query.data ? (
        <Alert variant="danger">
          <div className="space-y-3">
            <p>Failed to load platform defaults.</p>
            <Button variant="secondary" onClick={() => query.refetch()}>
              Retry
            </Button>
          </div>
        </Alert>
      ) : (
        <div className="space-y-6">
          {hipaaMode && (
            <HipaaOffNote
              what="Odly AI"
              detail="New keys and models cannot be saved. A saved key can still be removed."
            />
          )}
          <ManagedAiDefaultsCard ai={query.data.ai} secrets={query.data.secrets} />
          <DefaultStorageCard storage={query.data.storage} />
          <ReasoningCard reasoning={query.data.reasoning} />
          <KbCaptureCard kb={query.data.kb} />
          <AiDraftsCard drafts={query.data.drafts} />
          <DraftFileTextCard setting={query.data.drafts?.draftFileText} />
          {/* They test the platform's own AI model, which HIPAA mode switches off. */}
          {!hipaaMode && (
            <>
              <CommentConditionGateCard />
              <CommentConditionGateCard
                kind="note_split"
                title="Guided note split check"
                description="When an agent presses AI draft with a note, the note is split into what to say to the customer and what is coaching for the writer. Until a model is trusted on this deployment (it passes Run test and an admin switches it on), the note check only warns and changes no draft. A model passes a fixed test first (0 facts dropped, coaching caught and say parts kept both at least 95 %, on the test notes and on a second set). Trust applies to the current test only: a changed test needs a new passing run."
              />
              <CommentConditionGateCard
                kind="cc_recheck"
                title="Cc-only draft check"
                description="A model is trusted to judge whether a draft for mail our team is only copied on answers something asked of us only after it passes a fixed test and an admin switches it on. Until then such drafts keep a warning. Trust applies to the current prompt only: a prompt change needs a new passing run."
              />
              <CommentConditionGateCard
                kind="team_category_pick"
                title="Team and category pick check"
                description="With this check passed and the workspace switch on, one small AI call picks the team and the category of a new email that no written rule decided, and Reanalyse can re-decide both. A model passes a fixed test of emails first (team and category right at least 95 %, wrong pick at most 3 %, on the test emails and on a second set). Trust applies to the current test only: a changed test needs a new passing run. Models that are not trusted keep the current behaviour."
              />
            </>
          )}
          <ConfluenceRemovalHoldCard setting={query.data.confluenceRemovalHold} />
          <CustomApiHealthCard customApi={query.data.customApi} />
          <AnalysisHourlyCard analysisHourly={query.data.analysisHourly} />
          <SearchDeadlineCard setting={query.data.searchRequestDeadline} />
          <FreeStarterCard />
          <IngestionCard ingestion={query.data.ingestion} fairOrder={query.data.fairOrder} />
          <EmbeddingThreadsCard embeddingThreads={query.data.embeddingThreads} />
          <OfflineTranslationCard />
          <PresenceCard presence={query.data.presence} />
          <RoutingProposalsCard routing={query.data.routing} />
          <AiTeamChoiceCard settings={query.data.aiTeamChoice} />
          <KeywordMeaningMatchCard setting={query.data.drafts?.keywordMeaningMatch} />
          <SkillPatternsCard caps={query.data.skillPatternCaps} />
        </div>
      )}
    </div>
  );
};
