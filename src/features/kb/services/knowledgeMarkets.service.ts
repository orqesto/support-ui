import { apiClient } from '@/lib/api-client';

/** A Confluence folder added to the knowledge base, by its stable id. */
export type MarketFolderRef = { integrationId: number; folderId: string };
export type MarketFolderOption = MarketFolderRef & { title: string | null; pages: number };
export type KnowledgeMarkets = {
  links: Record<string, MarketFolderRef>;
  defaultFolder: MarketFolderRef | null;
  folders: MarketFolderOption[];
  brokenLinks: string[];
  unstampedPages: number;
  /** Pages the last sync could not place in a folder: every address's drafts can use them. */
  unplacedPages: number;
};

const normalise = (raw: Partial<KnowledgeMarkets> | undefined): KnowledgeMarkets => ({
  links: raw?.links ?? {},
  defaultFolder: raw?.defaultFolder ?? null,
  folders: Array.isArray(raw?.folders) ? raw.folders : [],
  brokenLinks: Array.isArray(raw?.brokenLinks) ? raw.brokenLinks : [],
  unstampedPages: Number(raw?.unstampedPages ?? 0),
  unplacedPages: Number(raw?.unplacedPages ?? 0),
});

/** Help pages per receiving address (GET/PUT /api/knowledge-base/markets). */
export const knowledgeMarketsService = {
  get: async (): Promise<KnowledgeMarkets> => {
    const response = await apiClient.get<{ data?: Partial<KnowledgeMarkets> }>(
      '/api/knowledge-base/markets'
    );
    return normalise(response.data.data);
  },
  save: async (body: {
    links: Record<string, MarketFolderRef>;
    defaultFolder: MarketFolderRef | null;
  }): Promise<KnowledgeMarkets> => {
    const response = await apiClient.put<{ data?: Partial<KnowledgeMarkets> }>(
      '/api/knowledge-base/markets',
      body
    );
    return normalise(response.data.data);
  },
};
