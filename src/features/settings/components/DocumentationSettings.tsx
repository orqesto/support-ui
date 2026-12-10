import { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookOpen, FileText, CheckCircle } from 'lucide-react';
import { DocumentationUploadForm } from '@/features/settings/components/DocumentationUploadForm';
import { DocumentationList } from '@/features/settings/components/DocumentationList';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { bulkDeleteSummary } from '@/features/settings/components/bulkDeleteSummary';
import { usePermissions } from '@/hooks/usePermissions';
import { useVisiblePolling } from '@/hooks/useVisiblePolling';
import {
  documentationService,
  type Documentation,
  type DocumentationProgress,
  type DocumentType,
  type FollowOptions,
} from '@/features/kb/shell';
import { logger } from '@/lib/logger';
import { Permission } from '@/types/roles';
import { readDocumentationLink } from '@/lib/documentationLink';

// The previews load only when a document is opened: the shared file viewer for an uploaded
// file, the text preview (#1022) for a Confluence page and as the viewer's text fallback.
const DocumentPreviewDialog = lazy(
  () => import('@/features/settings/components/docPreview/DocumentPreviewDialog')
);
const DocumentFileViewer = lazy(
  () => import('@/features/settings/components/docPreview/DocumentFileViewer')
);

/** Reads that follow an upload being processed. */
const FOLLOW: FollowOptions = { duringIdle: true };
/** How often an upload being processed is followed. */
const PROCESSING_POLL_MS = 3000;
/** How often a document whose personal-data check goes on by itself is followed. */
const CHECK_CONTINUES_POLL_MS = 15000;

const isConfluenceDoc = (doc: Documentation): boolean =>
  doc.externalSource?.split(':')[0] === 'confluence';

type DocumentationSettingsProps = {
  // Shared KB revision (from the KB page). Bumped whenever a sibling surface (the Confluence
  // catalog) changes the doc set, so this list re-fetches instead of showing stale rows.
  refreshSignal?: number;
  // Call after this component mutates docs (delete / bulk-delete / upload) so sibling
  // surfaces (the catalog's processed counts) refresh too.
  onKbChange?: () => void;
  // Report the current document count to a host (e.g. the onboarding KB step) so it
  // can reflect whether the KB has any content yet. Fires on load and after any change.
  onDocsCountChange?: (count: number) => void;
  // Compact mode (onboarding KB step): render only the uploader — hide the header,
  // the stats cards, and the full document manager list/dialogs. Doc-count reporting
  // still fires, so the wizard's Skip/Next footer keeps working. Full management
  // stays available later in Settings → Knowledge base.
  compact?: boolean;
};

export const DocumentationSettings = ({
  refreshSignal = 0,
  onKbChange,
  onDocsCountChange,
  compact = false,
}: DocumentationSettingsProps = {}) => {
  // A document held back for personal data: the backend serves its content to managers only.
  const canOpenHeldDocuments = usePermissions().hasPermission(Permission.MANAGE_AI_PROMPTS);
  const [docs, setDocs] = useState<Documentation[]>([]);
  const [stats, setStats] = useState<{
    totalDocs: number;
    totalChunks: number;
    totalReferences: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  // Empty = org-wide (visible to every dept). Non-empty = scoped to those depts.
  const [selectedDeptIds, setSelectedDeptIds] = useState<number[]>([]);
  const [documentType, setDocumentType] = useState<DocumentType>('general');
  const [isDragging, setIsDragging] = useState(false);
  // What the last upload or drop could not take, in words. The per-file reasons sit under
  // each file; this line says that something failed at all, and that the files are still here.
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<
    Record<
      string,
      { status: 'pending' | 'uploading' | 'success' | 'error'; progress: number; error?: string }
    >
  >({});
  const [deleteDialog, setDeleteDialog] = useState<{ open: boolean; docId: number | null }>({
    open: false,
    docId: null,
  });
  const [selectedDocs, setSelectedDocs] = useState<Set<number>>(new Set());
  const [viewerDoc, setViewerDoc] = useState<Documentation | null>(null);
  // How the opened document is shown: its file in the shared viewer, or the text read from it.
  const [viewerMode, setViewerMode] = useState<'file' | 'text'>('file');
  // The chunk a source link cites (`&chunk=`): the text preview opens at it.
  const [viewerChunk, setViewerChunk] = useState<{ index?: number; id?: number }>({});
  // The linked document is opened once: closing its preview must not open it again.
  const openedLinkRef = useRef<number | null>(null);
  const [docProgress, setDocProgress] = useState<Record<number, DocumentationProgress>>({});
  const docsRef = useRef<Documentation[]>([]);
  docsRef.current = docs;
  const fetchingProgressRef = useRef(false);
  const loadingRef = useRef(false);

  const [searchParams] = useSearchParams();
  // A source link: the document, and the cited chunk by index or (all some sources carry) by id.
  const {
    docId: highlightDocId,
    open: linkAsksToOpen,
    chunkIndex: linkedChunk,
    chunkId: linkedChunkId,
  } = readDocumentationLink(searchParams);

  const loadDocumentation = useCallback(async (isInitialLoad = false, options?: FollowOptions) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      if (isInitialLoad) setLoading(true);
      const [docsData, statsData] = await Promise.all([
        documentationService.listDocumentation(options),
        documentationService.getStats(options),
      ]);
      setDocs(docsData);
      setStats(statsData);
    } catch (error) {
      logger.error('Failed to load documentation:', error);
    } finally {
      loadingRef.current = false;
      if (isInitialLoad) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocumentation(true);
  }, [loadDocumentation]);

  // Re-fetch when a sibling surface (the Confluence catalog) changes the doc set. Skip the
  // initial 0 so this doesn't double-fetch on mount.
  useEffect(() => {
    if (refreshSignal > 0) void loadDocumentation(false);
  }, [refreshSignal, loadDocumentation]);

  useEffect(() => {
    if (highlightDocId && !loading && docs.length > 0) {
      const el = document.getElementById(`doc-${highlightDocId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightDocId, loading, docs.length]);

  // A source link (`?docId=`, from a thread's AI sources) opens the document itself, not only
  // the list around it. With a cited chunk it opens as text: the original file has no chunks.
  const linkedDoc = highlightDocId ? docs.find((doc) => doc.id === highlightDocId) : undefined;
  useEffect(() => {
    // Only a link that asks for it (a notification names the row), and only a document that has
    // text to show: the eye icon is offered for a ready document alone.
    if (compact || loading || !linkAsksToOpen || linkedDoc?.status !== 'ready') return;
    if (openedLinkRef.current === linkedDoc.id) return;
    openedLinkRef.current = linkedDoc.id;
    const cited = linkedChunk !== undefined || linkedChunkId !== undefined;
    setViewerMode(cited || isConfluenceDoc(linkedDoc) ? 'text' : 'file');
    setViewerChunk({ index: linkedChunk, id: linkedChunkId });
    setViewerDoc(linkedDoc);
  }, [compact, loading, linkAsksToOpen, linkedDoc, linkedChunk, linkedChunkId]);

  const processingDocIds = docs
    .filter((doc) => doc.status === 'processing')
    .map((doc) => doc.id)
    .sort()
    .join(',');

  const fetchProgress = useCallback(async () => {
    if (fetchingProgressRef.current || processingDocIds === '') return;
    fetchingProgressRef.current = true;
    try {
      const results = await Promise.all(
        processingDocIds.split(',').map(async (text) => {
          const id = Number(text);
          try {
            return { id, progress: await documentationService.getProgress(id, FOLLOW) };
          } catch (error) {
            logger.error(`Failed to fetch progress for doc ${id}:`, error);
            return null;
          }
        })
      );
      const newProgress: Record<number, DocumentationProgress> = {};
      results.forEach((result) => {
        if (result) newProgress[result.id] = result.progress;
      });
      setDocProgress(newProgress);
    } finally {
      fetchingProgressRef.current = false;
    }
  }, [processingDocIds]);

  // A long file whose personal-data check goes on by itself is `failed` with
  // `personalDataCheckContinues` ("Being checked"): followed like one still processing, so it
  // turns Ready (or held) without a reload. Its progress is not asked: only processing has one.
  const checkContinues = docs.some(
    (doc) => doc.status === 'failed' && doc.personalDataCheckContinues === true
  );

  // An upload being processed is work: followed in a hidden or idle tab too (an hour at most).
  const followProcessing = useCallback(() => {
    void fetchProgress();
    void loadDocumentation(false, FOLLOW);
  }, [fetchProgress, loadDocumentation]);
  // 3 s while an upload is processing (its progress moves); a check that goes on by itself runs
  // for minutes, so a document only "Being checked" is asked every 15 s.
  useVisiblePolling(
    followProcessing,
    processingDocIds !== '' || checkContinues,
    processingDocIds !== '' ? PROCESSING_POLL_MS : CHECK_CONTINUES_POLL_MS,
    {
      immediate: false,
      whenHidden: true,
      work: true,
    }
  );
  useEffect(() => {
    void fetchProgress();
  }, [fetchProgress]);

  // Report the current doc count up to any host (e.g. the onboarding KB step)
  // whenever it changes — on initial load, after uploads, and after deletes.
  useEffect(() => {
    onDocsCountChange?.(docs.length);
  }, [docs.length, onDocsCountChange]);

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) {
      setSelectedFiles((prev) => [...prev, ...files]);
      setUploadNotice(null);
      event.target.value = '';
    }
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);

    const files = Array.from(event.dataTransfer.files || []);
    const validTypes = ['.pdf', '.txt', '.md', '.docx', '.doc', '.xlsx', '.xls', '.csv'];
    const validFiles = files.filter((file) => {
      const fileExt = '.' + file.name.split('.').pop()?.toLowerCase();
      return validTypes.includes(fileExt);
    });

    if (validFiles.length > 0) {
      setSelectedFiles((prev) => [...prev, ...validFiles]);
    }
    // A dropped file of another type used to vanish without a word.
    const skipped = files.filter((file) => !validFiles.includes(file)).map((file) => file.name);
    setUploadNotice(
      skipped.length > 0
        ? `Not added: ${skipped.join(', ')} — use PDF, DOCX, DOC, XLSX, XLS, CSV, TXT or Markdown (.md).`
        : null
    );
  };

  const handleRemoveFile = (index: number) => {
    const remaining = selectedFiles.filter((_, idx) => idx !== index);
    setSelectedFiles(remaining);
    // The notice describes the files in the list ("press Upload to try again"); with none left
    // there is nothing to retry and Upload is off, so it goes too.
    if (remaining.length === 0) setUploadNotice(null);
  };

  const handleUpload = async () => {
    if (selectedFiles.length === 0) return;

    try {
      setUploading(true);
      setUploadNotice(null);

      const progress: Record<
        string,
        { status: 'pending' | 'uploading' | 'success' | 'error'; progress: number; error?: string }
      > = {};
      selectedFiles.forEach((file) => {
        progress[file.name] = { status: 'pending', progress: 0 };
      });
      setUploadProgress(progress);

      const uploadPromises = selectedFiles.map(async (file) => {
        try {
          setUploadProgress((prev) => ({
            ...prev,
            [file.name]: { status: 'uploading', progress: 0 },
          }));

          const title = file.name.replace(/\.[^/.]+$/, '');

          await documentationService.uploadDocumentation(
            file,
            title,
            '',
            selectedDeptIds,
            documentType,
            (progressEvent) => {
              setUploadProgress((prev) => ({
                ...prev,
                [file.name]: { status: 'uploading', progress: progressEvent.progress ?? 0 },
              }));
            }
          );

          setUploadProgress((prev) => ({
            ...prev,
            [file.name]: { status: 'success', progress: 100 },
          }));
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Upload failed';
          const isOCRError =
            errorMessage.toLowerCase().includes('only images') ||
            errorMessage.toLowerCase().includes('scanned') ||
            errorMessage.toLowerCase().includes('no extractable text');

          const userFriendlyError = isOCRError
            ? '📄 Scanned PDF detected! Use Knowledge Base sources (they have OCR) or convert to text-searchable PDF first.'
            : errorMessage;

          setUploadProgress((prev) => ({
            ...prev,
            [file.name]: {
              status: 'error',
              progress: 0,
              error: userFriendlyError,
            },
          }));
          throw error;
        }
      });

      const results = await Promise.allSettled(uploadPromises);
      const failed = selectedFiles.filter((_, index) => results[index]?.status === 'rejected');

      if (failed.length === 0) {
        setTimeout(() => {
          setSelectedFiles([]);
          setUploadProgress({});
          setSelectedDeptIds([]);
          setDocumentType('general');
        }, 2000);
      } else {
        // A failed upload used to be cleared with the rest two seconds later, so a server
        // error looked like nothing had happened. Keep the files that failed — with their
        // reasons, team scope and type — so Upload retries exactly them.
        setSelectedFiles(failed);
        const failedNames = new Set(failed.map((file) => file.name));
        setUploadProgress((prev) =>
          Object.fromEntries(Object.entries(prev).filter(([name]) => failedNames.has(name)))
        );
        setUploadNotice(
          `${failed.length} of ${selectedFiles.length} ${selectedFiles.length === 1 ? 'file' : 'files'} did not upload. The reason is under each file; press Upload to try again.`
        );
      }

      await loadDocumentation();
      onKbChange?.();
    } catch (error) {
      logger.error('Failed to upload documentation:', error);
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteClick = (id: number) => {
    setDeleteDialog({ open: true, docId: id });
  };

  const handleToggleDoc = (id: number) => {
    setSelectedDocs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Filter-aware: toggles the CURRENTLY-VISIBLE docs (the list passes the ids it's showing
  // after its source-facet + search filter). Selecting-all on a filtered view selects only
  // that view; other selections are preserved.
  const handleToggleAll = (visibleIds: number[]) => {
    setSelectedDocs((prev) => {
      const allVisibleSelected =
        visibleIds.length > 0 && visibleIds.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of visibleIds) next.delete(id);
      } else {
        for (const id of visibleIds) next.add(id);
      }
      return next;
    });
  };

  // Delete Selected asks first (B-H2), naming what the current filter hides.
  const [bulkDelete, setBulkDelete] = useState<{ open: boolean; description: string }>({
    open: false,
    description: '',
  });
  const handleBulkDeleteRequest = (visibleIds: number[]) => {
    if (selectedDocs.size === 0) return;
    setBulkDelete({ open: true, description: bulkDeleteSummary(selectedDocs, visibleIds).description });
  };

  const handleBulkDelete = async () => {
    setBulkDelete({ open: false, description: '' });
    if (selectedDocs.size === 0) return;

    try {
      await Promise.all(
        Array.from(selectedDocs).map((id) => documentationService.deleteDocumentation(id))
      );
      setSelectedDocs(new Set());
      await loadDocumentation();
      onKbChange?.();
    } catch (error) {
      logger.error('Failed to delete documentation:', error);
      // Refresh state even on partial failure so UI stays consistent (P7-IN-06)
      setSelectedDocs(new Set());
      void loadDocumentation();
      onKbChange?.();
    }
  };

  const handleViewContent = (doc: Documentation) => {
    setViewerMode(isConfluenceDoc(doc) ? 'text' : 'file');
    setViewerChunk({});
    setViewerDoc(doc);
  };
  const closeViewer = useCallback(() => setViewerDoc(null), []);
  const showViewerText = useCallback(() => setViewerMode('text'), []);

  const handleDeleteConfirm = async () => {
    if (!deleteDialog.docId) return;

    try {
      await documentationService.deleteDocumentation(deleteDialog.docId);
      await loadDocumentation();
      onKbChange?.();
      setDeleteDialog({ open: false, docId: null });
    } catch (error) {
      logger.error('Failed to delete documentation:', error);
      // Close dialog even on error to prevent it from staying open (P7-IN-07)
      setDeleteDialog({ open: false, docId: null });
    }
  };

  const handleToggleEnabled = async (doc: Documentation) => {
    try {
      const updatedDoc = await documentationService.toggleEnabled(doc.id, !doc.enabled);
      // MERGE, don't replace. The toggle endpoint returns the raw documentation row,
      // which historically omitted `departmentIds` — that field is assembled from the
      // junction table by the list endpoint. Swapping a complete row for a partial one
      // dropped the dept scope and white-screened this page on every toggle.
      setDocs((prev: Documentation[]) =>
        prev.map((docItem: Documentation) =>
          docItem.id === doc.id
            ? { ...docItem, ...updatedDoc, departmentIds: updatedDoc.departmentIds ?? docItem.departmentIds }
            : docItem
        )
      );
    } catch (error) {
      logger.error('Failed to toggle documentation enabled status:', error);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center py-12">
        <div className="w-8 h-8 rounded-full border-b-2 animate-spin border-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header with Stats — hidden in compact (onboarding) mode */}
      {!compact && (
        <div>
          <h2 className="font-display mb-2 text-2xl font-bold">Knowledge Base Documentation</h2>
          <p className="mb-4 text-muted-foreground">
            Upload documentation that AI will use to answer customer questions automatically.
          </p>

          {stats && (
            <div className="grid grid-cols-3 gap-4">
              <Card className="p-4">
                <div className="flex flex-col gap-3 items-center text-center sm:items-center sm:flex-row sm:text-left">
                  <BookOpen className="hidden w-8 h-8 text-muted-foreground sm:block" />
                  <div>
                    <p className="text-2xl font-bold">{stats.totalDocs}</p>
                    <p className="text-sm text-muted-foreground">Documents</p>
                  </div>
                </div>
              </Card>
              <Card className="p-4">
                <div className="flex flex-col gap-3 text-center items-centersm:items-center sm:flex-row sm:text-left">
                  <FileText className="hidden w-8 h-8 text-success sm:block" />
                  <div>
                    <p className="text-2xl font-bold">{stats.totalChunks}</p>
                    <p className="text-sm text-muted-foreground">Chunks</p>
                  </div>
                </div>
              </Card>
              <Card className="p-4">
                <div className="flex flex-col gap-3 items-center text-center sm:items-center sm:flex-row sm:text-left">
                  <CheckCircle className="hidden w-8 h-8 text-muted-foreground sm:block" />
                  <div>
                    <p className="text-2xl font-bold">{stats.totalReferences}</p>
                    <p className="text-sm text-muted-foreground">Times Used</p>
                  </div>
                </div>
              </Card>
            </div>
          )}
        </div>
      )}

      <DocumentationUploadForm
        selectedFiles={selectedFiles}
        selectedDeptIds={selectedDeptIds}
        documentType={documentType}
        isDragging={isDragging}
        uploading={uploading}
        uploadProgress={uploadProgress}
        onFileSelect={handleFileSelect}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onRemoveFile={handleRemoveFile}
        onSelectedDeptIdsChange={setSelectedDeptIds}
        onDocumentTypeChange={setDocumentType}
        onUpload={handleUpload}
        notice={uploadNotice}
      />

      {/* Full document manager (list + delete/viewer dialogs) — hidden in compact
          (onboarding) mode; available later in Settings → Knowledge base. */}
      {!compact && (
        <>
          {highlightDocId !== undefined && !loading && !linkedDoc && (
            <Alert role="status">The linked document was not found in this list.</Alert>
          )}
          <DocumentationList
            docs={docs}
            selectedDocs={selectedDocs}
            docProgress={docProgress}
            highlightDocId={highlightDocId}
            onToggleDoc={handleToggleDoc}
            onToggleAll={handleToggleAll}
            onBulkDelete={handleBulkDeleteRequest}
            onViewContent={handleViewContent}
            canOpenHeldDocuments={canOpenHeldDocuments}
            onToggleEnabled={handleToggleEnabled}
            onDeleteClick={handleDeleteClick}
          />

          <ConfirmDialog
            open={bulkDelete.open}
            onOpenChange={(open) => setBulkDelete((prev) => ({ ...prev, open }))}
            onConfirm={() => void handleBulkDelete()}
            title="Delete selected documentation"
            description={bulkDelete.description}
            confirmText="Delete"
            cancelText="Cancel"
            variant="danger"
          />

          <ConfirmDialog
            open={deleteDialog.open}
            onOpenChange={(open) => setDeleteDialog({ ...deleteDialog, open })}
            onConfirm={handleDeleteConfirm}
            title="Delete Documentation"
            description="Are you sure you want to delete this documentation? This action cannot be undone and all associated chunks will be removed from the knowledge base."
            confirmText="Delete"
            cancelText="Cancel"
            variant="danger"
          />

          {viewerDoc && (
            <Suspense fallback={null}>
              {viewerMode === 'file' ? (
                <DocumentFileViewer doc={viewerDoc} onClose={closeViewer} onShowText={showViewerText} />
              ) : (
                <DocumentPreviewDialog
                  doc={viewerDoc}
                  loadChunks={documentationService.getDocumentationContent}
                  loadFormatted={documentationService.getDocumentationFormatted}
                  focusChunkIndex={viewerChunk.index}
                  focusChunkId={viewerChunk.id}
                  onClose={closeViewer}
                />
              )}
            </Suspense>
          )}
        </>
      )}
    </div>
  );
};
