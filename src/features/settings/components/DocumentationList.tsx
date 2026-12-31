import {
  FileText,
  Trash2,
  CheckCircle,
  AlertCircle,
  Clock,
  BookOpen,
  BarChart3,
  FileClock,
  Globe,
  Lock,
  FileCode,
  Scale,
  ScrollText,
  Mail,
  Download,
  Eye,
  CheckSquare,
  Power,
  PowerOff,
  Square,
  ShieldAlert,
} from 'lucide-react';
import { API_BASE_URL } from '@/lib/config';
import { useState } from 'react';
import DepartmentBadge from '@/components/admin/DepartmentBadge';
import { ExplainedBadge } from '@/components/shared/ExplainedBadge';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SearchInput } from '@/components/ui/SearchInput';
import { daysSince, formatStaleAge, isStale, KB_STALE_AFTER_DAYS } from '@/lib/kbStaleness';
import { formatDate } from '@/lib/utils';
import {
  isUnreadableOnly,
  personalDataLabel,
  personalDataReasonText,
  type Documentation,
  type DocumentType,
  type DocumentationProgress,
} from '@/features/kb/shell';
import { useTeamsEnabled } from '@/hooks/useTeamsEnabled';
import { settingsPathText } from '@/lib/settingsMap';

type DocumentationListProps = {
  docs: Documentation[];
  selectedDocs: Set<number>;
  docProgress: Record<number, DocumentationProgress>;
  highlightDocId?: number;
  onToggleDoc: (id: number) => void;
  onToggleAll: (visibleIds: number[]) => void;
  /** Asked with the ids the current filter SHOWS, so the confirm can say what it does not. */
  onBulkDelete: (visibleIds: number[]) => void;
  onViewContent: (doc: Documentation) => void;
  onToggleEnabled: (doc: Documentation) => void;
  onDeleteClick: (id: number) => void;
  /**
   * May this user open a document the personal-data check holds back (the backend serves its
   * content to `manage_ai_prompts` only)? Without it the badge and the reason still show.
   */
  canOpenHeldDocuments?: boolean;
};

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

const getDocumentTypeBadge = (type: DocumentType) => {
  const config = {
    technical: { icon: FileCode, label: 'Technical', color: 'blue' },
    nda: { icon: Lock, label: 'NDA', color: 'red' },
    legal: { icon: Scale, label: 'Legal', color: 'purple' },
    policy: { icon: ScrollText, label: 'Policy', color: 'indigo' },
    template: { icon: Mail, label: 'Template', color: 'green' },
    general: { icon: FileText, label: 'General', color: 'gray' },
  };

  const { icon: Icon, label, color } = config[type] || config.general;

  const colorClasses = {
    blue: 'text-blue-700 bg-primary-muted dark:text-blue-200',
    red: 'text-destructive bg-destructive-muted',
    purple: 'text-purple-700 bg-purple-100 dark:bg-purple-900 dark:text-purple-200',
    indigo: 'text-indigo-700 bg-primary-muted dark:text-indigo-200',
    green: 'text-success bg-success-muted',
    gray: 'text-muted-foreground bg-muted',
  };

  return (
    <span
      className={`inline-flex gap-1 items-center px-2 py-1 text-xs font-medium rounded-full ${colorClasses[color as keyof typeof colorClasses]}`}
    >
      <Icon className="w-3 h-3" />
      {label}
    </span>
  );
};

/**
 * What a manager does about a held document. Held only because the check could not finish on its
 * text (the backend's scan: the text is too complex for it — "shorten or simplify it"): there is no
 * found personal data to remove, so the advice is a shorter or simpler text (a new upload, or the
 * next sync of a changed page, is checked again; an unchanged page keeps its answer). Any real kind
 * beside it keeps "remove it".
 */
const heldDocumentAdvice = (kinds: readonly string[], confluence: boolean): string =>
  isUnreadableOnly(kinds)
    ? confluence
      ? 'Shorten or simplify the page in Confluence; the next sync checks it again.'
      : 'Upload a shorter or simpler version of the file; a new upload is checked again.'
    : `${
        confluence
          ? 'Remove it from the page in Confluence; the next sync checks it again.'
          : 'Remove it from the file and upload it again.'
      } Open it to see what to fix.`;

/**
 * A ready document the personal-data check has not reached: stored before the check existed, or
 * added while no AI was set up (BE personalDataWaitingOf: `ready` with no record). It stays in
 * answers (they read every `ready` document) until the one-time check reaches it.
 */
const NOT_YET_CHECKED_DOC_NOTE =
  'Not checked for personal data yet (stored before the check, or added while no AI was set up). It is used in answers and checked automatically.';

/**
 * A long file whose check goes on by itself (`personalDataCheckContinues`): in the FE's words, not
 * the server's "Not saved: …" — it is not used in answers (only `ready` documents are) until checked.
 */
const CHECK_CONTINUES_DOC_NOTE =
  'Large file: the personal-data check continues in parts; it is not used in answers until checked.';

const getStatusBadge = (doc: Documentation) => {
  // Held back for personal data: its own state, not the generic "Failed". No note on the badge:
  // the reason (with when it was checked and what to do) shows as text below it, read once in
  // order by everyone — a note would read it twice to screen readers (round 23).
  if (doc.personalData) {
    return (
      <Badge as="span" variant="warning" size="sm" className="gap-1">
        <ShieldAlert className="w-3 h-3" aria-hidden="true" />
        {personalDataLabel(doc.personalData.kinds)}
      </Badge>
    );
  }
  // The check could not finish, or a long file's check still goes on: checked again by itself —
  // not an error. No note on the badge: the reason shows once, as text, below it (read in order
  // by everyone; a note would repeat it as a tooltip and as screen-reader text).
  if (doc.status === 'failed' && doc.personalDataUnchecked) {
    return (
      <Badge as="span" variant="secondary" size="sm">
        {doc.personalDataCheckContinues === true ? 'Being checked' : 'Could not be checked yet'}
      </Badge>
    );
  }
  switch (doc.status) {
    case 'ready':
      return (
        <>
          <span className="inline-flex gap-1 items-center px-2 py-1 text-xs font-medium text-success bg-success-muted rounded-full">
            <CheckCircle className="w-3 h-3" />
            Ready
          </span>
          {doc.personalDataWaiting === true && (
            <ExplainedBadge variant="secondary" size="sm" focusable note={NOT_YET_CHECKED_DOC_NOTE}>
              Not yet checked
            </ExplainedBadge>
          )}
        </>
      );
    case 'processing':
      return (
        <span className="inline-flex gap-1 items-center px-2 py-1 text-xs font-medium text-foreground bg-muted rounded-full">
          <Clock className="w-3 h-3 animate-spin" />
          Processing
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex gap-1 items-center px-2 py-1 text-xs font-medium text-destructive bg-destructive-muted rounded-full">
          <AlertCircle className="w-3 h-3" />
          Failed
        </span>
      );
    default:
      return null;
  }
};

export const DocumentationList = ({
  docs,
  selectedDocs,
  docProgress,
  highlightDocId,
  onToggleDoc,
  onToggleAll,
  onBulkDelete,
  onViewContent,
  onToggleEnabled,
  onDeleteClick,
  canOpenHeldDocuments = false,
}: DocumentationListProps) => {
  /**
   * A file to download: not a synced page; one that is not ready (held, failed, still processing)
   * only for whoever may open held documents — the backend serves no other user a document's file
   * unless it is ready (404).
   */
  const mayOpen = (doc: Documentation): boolean => doc.status === 'ready' || canOpenHeldDocuments;
  const mayDownload = (doc: Documentation): boolean =>
    doc.externalSource?.split(':')[0] !== 'confluence' && mayOpen(doc);
  // Source facet (All / Uploaded / Confluence) + free-text search. Together they define the
  // "visible" docs, which drive both the list and the bulk Select-All (so bulk works on any
  // facet, not just All).
  const [sourceFilter, setSourceFilter] = useState<'all' | 'uploaded' | 'confluence'>('all');
  // Serving facet. A disabled doc is excluded from AI answers but otherwise looks identical
  // in this list, which is how four stale documents kept serving a customer-facing KB
  // unnoticed. Being able to ask "what is actually serving?" is the point.
  const [servingFilter, setServingFilter] = useState<'all' | 'serving' | 'disabled'>('all');
  const [search, setSearch] = useState('');
  // Teams off: no team label next to the (hidden) team badge.
  const teamsEnabled = useTeamsEnabled();
  const isConfluenceDoc = (doc: Documentation) =>
    doc.externalSource?.split(':')[0] === 'confluence';
  const hasConfluence = docs.some(isConfluenceDoc);
  const confluenceCount = docs.filter(isConfluenceDoc).length;
  const needle = search.trim().toLowerCase();
  const filteredDocs = docs.filter((doc) => {
    if (sourceFilter === 'confluence' && !isConfluenceDoc(doc)) return false;
    if (sourceFilter === 'uploaded' && isConfluenceDoc(doc)) return false;
    if (servingFilter === 'serving' && !doc.enabled) return false;
    if (servingFilter === 'disabled' && doc.enabled) return false;
    if (needle && !doc.title.toLowerCase().includes(needle)) return false;
    return true;
  });
  const disabledCount = docs.filter((doc) => !doc.enabled).length;
  const visibleIds = filteredDocs.map((doc) => doc.id);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedDocs.has(id));

  return (
    <Card className="p-6">
      <div className="flex justify-between items-center mb-4">
        <h3 className="font-display text-lg font-semibold">
          {sourceFilter === 'confluence' ? 'Confluence Pages' : 'Documentation'}
        </h3>
        {filteredDocs.length > 0 && (
          <div className="flex gap-2 items-center">
            {selectedDocs.size > 0 && (
              <>
                <span className="text-sm text-muted-foreground">{selectedDocs.size} selected</span>
                <Button variant="destructive" size="sm" onClick={() => onBulkDelete(visibleIds)}>
                  <Trash2 className="mr-2 w-4 h-4" />
                  Delete Selected
                </Button>
              </>
            )}
            <Button variant="outline" size="sm" onClick={() => onToggleAll(visibleIds)}>
              {allVisibleSelected ? (
                <>
                  <CheckSquare className="mr-2 w-4 h-4" />
                  Deselect All
                </>
              ) : (
                <>
                  <Square className="mr-2 w-4 h-4" />
                  Select All
                </>
              )}
            </Button>
          </div>
        )}
      </div>

      {docs.length > 0 && (
        <div className="mb-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search documents…" />
        </div>
      )}

      {hasConfluence && (
        <div className="flex flex-wrap gap-1 mb-4">
          {(['all', 'uploaded', 'confluence'] as const).map((src) => {
            const count =
              src === 'all'
                ? docs.length
                : src === 'confluence'
                  ? confluenceCount
                  : docs.length - confluenceCount;
            const label = src === 'all' ? 'All' : src === 'uploaded' ? 'Uploaded' : 'Confluence';
            return (
              <Button
                key={src}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSourceFilter(src)}
                className={`px-3 py-1 h-auto text-xs font-medium rounded-full ${
                  sourceFilter === src
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'text-muted-foreground border-border hover:bg-muted'
                }`}
              >
                {label} ({count})
              </Button>
            );
          })}
        </div>
      )}

      {disabledCount > 0 && (
        <div className="flex flex-wrap gap-1 mb-4">
          {(['all', 'serving', 'disabled'] as const).map((mode) => {
            const count =
              mode === 'all'
                ? docs.length
                : mode === 'disabled'
                  ? disabledCount
                  : docs.length - disabledCount;
            const label =
              mode === 'all' ? 'Any state' : mode === 'serving' ? 'Serving' : 'Disabled';
            return (
              <Button
                key={mode}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setServingFilter(mode)}
                className={`px-3 py-1 h-auto text-xs font-medium rounded-full ${
                  servingFilter === mode
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'text-muted-foreground border-border hover:bg-muted'
                }`}
              >
                {label} ({count})
              </Button>
            );
          })}
        </div>
      )}

      {filteredDocs.length === 0 ? (
        <div className="py-12 text-center text-muted-foreground">
          <BookOpen className="mx-auto mb-4 w-12 h-12 opacity-50" />
          {sourceFilter === 'confluence' ? (
            <>
              <p>No Confluence pages synced yet.</p>
              <p className="text-sm">
                Connect a Confluence space in {settingsPathText('integrations', 'message-sources')},
                then Sync.
              </p>
            </>
          ) : (
            <>
              <p>No documentation uploaded yet.</p>
              <p className="text-sm">Upload your first document to get started.</p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredDocs.map((doc) => (
            <div
              key={doc.id}
              id={`doc-${doc.id}`}
              className={`flex justify-between items-start p-4 rounded-lg border transition-colors hover:bg-accent ${
                doc.enabled ? '' : 'opacity-60 '
              }${
                highlightDocId === doc.id
                  ? 'ring-2 ring-primary bg-primary/5 border-primary/40'
                  : selectedDocs.has(doc.id)
                    ? 'bg-primary-muted border-primary-line'
                    : ''
              }`}
            >
              <div className="flex gap-3 items-start flex-1 min-w-0">
                {/* Bulk-select checkbox — available on every facet (All / Uploaded / Confluence). */}
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onToggleDoc(doc.id)}
                  className="flex-shrink-0 p-0 w-auto h-auto mt-1 text-faint-foreground transition-colors hover:text-primary hover:bg-transparent focus:outline-none"
                  aria-label={selectedDocs.has(doc.id) ? 'Deselect document' : 'Select document'}
                >
                  {selectedDocs.has(doc.id) ? (
                    <CheckSquare className="w-5 h-5 text-primary" />
                  ) : (
                    <Square className="w-5 h-5" />
                  )}
                </Button>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap gap-2 items-center mb-1">
                    <FileText className="flex-shrink-0 w-5 h-5 text-muted-foreground" />
                    <h4 className="font-display font-semibold truncate">{doc.title}</h4>
                    {getDocumentTypeBadge(doc.documentType)}
                    {doc.externalSource?.split(':')[0] === 'confluence' && (
                      <span className="inline-flex gap-1 items-center px-2 py-1 text-xs font-medium text-foreground bg-muted rounded-full">
                        <BookOpen className="w-3 h-3" />
                        Confluence
                      </span>
                    )}
                    {!teamsEnabled ? null : (doc.departmentIds ?? []).length === 0 ? (
                      <span className="inline-flex gap-1 items-center px-2 py-1 text-xs font-medium text-foreground bg-muted rounded-full">
                        <Globe className="w-3 h-3" />
                        All teams
                      </span>
                    ) : (
                      (doc.departmentIds ?? []).map((deptId) => (
                        <DepartmentBadge key={deptId} departmentId={deptId} size="sm" />
                      ))
                    )}
                    {getStatusBadge(doc)}
                    {!doc.enabled && (
                      <span className="inline-flex gap-1 items-center px-2 py-1 text-xs font-medium text-warning bg-warning-muted rounded-full">
                        <PowerOff className="w-3 h-3" />
                        Disabled
                      </span>
                    )}
                  </div>

                  {doc.description && (
                    <p className="mb-2 text-sm text-muted-foreground">{doc.description}</p>
                  )}

                  <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                    <span>{doc.originalFilename}</span>
                    <span className="font-mono">{formatFileSize(doc.size)}</span>
                    {doc.chunkCount > 0 && <span>{doc.chunkCount} chunks</span>}
                    {doc.timesReferenced > 0 && (
                      <span className="inline-flex gap-1 items-center font-medium text-muted-foreground">
                        <BarChart3 className="w-3 h-3" />
                        Used {doc.timesReferenced} {doc.timesReferenced === 1 ? 'time' : 'times'}
                      </span>
                    )}
                    <span>
                      Uploaded <span className="font-mono">{formatDate(doc.createdAt)}</span>
                    </span>
                    {doc.lastReferencedAt && (
                      <span>
                        Last used{' '}
                        <span className="font-mono">{formatDate(doc.lastReferencedAt)}</span>
                      </span>
                    )}
                    {/*
                      The same fact the notification carries, said where the document lives.
                      A notification can be dismissed, arrive while nobody is looking, or
                      never be seen by the person who later opens this list — and then
                      nothing on screen distinguishes a document maintained last week from
                      one abandoned two years ago. `updatedAt` is the CONTENT clock (an
                      unchanged Confluence page is skipped before any write), so this does
                      not light up merely because a sync ran.

                      ⛔ Informational only. Nothing here disables or hides the document;
                      an unchanged document may be perfectly correct and only a person can
                      tell.
                    */}
                    {isStale(doc.updatedAt) && (
                      <span
                        className="inline-flex gap-1 items-center font-medium text-warning"
                        title={`Last changed ${formatDate(doc.updatedAt)}. Documents unchanged for ${KB_STALE_AFTER_DAYS} days are flagged for review — nothing is disabled.`}
                      >
                        <FileClock className="w-3 h-3" />
                        Not updated in {formatStaleAge(daysSince(doc.updatedAt) ?? 0)}
                      </span>
                    )}
                  </div>

                  {doc.status === 'processing' && docProgress[doc.id] && (
                    <div className="mt-3 space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">
                          {docProgress[doc.id].message ?? 'Processing...'}
                        </span>
                        <span className="font-medium text-foreground">
                          {docProgress[doc.id].percentage}%
                        </span>
                      </div>
                      <div className="overflow-hidden h-2 rounded-full bg-muted">
                        <div
                          className="h-full rounded-full transition-all duration-300 bg-primary"
                          style={{ width: `${docProgress[doc.id].percentage}%` }}
                        />
                      </div>
                      {docProgress[doc.id].current !== undefined && docProgress[doc.id].total && (
                        <p className="text-xs text-muted-foreground">
                          {docProgress[doc.id].current} / {docProgress[doc.id].total} chunks
                        </p>
                      )}
                    </div>
                  )}

                  {doc.personalData ? (
                    <div className="p-2 mt-2 text-sm text-warning bg-warning-muted rounded">
                      Not used in answers: {personalDataReasonText(doc.personalData.kinds)} (checked
                      on <span className="font-mono">{formatDate(doc.personalData.checkedAt)}</span>
                      ).{' '}
                      {/* What to do: for whoever may open it and fix it; others are told who can. */}
                      {canOpenHeldDocuments
                        ? heldDocumentAdvice(doc.personalData.kinds, isConfluenceDoc(doc))
                        : 'An admin who manages AI settings can open it and fix it.'}
                    </div>
                  ) : (
                    doc.processingError &&
                    (doc.personalDataUnchecked ? (
                      <div className="p-2 mt-2 text-sm text-muted-foreground bg-muted rounded">
                        {doc.personalDataCheckContinues === true
                          ? CHECK_CONTINUES_DOC_NOTE
                          : doc.processingError}
                      </div>
                    ) : (
                      <div className="p-2 mt-2 text-sm text-destructive bg-destructive-muted rounded border border-destructive-line">
                        Error: {doc.processingError}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="flex gap-2 flex-shrink-0 ml-4">
                {/* Managers (`manage_ai_prompts`) may open any not-ready document (backend documentReaderGate). */}
                {mayOpen(doc) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onViewContent(doc)}
                    title="View content"
                    aria-label="View content"
                  >
                    <Eye className="w-4 h-4" />
                  </Button>
                )}
                <Button
                  aria-label="Enable or pause this source"
                  variant="ghost"
                  size="sm"
                  onClick={() => onToggleEnabled(doc)}
                  title={
                    doc.enabled ? 'Disable in suggested answers' : 'Enable in suggested answers'
                  }
                  className={doc.enabled ? 'text-success' : 'text-faint-foreground'}
                >
                  <Power className="w-4 h-4" />
                </Button>
                {/* A held file is served only to whoever may open it (same rule as View content). */}
                {mayDownload(doc) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      const filename = encodeURIComponent(doc.url.split('/').pop() ?? '');
                      // Absolute API origin: a relative /api/... resolves against the FE host,
                      // and on deployments where the console and the API live on different
                      // subdomains that returns the SPA's index.html, not the file.
                      window.open(
                        `${API_BASE_URL}/api/documentation/download/${filename}`,
                        '_blank',
                        'noopener,noreferrer'
                      );
                    }}
                    title="Download file"
                    aria-label="Download file"
                  >
                    <Download className="w-4 h-4" />
                  </Button>
                )}
                <Button
                  aria-label="Delete document"
                  variant="ghost"
                  size="sm"
                  onClick={() => onDeleteClick(doc.id)}
                  title={
                    doc.externalSource?.split(':')[0] === 'confluence'
                      ? 'Synced from Confluence — it reappears on the next sync unless you remove its space from the Confluence source. Use the Power toggle to exclude it from AI answers.'
                      : 'Delete documentation'
                  }
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};
