import type { OrgLeadConfig } from '@/services/organization.service';

export const DEFAULT_LEAD_CONFIG: OrgLeadConfig = {
  // Empty, not ['sales']: the opt-in is now a list of department IDs, and the page
  // cannot know an id before `useDepartments()` resolves. The server sends the real default.
  departments: [],
  requiredContactFields: ['name', 'email'],
  autoMarkNewSenders: false,
  qualificationFields: [],
  categories: [],
};

/** Saved settings may lack fields (or hold null): those get the default, as the server does. */
export const withLeadDefaults = (stored: Partial<OrgLeadConfig>): OrgLeadConfig => ({
  ...DEFAULT_LEAD_CONFIG,
  ...Object.fromEntries(
    Object.entries(stored).filter(([, value]) => value !== null && value !== undefined)
  ),
});
