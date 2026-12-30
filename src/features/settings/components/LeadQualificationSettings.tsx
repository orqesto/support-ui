import { useEffect, useState } from 'react';
import { Plus, Trash2, Info, ArrowRight, Zap, Mail } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { LeadMissingDepartmentsWarning, LeadSettingsHeader } from './LeadSettingsParts';
import {
  organizationService,
  type OrgLeadConfig,
  type LeadQualificationFieldConfig,
  type LeadCategoryConfig,
} from '@/services/organization.service';
import { useDepartments } from '@/hooks/useDepartments';
import { deriveTeamsEnabled, pickDefaultTeam } from '@/hooks/useTeamsEnabled';
import { getApiErrorMessage } from '@/lib/errorMessages';

// Dept list now derives from useDepartments() so any default dept (incl. Marketing
// added 2026-06-19) and any org-custom dept the admin created surfaces here without
// a code change. Previously hardcoded `['sales','support','billing','info','hr']` —
// blocked Marketing lead-qualification opt-in.
const ALL_CONTACT_FIELDS = ['name', 'email', 'phone', 'company'] as const;
const PRIORITY_OPTIONS = ['high', 'medium', 'low'] as const;

const inputCls =
  'px-3 py-2 w-full rounded-md border bg-input text-foreground border-border focus:outline-none focus:ring-2 focus:ring-primary text-sm';
const labelCls = 'block text-xs font-medium text-muted-foreground mb-1';

const DEFAULT_CONFIG: OrgLeadConfig = {
  // Empty, not ['sales']: the opt-in is now a list of department IDs, and this component
  // cannot know an id before `useDepartments()` resolves. The server sends the real default.
  departments: [],
  requiredContactFields: ['name', 'email'],
  autoMarkNewSenders: false,
  qualificationFields: [],
  categories: [],
};

export const LeadQualificationSettings = () => {
  const { data: depts, teamsEnabled: teamsMode } = useDepartments();
  const activeDepts = (depts ?? [])
    .filter((dept) => dept.active)
    .sort((left, right) => left.name.localeCompare(right.name));
  // Teams off: one switch for the workspace; it opts the one (default) team in.
  const teamsEnabled = deriveTeamsEnabled(teamsMode, depts);
  const defaultTeam = pickDefaultTeam(depts);
  const shownDepts = teamsEnabled ? activeDepts : defaultTeam ? [defaultTeam] : [];

  /**
   * The opt-in is stored as department IDs (support-service#623). It used to be written as
   * SLUGS while the backend gate compared them against a numeric `departmentId`, so
   * `['sales'].includes(57)` was false and lead qualification never ran for anyone —
   * measured on prod as `is_lead` true on 0 of 8,363 conversations.
   *
   * Reading stays tolerant of a slug on purpose. A workspace can load this page after the
   * new UI ships but before its row is migrated, and a checkbox that reads as unchecked
   * invites the operator to "fix" it by saving — which would wipe the opt-in they still have.
   */
  const isEnabled = (dept: { id: number; slug: string }): boolean =>
    config.departments.some((entry) => entry === dept.id || entry === dept.slug);

  const [config, setConfig] = useState<OrgLeadConfig>(DEFAULT_CONFIG);
  // Digest recipients are edited as a raw comma-separated string; parsed to an
  // array only at save time so typing commas/spaces doesn't fight the state.
  const [recipientsInput, setRecipientsInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // New field form
  const [newField, setNewField] = useState<LeadQualificationFieldConfig>({
    key: '',
    label: '',
    required: false,
  });
  const [addingField, setAddingField] = useState(false);

  // New category form
  const [newCategory, setNewCategory] = useState<LeadCategoryConfig>({
    key: '',
    label: '',
    priority: 'medium',
    autoEscalate: false,
  });
  const [addingCategory, setAddingCategory] = useState(false);

  useEffect(() => {
    organizationService
      .getLeadConfig()
      .then((cfg) => {
        setConfig(cfg);
        setRecipientsInput((cfg.digestRecipients ?? []).join(', '));
      })
      .catch((err) =>
        setError(getApiErrorMessage(err) ?? 'Failed to load lead qualification settings')
      )
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    try {
      setSaving(true);
      setError(null);
      const digestRecipients = recipientsInput
        .split(',')
        .map((addr) => addr.trim())
        .filter((addr) => addr.length > 0);
      await organizationService.updateLeadConfig({ ...config, digestRecipients });
      setConfig((cfg) => ({ ...cfg, digestRecipients }));
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch {
      setError('Failed to save settings — check that any digest recipients are valid emails.');
    } finally {
      setSaving(false);
    }
  };

  /** Writes IDS, and drops any legacy slug for the same department as it goes. */
  const toggleDept = (dept: { id: number; slug: string }) => {
    setConfig((cfg) => {
      const withoutDept = cfg.departments.filter(
        (entry) => entry !== dept.id && entry !== dept.slug
      );
      return {
        ...cfg,
        departments: isEnabled(dept) ? withoutDept : [...withoutDept, dept.id],
      };
    });
  };

  const toggleContactField = (field: OrgLeadConfig['requiredContactFields'][number]) => {
    setConfig((cfg) => ({
      ...cfg,
      requiredContactFields: cfg.requiredContactFields.includes(field)
        ? cfg.requiredContactFields.filter((fld) => fld !== field)
        : [...cfg.requiredContactFields, field],
    }));
  };

  const addField = () => {
    if (!newField.key.trim() || !newField.label.trim()) return;
    const key = newField.key.trim().toLowerCase().replace(/\s+/g, '_');
    if (config.qualificationFields.some((fld) => fld.key === key)) return;
    setConfig((cfg) => ({
      ...cfg,
      qualificationFields: [...cfg.qualificationFields, { ...newField, key }],
    }));
    setNewField({ key: '', label: '', required: false });
    setAddingField(false);
  };

  const removeField = (key: string) => {
    setConfig((cfg) => ({
      ...cfg,
      qualificationFields: cfg.qualificationFields.filter((fld) => fld.key !== key),
    }));
  };

  const updateField = (key: string, patch: Partial<LeadQualificationFieldConfig>) => {
    setConfig((cfg) => ({
      ...cfg,
      qualificationFields: cfg.qualificationFields.map((fld) =>
        fld.key === key ? { ...fld, ...patch } : fld
      ),
    }));
  };

  const addCategory = () => {
    if (!newCategory.key.trim() || !newCategory.label.trim()) return;
    const key = newCategory.key.trim().toLowerCase().replace(/\s+/g, '_');
    if (config.categories.some((cat) => cat.key === key)) return;
    setConfig((cfg) => ({
      ...cfg,
      categories: [...cfg.categories, { ...newCategory, key }],
    }));
    setNewCategory({ key: '', label: '', priority: 'medium', autoEscalate: false });
    setAddingCategory(false);
  };

  const removeCategory = (key: string) => {
    setConfig((cfg) => ({
      ...cfg,
      categories: cfg.categories.filter((cat) => cat.key !== key),
    }));
  };

  const updateCategory = (key: string, patch: Partial<LeadCategoryConfig>) => {
    setConfig((cfg) => ({
      ...cfg,
      categories: cfg.categories.map((cat) => (cat.key === key ? { ...cat, ...patch } : cat)),
    }));
  };

  if (loading) return <div className="py-12 text-center text-muted-foreground">Loading...</div>;

  return (
    <div className="space-y-8">
      <LeadSettingsHeader />

      {/* How it works */}
      <div className="p-4 rounded-lg border bg-muted border-border">
        <div className="flex gap-2 items-start mb-3">
          <Info className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" />
          <h3 className="font-display text-sm font-semibold text-foreground">How it works</h3>
        </div>
        <div className="flex flex-wrap gap-2 items-center text-xs text-foreground mb-3">
          <span className="px-2 py-1 rounded bg-raised border border-border">Lead writes in</span>
          <ArrowRight className="w-3 h-3 shrink-0" />
          <span className="px-2 py-1 rounded bg-raised border border-border">AI extracts info</span>
          <ArrowRight className="w-3 h-3 shrink-0" />
          <span className="px-2 py-1 rounded bg-raised border border-border">Asks follow-up (up to 8 turns)</span>
          <ArrowRight className="w-3 h-3 shrink-0" />
          <span className="px-2 py-1 rounded bg-raised border border-border">Category assigned → escalate</span>
        </div>
        <ul className="space-y-1.5 text-xs text-foreground">
          <li>
            <span className="font-medium">Qualification Fields</span> — tell the AI what data to
            collect (e.g. budget, timeline). Answers accumulate across turns and are visible on the
            ticket.
          </li>
          <li>
            <span className="font-medium">Lead Categories</span> — once the AI has enough context it
            assigns the lead to a category (e.g. hot, warm, cold). Categories with{' '}
            <span className="font-medium">Auto-escalate</span> enabled immediately notify your members.
          </li>
          <li>
            <span className="font-medium">Automatic replies off?</span> — lead qualification still runs.
            The AI's next question is queued as a suggested answer for your agent to send manually.
          </li>
        </ul>
      </div>

      {/* Opted-in departments that were deleted: the gate compares against an id nothing has
          any more, so lead qualification silently never runs for them. Newer backends only. */}
      <LeadMissingDepartmentsWarning ids={config.missingDepartmentIds} />

      {error && (
        <div className="px-4 py-3 text-sm rounded-md border bg-destructive/10 text-destructive border-destructive/20">
          {error}
        </div>
      )}

      {/* Teams. Teams off: one switch, for the one (default) team. */}
      <div className="p-4 space-y-3 rounded-lg border">
        <div>
          <h3 className="font-display text-sm font-semibold">
            {teamsEnabled ? 'Enabled teams' : 'Lead qualification'}
          </h3>
          <p className="text-xs text-muted-foreground">
            {teamsEnabled
              ? 'Lead qualification runs for incoming messages in these teams.'
              : 'Run lead qualification on incoming messages.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {shownDepts.length === 0 ? (
            <span className="text-xs text-muted-foreground italic">No active teams.</span>
          ) : (
            shownDepts.map((dept) => (
              <label key={dept.id} className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isEnabled(dept)}
                  onChange={() => toggleDept(dept)}
                  className="rounded"
                />
                <span className="text-sm">{teamsEnabled ? dept.name : 'On'}</span>
              </label>
            ))
          )}
        </div>
      </div>

      {/* Contact fields */}
      <div className="p-4 space-y-3 rounded-lg border">
        <div>
          <h3 className="font-display text-sm font-semibold">Required Contact Fields</h3>
          <p className="text-xs text-muted-foreground">
            Fields the qualification flow must collect before a lead is considered fully contacted.
            Email is auto-derived from the sender address on email / Gmail sources, so the
            requirement only kicks in on chat-widget and Telegram threads where the visitor
            hasn&apos;t shared one yet — the AI will ask for it as part of qualification.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {ALL_CONTACT_FIELDS.map((field) => (
            <label key={field} className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.requiredContactFields.includes(field)}
                onChange={() => toggleContactField(field)}
                className="rounded"
              />
              <span className="text-sm capitalize">
                {field}
                {field === 'email' && (
                  <span className="ml-1 text-xs text-muted-foreground">(auto on email channels)</span>
                )}
              </span>
            </label>
          ))}
        </div>

        <label className="flex items-center gap-2 cursor-pointer select-none pt-1">
          <input
            type="checkbox"
            checked={config.autoMarkNewSenders}
            onChange={(event) => setConfig((cfg) => ({ ...cfg, autoMarkNewSenders: event.target.checked }))}
            className="rounded"
          />
          <div>
            <span className="text-sm">Auto-mark first-time senders as leads</span>
            <p className="text-xs text-muted-foreground">
              Immediately tags the thread as a lead when the sender has never written before —
              before any AI processing.
            </p>
          </div>
        </label>
      </div>

      {/* Qualification fields */}
      <div className="p-4 space-y-3 rounded-lg border">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold">Qualification Fields</h3>
            <p className="text-xs text-muted-foreground">
              Information the AI should collect from the lead. These are passed to the AI prompt as
              context.
            </p>
          </div>
          {!addingField && (
            <Button size="sm" variant="outline" onClick={() => setAddingField(true)}>
              <Plus className="mr-1 w-3 h-3" />
              Add field
            </Button>
          )}
        </div>

        {/* Existing fields */}
        {config.qualificationFields.length > 0 && (
          <div className="space-y-2">
            {config.qualificationFields.map((field) => (
              <div
                key={field.key}
                className="flex gap-2 items-center p-2 rounded border bg-muted/30"
              >
                <code className="px-1.5 py-0.5 text-xs rounded bg-muted font-mono shrink-0">
                  {field.key}
                </code>
                <input
                  type="text"
                  value={field.label}
                  onChange={(event) => updateField(field.key, { label: event.target.value })}
                  className="flex-1 px-2 py-1 text-sm rounded border bg-input"
                  placeholder="Label"
                />
                <label className="flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(event) => updateField(field.key, { required: event.target.checked })}
                    className="rounded"
                  />
                  Required
                </label>
                <Button
                  aria-label="Remove field"
                  title="Remove field"
                  size="sm"
                  variant="ghost"
                  onClick={() => removeField(field.key)}
                  className="text-destructive hover:text-destructive shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Add field form */}
        {addingField && (
          <div className="p-3 space-y-3 rounded border bg-muted/20">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Key (snake_case)</label>
                <input
                  type="text"
                  value={newField.key}
                  onChange={(event) => setNewField((fld) => ({ ...fld, key: event.target.value }))}
                  className={inputCls}
                  placeholder="e.g. budget"
                />
              </div>
              <div>
                <label className={labelCls}>Label</label>
                <input
                  type="text"
                  value={newField.label}
                  onChange={(event) => setNewField((fld) => ({ ...fld, label: event.target.value }))}
                  className={inputCls}
                  placeholder="e.g. Budget range"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 cursor-pointer text-sm">
              <input
                type="checkbox"
                checked={newField.required}
                onChange={(event) => setNewField((fld) => ({ ...fld, required: event.target.checked }))}
                className="rounded"
              />
              Required before qualifying
            </label>
            <div className="flex gap-2">
              <Button size="sm" onClick={addField} disabled={!newField.key || !newField.label}>
                Add
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setAddingField(false);
                  setNewField({ key: '', label: '', required: false });
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {config.qualificationFields.length === 0 && !addingField && (
          <p className="text-xs text-muted-foreground italic">
            No fields configured — the AI prompt template drives extraction.
          </p>
        )}
      </div>

      {/* Lead categories */}
      <div className="p-4 space-y-3 rounded-lg border">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold">Lead Categories</h3>
            <p className="text-xs text-muted-foreground">
              Categories the AI can assign to qualified leads. The AI prompt uses these as options.
            </p>
          </div>
          {!addingCategory && (
            <Button size="sm" variant="outline" onClick={() => setAddingCategory(true)}>
              <Plus className="mr-1 w-3 h-3" />
              Add category
            </Button>
          )}
        </div>

        {/* Existing categories */}
        {config.categories.length > 0 && (
          <div className="space-y-2">
            {config.categories.map((cat) => (
              <div
                key={cat.key}
                className="flex gap-2 items-center p-2 rounded border bg-muted/30"
              >
                <code className="px-1.5 py-0.5 text-xs rounded bg-muted font-mono shrink-0">
                  {cat.key}
                </code>
                <input
                  type="text"
                  value={cat.label}
                  onChange={(event) => updateCategory(cat.key, { label: event.target.value })}
                  className="flex-1 px-2 py-1 text-sm rounded border bg-input"
                  placeholder="Label"
                />
                <Select
                  size="sm"
                  className="w-28 shrink-0"
                  aria-label={`Priority for ${cat.label || cat.key}`}
                  value={cat.priority}
                  options={PRIORITY_OPTIONS.map((prio) => ({ value: prio, label: prio }))}
                  onChange={(value) =>
                    updateCategory(cat.key, {
                      priority: value as LeadCategoryConfig['priority'],
                    })
                  }
                />
                <label className="flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cat.autoEscalate ?? false}
                    onChange={(event) => updateCategory(cat.key, { autoEscalate: event.target.checked })}
                    className="rounded"
                  />
                  Auto-escalate
                  <span className="block text-xs text-muted-foreground font-normal leading-tight">
                    Notify members
                  </span>
                </label>
                <Button
                  aria-label="Remove category"
                  title="Remove category"
                  size="sm"
                  variant="ghost"
                  onClick={() => removeCategory(cat.key)}
                  className="text-destructive hover:text-destructive shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Add category form */}
        {addingCategory && (
          <div className="p-3 space-y-3 rounded border bg-muted/20">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Key</label>
                <input
                  type="text"
                  value={newCategory.key}
                  onChange={(event) => setNewCategory((cat) => ({ ...cat, key: event.target.value }))}
                  className={inputCls}
                  placeholder="e.g. hot"
                />
              </div>
              <div>
                <label className={labelCls}>Label</label>
                <input
                  type="text"
                  value={newCategory.label}
                  onChange={(event) => setNewCategory((cat) => ({ ...cat, label: event.target.value }))}
                  className={inputCls}
                  placeholder="e.g. Hot Lead"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="lead-new-category-priority" className={labelCls}>
                  Priority
                </label>
                <Select
                  id="lead-new-category-priority"
                  value={newCategory.priority}
                  options={PRIORITY_OPTIONS.map((prio) => ({
                    value: prio,
                    label: prio.charAt(0).toUpperCase() + prio.slice(1),
                  }))}
                  onChange={(value) =>
                    setNewCategory((cat) => ({
                      ...cat,
                      priority: value as LeadCategoryConfig['priority'],
                    }))
                  }
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className="flex items-center gap-2 cursor-pointer text-sm">
                  <input
                    type="checkbox"
                    checked={newCategory.autoEscalate ?? false}
                    onChange={(event) =>
                      setNewCategory((cat) => ({ ...cat, autoEscalate: event.target.checked }))
                    }
                    className="rounded"
                  />
                  Auto-escalate when assigned
                  <span className="block text-xs text-muted-foreground font-normal">
                    Notify members immediately
                  </span>
                </label>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={addCategory}
                disabled={!newCategory.key || !newCategory.label}
              >
                Add
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setAddingCategory(false);
                  setNewCategory({ key: '', label: '', priority: 'medium', autoEscalate: false });
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {config.categories.length === 0 && !addingCategory && (
          <p className="text-xs text-muted-foreground italic">
            No categories configured — the AI prompt template assigns categories freely.
          </p>
        )}
      </div>

      {/* Speed-to-Lead report */}
      <div className="p-4 space-y-4 rounded-lg border">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-warning shrink-0" />
          <div>
            <h3 className="font-display text-sm font-semibold">Speed-to-Lead Report</h3>
            <p className="text-xs text-muted-foreground">
              Powers the <span className="font-medium">Statistics → Speed to Lead</span> tab and the
              weekly digest. A lead&apos;s response clock is separate from your support SLA.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Slow-lead threshold (minutes)</label>
            <input
              type="number"
              min={1}
              value={config.slowLeadThresholdMinutes ?? ''}
              onChange={(event) =>
                setConfig((cfg) => ({
                  ...cfg,
                  slowLeadThresholdMinutes:
                    event.target.value === '' ? undefined : Math.max(1, Number(event.target.value)),
                }))
              }
              className={inputCls}
              placeholder="120 (default — 2h)"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              A lead that waits longer than this for a first reply counts as &ldquo;slow.&rdquo;
            </p>
          </div>
          <div>
            <label className={labelCls}>Average lead value</label>
            <input
              type="number"
              min={0}
              value={config.avgLeadValue ?? ''}
              onChange={(event) =>
                setConfig((cfg) => ({
                  ...cfg,
                  avgLeadValue:
                    event.target.value === '' ? undefined : Math.max(0, Number(event.target.value)),
                }))
              }
              className={inputCls}
              placeholder="e.g. 2000"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Used for the &ldquo;revenue at risk&rdquo; headline (slow leads × value). Leave blank to
              show time metrics only.
            </p>
          </div>
        </div>

        <label className="flex items-start gap-2 cursor-pointer select-none pt-1">
          <input
            type="checkbox"
            checked={config.weeklyDigestEnabled ?? false}
            onChange={(event) =>
              setConfig((cfg) => ({ ...cfg, weeklyDigestEnabled: event.target.checked }))
            }
            className="rounded mt-0.5"
          />
          <div>
            <span className="text-sm">Send a weekly email digest</span>
            <p className="text-xs text-muted-foreground">
              Monday mornings — slow-lead count, revenue at risk, and median response for the prior 7
              days. Only sent when there are leads to report.
            </p>
          </div>
        </label>

        {config.weeklyDigestEnabled && (
          <div>
            <label className={labelCls}>
              <Mail className="inline w-3 h-3 mr-1 -mt-0.5" />
              Digest recipients
            </label>
            <input
              type="text"
              value={recipientsInput}
              onChange={(event) => setRecipientsInput(event.target.value)}
              className={inputCls}
              placeholder="Comma-separated emails — leave blank to send to workspace admins"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Leave blank to send to all workspace admins.
            </p>
          </div>
        )}
      </div>

      {/* Save */}
      <div className="flex items-center gap-3">
        <Button onClick={save} isLoading={saving} disabled={saving}>
          {saved ? 'Saved!' : 'Save Changes'}
        </Button>
        {saved && <span className="text-sm text-success">Settings saved.</span>}
      </div>
    </div>
  );
};
