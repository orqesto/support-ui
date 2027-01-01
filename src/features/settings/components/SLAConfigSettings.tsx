import { useEffect, useRef, useState } from 'react';
import { Timer } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { getApiErrorMessage } from '@/lib/errorMessages';
import {
  changedSlaRows,
  getSlaConfig,
  resetSlaRow,
  saveSlaConfig,
  type SlaConfig,
  type SlaTargetRow,
} from '../services/slaConfig.service';
import { SlaTargetTable } from './SlaTargetTable';

/**
 * SLA targets (owner 2026-11-11/12): tickets by priority; threads by priority (first response +
 * resolution); threads by channel as caps — the shorter of priority and channel applies to each
 * clock. Every value is a number + minutes / hours / days, stored in minutes.
 */
type Props = {
  /** Set ⇒ this team's own targets (they override the workspace's field by field). */
  teamId?: number;
  /** A save or a reset was stored. */
  onStored?: () => void;
};

const WORKSPACE_TEXT =
  'Response and resolution targets per priority and channel. Changes apply to new tickets and threads, and to a thread or ticket whose priority changes.';
const TEAM_TEXT =
  "This team's own targets. A value marked custom is the team's; every other value follows the workspace's SLA targets. Changes apply to new tickets and threads of this team, and to one whose priority changes.";
/** The backend answered a team's request with the workspace's list: it has no team targets yet. */
const TEAM_NOT_YET_TEXT = "Editing a team's own SLA targets is not available yet.";

export const SLAConfigSettings = ({ teamId, onStored }: Props = {}) => {
  const forTeam = teamId !== undefined;
  const [unavailable, setUnavailable] = useState(false);
  const [config, setConfig] = useState<SlaConfig | null>(null);
  // The values as loaded or last saved: Save sends only rows that differ from these.
  const [baseline, setBaseline] = useState<SlaTargetRow[]>([]);
  const [noChanges, setNoChanges] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // The "saved" mark clears itself after two seconds; the timer must not outlive the page.
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (savedTimer.current) clearTimeout(savedTimer.current);
    },
    []
  );
  // The row whose "Reset to default" is in flight (`<type>:<key>`).
  const [resetting, setResetting] = useState<string | null>(null);
  // Bumped per row on a reset: its inputs start over from the default (dropping typed text).
  const [resetCounts, setResetCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  /**
   * A reset went through but what is stored now could not be read back: the screen's baseline is
   * stale, and a Save from it could pin the removed override again. Save and reset wait for a
   * successful reload.
   */
  // The row whose reset could not be read back (`<type>:<key>`), or null.
  const [stale, setStale] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  // Fields holding a value they refuse: saving then would send the previous value as if saved.
  const [invalidFields, setInvalidFields] = useState<Set<string>>(new Set());
  const onValidity = (field: string, valid: boolean) =>
    setInvalidFields((prev) => {
      if (valid === !prev.has(field)) return prev;
      const next = new Set(prev);
      if (valid) next.delete(field);
      else next.add(field);
      return next;
    });

  useEffect(() => {
    getSlaConfig(teamId)
      .then((loaded) => {
        // Never edit the workspace's list as a team's (see `SlaConfig.teamId`).
        if (teamId !== undefined && loaded.teamId !== teamId) {
          setUnavailable(true);
          return;
        }
        setConfig(loaded);
        setBaseline(loaded.rows);
      })
      .catch((err) => setError(getApiErrorMessage(err) ?? 'Failed to load SLA configuration'));
  }, [teamId]);

  const update = (
    target: SlaTargetRow,
    patch: Partial<Pick<SlaTargetRow, 'firstResponseMinutes' | 'resolutionMinutes'>>
  ) => {
    setNoChanges(false);
    setConfig((prev) =>
      prev
        ? {
            ...prev,
            rows: prev.rows.map((row) =>
              row.type === target.type && row.key === target.key ? { ...row, ...patch } : row
            ),
          }
        : prev
    );
  };

  const save = () => {
    if (!config) return;
    if (invalidFields.size > 0) {
      setNoChanges(false);
      setError('Fix the highlighted values before saving: each must be a whole number above zero.');
      return;
    }
    setError(null);
    setSaved(false);
    const changed = changedSlaRows(config.rows, baseline);
    if (changed.length === 0) {
      setNoChanges(true);
      return;
    }
    setNoChanges(false);
    setSaving(true);
    const sentRows = config.rows;
    const sentOf = (row: SlaTargetRow) =>
      changed.find((entry) => entry.row.type === row.type && entry.row.key === row.key);
    saveSlaConfig(changed, config, teamId)
      // What is stored now, from the server: a value equal to the current default is stored as
      // "follows the default", which only the server knows. The PUT's answer when it carries the
      // config, else one GET. An older backend has no per-field flags: reckoned here as before.
      .then(async (answered) => {
        if (!config.supportsFieldSave) return null;
        return answered ?? (await getSlaConfig(teamId).catch(() => null));
      })
      .then((stored) => {
        const storedOf = (row: SlaTargetRow) =>
          stored?.rows.find((entry) => entry.type === row.type && entry.key === row.key);
        // A sent row takes the server's values and flags; the rest keep what is on screen.
        const settle = (row: SlaTargetRow): SlaTargetRow => {
          const sent = sentOf(row);
          if (!sent) return row;
          const fromServer = storedOf(row);
          if (fromServer) return fromServer;
          // As the backend reads it: a value sent is an override, a null resolution is the
          // default ("no cap" on a channel). An older backend was sent both fields.
          const both = !config.supportsFieldSave;
          const firstResponseIsCustom = row.firstResponseIsCustom || sent.firstResponse || both;
          const resolutionIsCustom =
            sent.resolution || both ? row.resolutionMinutes !== null : row.resolutionIsCustom;
          return {
            ...row,
            isCustom: firstResponseIsCustom || resolutionIsCustom,
            firstResponseIsCustom,
            resolutionIsCustom,
          };
        };
        setBaseline(sentRows.map((row) => (sentOf(row) ? (storedOf(row) ?? row) : row)));
        setConfig((prev) => (prev ? { ...prev, rows: prev.rows.map(settle) } : prev));
        setSaved(true);
        onStored?.();
        if (savedTimer.current) clearTimeout(savedTimer.current);
        savedTimer.current = setTimeout(() => setSaved(false), 2000);
      })
      .catch((err) => setError(getApiErrorMessage(err) ?? 'Failed to save SLA configuration'))
      .finally(() => setSaving(false));
  };

  /**
   * Removes the row's override: it shows the defaults the backend answers with, and any unsaved
   * edit on that row is dropped. Other rows keep what is typed into them.
   */
  const reset = (target: SlaTargetRow) => {
    const id = `${target.type}:${target.key}`;
    setError(null);
    setSaved(false);
    setNoChanges(false);
    setResetting(id);
    const rowOf = (loaded: SlaConfig) =>
      loaded.rows.find((row) => row.type === target.type && row.key === target.key);
    let deleted = false;
    resetSlaRow(target, teamId)
      // A response without the row cannot say what is stored now: read it back rather than leave
      // the old override on screen.
      .then(async (fresh) => {
        deleted = true;
        onStored?.();
        return rowOf(fresh) ?? rowOf(await getSlaConfig(teamId));
      })
      .then((next) => {
        if (!next) {
          setStale(id);
          return;
        }
        const swap = (rows: SlaTargetRow[]) =>
          rows.map((row) => (row.type === target.type && row.key === target.key ? next : row));
        setConfig((prev) => (prev ? { ...prev, rows: swap(prev.rows) } : prev));
        setBaseline(swap);
        setInvalidFields((prev) => {
          if (![...prev].some((field) => field.startsWith(`${id}:`))) return prev;
          return new Set([...prev].filter((field) => !field.startsWith(`${id}:`)));
        });
        setResetCounts((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));
      })
      .catch((err) => {
        // The reset itself went through; only reading the result failed.
        if (deleted) setStale(id);
        else setError(getApiErrorMessage(err) ?? 'Failed to reset the SLA target');
      })
      .finally(() => setResetting(null));
  };

  /**
   * After a stale reset: read everything back; Save works again once this succeeds. A row with
   * unsaved edits (other than the one reset) keeps them over the reloaded values, so nothing typed
   * is lost; every other row shows what is stored.
   */
  const reload = () => {
    if (!config) return;
    const staleId = stale;
    const idOf = (row: SlaTargetRow) => `${row.type}:${row.key}`;
    const dirty = new Map(
      changedSlaRows(config.rows, baseline)
        .filter((change) => idOf(change.row) !== staleId)
        .map((change) => [idOf(change.row), change.row])
    );
    setReloading(true);
    getSlaConfig(teamId)
      .then((loaded) => {
        setConfig({
          ...loaded,
          rows: loaded.rows.map((row) => {
            const edited = dirty.get(idOf(row));
            return edited
              ? {
                  ...row,
                  firstResponseMinutes: edited.firstResponseMinutes,
                  resolutionMinutes: edited.resolutionMinutes,
                }
              : row;
          }),
        });
        setBaseline(loaded.rows);
        // A refused value stays flagged only on a row that keeps its edits.
        setInvalidFields(
          (prev) =>
            new Set([...prev].filter((field) => dirty.has(field.split(':').slice(0, 2).join(':'))))
        );
        // The other inputs start over from the stored values.
        setResetCounts((prev) => {
          const next = { ...prev };
          for (const row of loaded.rows) {
            const id = idOf(row);
            if (!dirty.has(id)) next[id] = (prev[id] ?? 0) + 1;
          }
          return next;
        });
        setStale(null);
        setError(null);
      })
      .catch((err) => setError(getApiErrorMessage(err) ?? 'Failed to load SLA configuration'))
      .finally(() => setReloading(false));
  };
  // An older backend has no per-row reset (see `supportsFieldSave`).
  const resetProps = config?.supportsFieldSave
    ? {
        onReset: reset,
        resetLabel: forTeam ? 'Follow workspace' : undefined,
        resetting,
        resetCounts,
        busy: saving || resetting !== null || stale !== null,
      }
    : {};
  // While a Save and its read-back (or a reload) run, no field takes typing: the answer replaces
  // what is shown.
  const tableProps = { ...resetProps, inputsDisabled: saving || reloading };

  const group = (name: SlaTargetRow['group']) =>
    config?.rows.filter((row) => row.group === name) ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-display flex gap-2 items-center text-sm font-semibold mb-1">
          <Timer className="w-4 h-4" />
          SLA targets
        </h3>
        <p className="text-xs text-muted-foreground mb-4">{forTeam ? TEAM_TEXT : WORKSPACE_TEXT}</p>
      </div>

      {unavailable && (
        <Alert variant="info">
          <p className="text-sm">{TEAM_NOT_YET_TEXT}</p>
        </Alert>
      )}

      {error && (
        <Alert variant="danger">
          <p className="text-sm">{error}</p>
        </Alert>
      )}

      {stale !== null && (
        <Alert variant="warning">
          <p className="text-sm">
            The target was reset to its default, but the new values could not be loaded. Reload them
            before saving.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            isLoading={reloading}
            onClick={reload}
          >
            Reload targets
          </Button>
        </Alert>
      )}

      {config && (
        <>
          <SlaTargetTable
            onValidity={onValidity}
            // An older backend stores ticket resolution in whole hours.
            resolutionUnits={config.supportsThreadPriority ? undefined : ['hour', 'day']}
            title="Ticket SLA"
            keyHeader="Priority"
            rows={group('ticket')}
            onChange={update}
            {...tableProps}
          />
          {config.supportsThreadPriority && (
            <SlaTargetTable
              onValidity={onValidity}
              title="Thread SLA by priority"
              keyHeader="Priority"
              rows={group('threadPriority')}
              onChange={update}
              {...tableProps}
            />
          )}
          <SlaTargetTable
            onValidity={onValidity}
            title="Thread SLA by channel"
            hint="Optional caps: for each clock, the shorter of the priority's target and the channel's applies. Leave resolution empty for no cap."
            keyHeader="Channel"
            rows={group('threadChannel')}
            resolutionOptional
            // An older backend has no channel resolution cap.
            showResolution={config.supportsThreadPriority}
            onChange={update}
            {...tableProps}
          />

          {saving && <p className="text-xs text-muted-foreground">Saving…</p>}
          {saved && <p className="text-xs text-success">Saved</p>}
          {noChanges && <p className="text-xs text-muted-foreground">No changes to save</p>}

          <Button
            onClick={save}
            disabled={saving || resetting !== null || stale !== null}
            className="text-sm"
          >
            Save changes
          </Button>
        </>
      )}
    </div>
  );
};
