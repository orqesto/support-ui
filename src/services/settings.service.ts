import type { AxiosResponse } from 'axios';
import { apiClient } from '@/lib/api-client';
import { scopedLookup } from '@/lib/scopedLookup';
import { requireSavedRow } from '@/lib/errorMessages';
import type { ApiResponse } from '@/types';

// Types
export type Category = {
  id: number;
  name: string;
  description: string | null;
  keywords: string | null;
  departmentId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type PromptTemplate = {
  id: number;
  type: 'system' | 'custom';
  name: string;
  description: string | null;
  prompt: string;
  active: boolean;
  departmentId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type SpamRule = {
  id: number;
  organizationId: number;
  name: string;
  description: string;
  pattern: string | null;
  exampleText: string | null;
  category: string;
  /** Which text the pattern is tested against. Absent from a backend older than the field. */
  matchField?: string | null;
  /** Who made the rule ('seed', 'admin_added', 'promoted', …). Absent from an older backend. */
  provenance?: string | null;
  severity: number;
  active: boolean;
  departmentId: number | null;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgeDetectionRule = {
  id: number;
  organizationId: number;
  name: string;
  description: string;
  category: string;
  pattern: string | null;
  exampleText: string;
  confidence: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

// ==================== Categories ====================

const getCategories = async (): Promise<Category[]> => {
  const response: AxiosResponse<ApiResponse<Category[]>> = await apiClient.get(
    '/api/settings/categories'
  );
  return response.data.data as Category[];
};

const getCategoryById = async (id: number): Promise<Category> => {
  const response: AxiosResponse<ApiResponse<Category>> = await apiClient.get(
    `/api/settings/categories/${id}`
  );
  return response.data.data as Category;
};

const createCategory = async (data: {
  name: string;
  description?: string;
  keywords?: string;
  /**
   * Which department the category belongs to; `null` is baseline — it applies everywhere.
   *
   * Declared because omitting it is not neutral: the API falls back to
   * `bodyDeptId ?? firstDept ?? null`, so leaving it off silently stamps the category with
   * whichever department the caller happens to be scoped to.
   */
  departmentId?: number | null;
}): Promise<Category> => {
  const response: AxiosResponse<ApiResponse<Category>> = await apiClient.post(
    '/api/settings/categories',
    data
  );
  // A 2xx without the row (null/empty body, `{}`) is a failed save, not a silent success.
  return requireSavedRow(response.data?.data);
};

const updateCategory = async (
  id: number,
  data: {
    name?: string;
    description?: string;
    keywords?: string;
    /** `null` is baseline — applies in every department. */
    departmentId?: number | null;
  }
): Promise<Category> => {
  const response: AxiosResponse<ApiResponse<Category>> = await apiClient.put(
    `/api/settings/categories/${id}`,
    data
  );
  // A 2xx without the row (null/empty body, `{}`) is a failed save, not a silent success.
  return requireSavedRow(response.data?.data);
};

const deleteCategory = async (id: number): Promise<void> => {
  await apiClient.delete(`/api/settings/categories/${id}`);
};

// ==================== Prompt Templates ====================

const getPromptTemplates = async (): Promise<PromptTemplate[]> => {
  const response: AxiosResponse<ApiResponse<PromptTemplate[]>> =
    await apiClient.get('/api/settings/prompts');
  return response.data.data as PromptTemplate[];
};

const getPromptTemplateById = async (id: number): Promise<PromptTemplate> => {
  const response: AxiosResponse<ApiResponse<PromptTemplate>> = await apiClient.get(
    `/api/settings/prompts/${id}`
  );
  return response.data.data as PromptTemplate;
};

const getPromptTemplateByName = async (name: string): Promise<PromptTemplate> => {
  const response: AxiosResponse<ApiResponse<PromptTemplate>> = await apiClient.get(
    `/api/settings/prompts/name/${name}`
  );
  return response.data.data as PromptTemplate;
};

const createPromptTemplate = async (data: {
  name: string;
  description?: string;
  prompt: string;
  active?: boolean;
}): Promise<PromptTemplate> => {
  const response: AxiosResponse<ApiResponse<PromptTemplate>> = await apiClient.post(
    '/api/settings/prompts',
    data
  );
  return response.data.data as PromptTemplate;
};

const updatePromptTemplate = async (
  id: number,
  data: {
    name?: string;
    description?: string;
    prompt?: string;
    active?: boolean;
  }
): Promise<PromptTemplate> => {
  const response: AxiosResponse<ApiResponse<PromptTemplate>> = await apiClient.put(
    `/api/settings/prompts/${id}`,
    data
  );
  return response.data.data as PromptTemplate;
};

const deletePromptTemplate = async (id: number): Promise<void> => {
  await apiClient.delete(`/api/settings/prompts/${id}`);
};

// ==================== Spam Rules ====================

const getSpamRules = async (): Promise<SpamRule[]> => {
  const response: AxiosResponse<ApiResponse<SpamRule[]>> = await apiClient.get(
    '/api/settings/spam-rules'
  );
  return response.data.data as SpamRule[];
};

const getSpamRuleById = async (id: number): Promise<SpamRule> => {
  const response: AxiosResponse<ApiResponse<SpamRule>> = await apiClient.get(
    `/api/settings/spam-rules/${id}`
  );
  return response.data.data as SpamRule;
};

const createSpamRule = async (data: {
  name: string;
  description: string;
  pattern?: string;
  exampleText?: string;
  category: string;
  matchField?: 'sender' | 'subject' | 'content';
  severity?: number;
  active?: boolean;
}): Promise<SpamRule> => {
  const response: AxiosResponse<ApiResponse<SpamRule>> = await apiClient.post(
    '/api/settings/spam-rules',
    data
  );
  // A 2xx without the row (null/empty body, `{}`) is a failed save, not a silent success.
  return requireSavedRow(response.data?.data);
};

const updateSpamRule = async (
  id: number,
  data: {
    name?: string;
    description?: string;
    pattern?: string;
    exampleText?: string;
    category?: string;
    matchField?: 'sender' | 'subject' | 'content';
    severity?: number;
    active?: boolean;
  }
): Promise<SpamRule> => {
  const response: AxiosResponse<ApiResponse<SpamRule>> = await apiClient.put(
    `/api/settings/spam-rules/${id}`,
    data
  );
  // A 2xx without the row (null/empty body, `{}`) is a failed save, not a silent success.
  return requireSavedRow(response.data?.data);
};

const deleteSpamRule = async (id: number): Promise<void> => {
  await apiClient.delete(`/api/settings/spam-rules/${id}`);
};

// ==================== Knowledge Detection Rules ====================

const getKnowledgeDetectionRules = async (): Promise<KnowledgeDetectionRule[]> => {
  const response: AxiosResponse<ApiResponse<KnowledgeDetectionRule[]>> = await apiClient.get(
    '/api/settings/knowledge-detection-rules'
  );
  return response.data.data as KnowledgeDetectionRule[];
};

const getKnowledgeDetectionRuleById = async (id: number): Promise<KnowledgeDetectionRule> => {
  const response: AxiosResponse<ApiResponse<KnowledgeDetectionRule>> = await apiClient.get(
    `/api/settings/knowledge-detection-rules/${id}`
  );
  return response.data.data as KnowledgeDetectionRule;
};

const createKnowledgeDetectionRule = async (data: {
  name: string;
  description: string;
  category: string;
  pattern?: string;
  exampleText: string;
  confidence?: number;
  active?: boolean;
}): Promise<KnowledgeDetectionRule> => {
  const response: AxiosResponse<ApiResponse<KnowledgeDetectionRule>> = await apiClient.post(
    '/api/settings/knowledge-detection-rules',
    data
  );
  // A 2xx without the row (null/empty body, `{}`) is a failed save, not a silent success.
  return requireSavedRow(response.data?.data);
};

const updateKnowledgeDetectionRule = async (
  id: number,
  data: {
    name?: string;
    description?: string;
    category?: string;
    pattern?: string;
    exampleText?: string;
    confidence?: number;
    active?: boolean;
  }
): Promise<KnowledgeDetectionRule> => {
  const response: AxiosResponse<ApiResponse<KnowledgeDetectionRule>> = await apiClient.put(
    `/api/settings/knowledge-detection-rules/${id}`,
    data
  );
  // A 2xx without the row (null/empty body, `{}`) is a failed save, not a silent success.
  return requireSavedRow(response.data?.data);
};

const deleteKnowledgeDetectionRule = async (id: number): Promise<void> => {
  await apiClient.delete(`/api/settings/knowledge-detection-rules/${id}`);
};

// Export all services
export const settingsService = {
  // Categories
  getCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
  // Prompt Templates
  getPromptTemplates,
  getPromptTemplateById,
  getPromptTemplateByName,
  createPromptTemplate,
  updatePromptTemplate,
  deletePromptTemplate,
  // Spam Rules
  getSpamRules,
  getSpamRuleById,
  createSpamRule,
  updateSpamRule,
  deleteSpamRule,
  // Knowledge Detection Rules
  getKnowledgeDetectionRules,
  getKnowledgeDetectionRuleById,
  createKnowledgeDetectionRule,
  updateKnowledgeDetectionRule,
  deleteKnowledgeDetectionRule,
};

// ==================== Labels ====================

export type Label = {
  id: number;
  name: string;
  color: string;
  // Departments this label applies to. Empty array = org-wide (every department).
  // Present on list/create/update responses; the applied-label reads (ticket/message)
  // may omit it, so treat as optional at the consumer.
  departmentIds?: number[];
  /**
   * A thread's labels only (`getMessageLabels`): its own ('conversation'), or shown through its
   * linked ticket ('ticket') or its contact ('contact') — those are changed there, not here.
   */
  source?: 'conversation' | 'ticket' | 'contact';
  createdAt: string;
  updatedAt: string;
};

// Payload for create/update. `departmentIds`: a set of departments (empty array =
// org-wide, admin-only). Omit on update to leave the current departments unchanged.
type LabelWritePayload = { name?: string; color?: string; departmentIds?: number[] };

// Shared for a minute per scope; a write under /api/labels clears it (see scopedLookup).
const getLabels = async (): Promise<Label[]> =>
  scopedLookup('labels', async () => {
    const response: AxiosResponse<ApiResponse<Label[]>> = await apiClient.get('/api/labels');
    return response.data.data as Label[];
  });

const createLabel = async (
  data: { name: string; color: string; departmentIds?: number[] }
): Promise<Label> => {
  const response: AxiosResponse<ApiResponse<Label>> = await apiClient.post('/api/labels', data);
  return response.data.data as Label;
};

const updateLabel = async (id: number, data: LabelWritePayload): Promise<Label> => {
  const response: AxiosResponse<ApiResponse<Label>> = await apiClient.put(`/api/labels/${id}`, data);
  return response.data.data as Label;
};

const deleteLabel = async (id: number): Promise<void> => {
  await apiClient.delete(`/api/labels/${id}`);
};

const getTicketLabels = async (ticketId: number): Promise<Label[]> => {
  const response: AxiosResponse<ApiResponse<Label[]>> = await apiClient.get(
    `/api/labels/tickets/${ticketId}`
  );
  return response.data.data as Label[];
};

const assignLabelToTicket = async (ticketId: number, labelId: number): Promise<void> => {
  await apiClient.post(`/api/labels/tickets/${ticketId}/${labelId}`);
};

const removeLabelFromTicket = async (ticketId: number, labelId: number): Promise<void> => {
  await apiClient.delete(`/api/labels/tickets/${ticketId}/${labelId}`);
};

const getMessageLabels = async (messageId: number): Promise<Label[]> => {
  const response: AxiosResponse<ApiResponse<Label[]>> = await apiClient.get(
    `/api/labels/messages/${messageId}`
  );
  return response.data.data as Label[];
};

// Direct conversation labels (#16 — gap audit 2026-06-09). The legacy
// /api/labels/messages/* path threads through the linked ticket and 404s
// if no ticket exists, leaving agents unable to label conversations that
// don't have an associated ticket. The new /api/labels/conversations/*
// endpoints write directly to conversation_labels — works regardless of
// ticket presence. Reads (getMessageLabels above) still UNION ticket +
// direct + inherited so the displayed label list stays consistent.
const assignLabelToMessage = async (messageId: number, labelId: number): Promise<void> => {
  await apiClient.post(`/api/labels/conversations/${messageId}/${labelId}`);
};

const removeLabelFromMessage = async (messageId: number, labelId: number): Promise<void> => {
  await apiClient.delete(`/api/labels/conversations/${messageId}/${labelId}`);
};

export const labelService = {
  getLabels,
  createLabel,
  updateLabel,
  deleteLabel,
  getTicketLabels,
  assignLabelToTicket,
  removeLabelFromTicket,
  getMessageLabels,
  assignLabelToMessage,
  removeLabelFromMessage,
};
