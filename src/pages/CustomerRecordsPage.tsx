import { useHipaaMode } from '@/hooks/useHipaaMode';
import { useHipaaModeStore } from '@/stores/hipaaModeStore';
import { HipaaOffNote } from '@/components/shared/HipaaOffNote';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { CustomApiResultCard } from '@/features/custom-api';
import { CONTACT_NOT_VISIBLE, DEFAULT_REFERENCE_NAME, LOOKUPS_NOT_ON_SERVER, referenceNameOf } from '@/features/custom-api/shell';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Label } from '@/components/ui/Label';
import { DataTable, type ColumnDef } from '@/components/ui/DataTable';
import { SearchInput } from '@/components/ui/SearchInput';
import { getApiErrorMessage, getErrorStatus } from '@/lib/errorMessages';
import { logger } from '@/lib/logger';
import { contactService, type ContactProfile } from '@/services/contact.service';
import { customApiLookupService, type CustomApiLookupResult, type CustomApiStoredRecord, type RunnableLookup } from '@/features/custom-api/shell';
import { emailLabel, senderLabel } from '@/lib/visitorEmail';

/**
 * CA-6 — THE CUSTOMER RECORDS PAGE.
 *
 * 🔴 WHY THIS PAGE EXISTS. Owner, 2026-09-20: "There is no page — that's my point, it's complex,
 * and it's in a popup, why not in a separate page!? Check an order id and All a client's orders →
 * it should be easy to find these features, and I assume you are hiding it, it should be 'native'."
 * Until today every record a connected system knew lived in a ~300px side panel that rendered
 * NOTHING until an agent pressed a button, inside a thread they had to already have open.
 *
 * ⛔ OPENING THIS PAGE CALLS NO VENDOR (D45/SC1). It renders from records we already hold — D37's
 * store, written on every lookup since CA-3 and read by nothing until now. A page that fetched on
 * open would send a customer's identity to a third party because someone opened a tab. Going live
 * is an explicit press: the reference box, or Refresh.
 *
 * ⛔ STORED ROWS CARRY NO OWNERSHIP VERDICT and this page invents none. D35 ran when the record was
 * FETCHED, against the list as it was then. The page dates them instead ("as at"), because what we
 * hold is what the vendor said THEN.
 */

/** A money figure and its currency, formatted from MINOR units. */
const formatMinor = (minor: number | null, currency: string | null): string | null => {
  if (minor === null) return null;
  // ⛔ NEVER a hardcoded /100. The number of minor units in a major one is a property of the
  // CURRENCY — JPY, KRW and IDR have none — so dividing by 100 renders ¥3,485 as ¥34.85, a
  // hundredfold error in a figure an agent quotes to a customer. Ask Intl for the exponent.
  //
  // ⛔ AND WITH NO CURRENCY WE SHOW NOTHING (audit pass 2). `currency` is nullable, and the stored
  // figure is in MINOR units — so printing it bare puts "34850" in a Total column where the truth
  // is €348.50. An agent quoting that is off by a hundred. D23 already settled the principle for
  // this codebase: a money figure without its currency is a misquote waiting to happen. Without
  // the currency we cannot even convert it, so there is nothing honest to print.
  if (!currency) return null;
  try {
    const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(minor / 10 ** digits);
  } catch {
    // An unknown or malformed currency code must not blank the row it belongs to.
    return `${minor} ${currency}`;
  }
};

const shortDate = (iso: string | null): string | null => {
  if (!iso) return null;
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? null : at.toLocaleDateString();
};

/**
 * ⛔ DESIGN-SYSTEM TABLE, not a hand-rolled list. This repo's conventions name `DataTable` for a
 * list of records; a bespoke stack of divs drifts from every other list in the app on theming,
 * empty state and small screens — and this page is meant to feel native, which is the whole ask.
 */
const recordColumns: ColumnDef<CustomApiStoredRecord>[] = [
  {
    id: 'reference',
    header: 'Reference',
    card: 'title',
    cell: (record) => <span className="font-medium">{record.recordRef}</span>,
  },
  {
    id: 'source',
    header: 'Lookup',
    card: 'subtitle',
    // D28: an agent cannot read the integration's configuration, so the row must NAME the lookup
    // and the vendor or the page shows bare numbers from an unnamed system.
    cell: (record) => (
      <span className="text-muted-foreground">
        {record.endpointLabel} · {record.connectionName}
      </span>
    ),
  },
  {
    id: 'when',
    header: 'Date',
    card: 'meta',
    cell: (record) => <span>{shortDate(record.occurredAt) ?? '—'}</span>,
  },
  {
    id: 'status',
    header: 'Status',
    card: 'meta',
    cell: (record) => (record.status ? <Badge variant="secondary">{record.status}</Badge> : <>—</>),
  },
  {
    id: 'total',
    header: 'Total',
    align: 'right',
    card: 'meta',
    cell: (record) => <>{formatMinor(record.totalMinor, record.currency) ?? '—'}</>,
  },
];

/**
 * Everything the vendor sent for a found record, for what the labelled view cannot cover: a field
 * nobody tagged, or a value an agent needs to quote exactly.
 *
 * ⛔ NOT IN THE DOM UNTIL IT IS OPENED, and that is why this is state rather than a bare
 * `<details>`: a collapsed `<details>` still RENDERS its children, so the vendor's whole record
 * would sit in the page, findable by a browser search and copied by any select-all. On the measured
 * vendor that is 77 fields including the customer's email, telephone, both addresses, postcode, IP
 * and user-agent — a previous "show everything" put exactly that into the thread view. I wrote
 * "never rendered until opened" as a comment above a `<details>` first, which was simply false; the
 * test that found it was matching the value twice.
 */
/** Why a lookup REQUEST failed (not a vendor answer), for an admin's Details on its card. */
const failedRequestReason = (error: unknown): string => {
  const status = getErrorStatus(error);
  return (
    getApiErrorMessage(error) ??
    (status ? `The request failed (HTTP ${status}).` : 'The request did not complete.')
  );
};

const RawRows = ({ rows }: { rows: Record<string, unknown>[] }) => {
  const [rawOpen, setRawOpen] = useState(false);
  return (
    <div className="pt-1">
      <Button
        size="sm"
        variant="ghost"
        className="h-6 px-0 text-[11px] text-muted-foreground underline"
        onClick={() => setRawOpen((open) => !open)}
      >
        {rawOpen ? 'Hide what this system returned' : 'Everything this system returned'}
      </Button>
      {rawOpen && (
        <pre className="mt-1 text-[11px] whitespace-pre-wrap break-words bg-muted/40 rounded p-2">
          {JSON.stringify(rows, null, 1)}
        </pre>
      )}
    </div>
  );
};

/**
 * One live result: the SAME card the thread panel renders (D38 parity, 2026-10-14). This page is
 * opened FROM that panel, and a page that laid the same record out differently — or softened its
 * flag — would make an agent doubt which one is true. The card says "Type the {reference name} above" for a
 * typed-value lookup a Refresh could not run (no value was submitted), and names what was searched
 * on a not-found.
 */
const LiveResult = ({
  result,
  typedValue,
}: {
  result: CustomApiLookupResult;
  typedValue?: string;
}) => (
  <CustomApiResultCard
    result={result}
    busy={false}
    referenceInput="page"
    typedValue={typedValue}
    footer={
      result.status === 'ok' && result.rows?.length ? <RawRows rows={result.rows} /> : undefined
    }
  />
);

export const CustomerRecordsPage = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const contactId = Number(id);
  const hipaaMode = useHipaaMode();

  const [contact, setContact] = useState<ContactProfile | null>(null);
  const [records, setRecords] = useState<CustomApiStoredRecord[]>([]);
  const [lookups, setLookups] = useState<RunnableLookup[]>([]);
  const [loading, setLoading] = useState(true);
  /**
   * ⚠️ TOLD APART ON PURPOSE. "This deployment has no records endpoint yet" (an FE/BE skew — the
   * frontend deploys on a push to `main`, the backend on a tag) is NOT "this customer has no
   * records". Rendering the empty state for the first would state something false about a customer.
   */
  const [loadFailed, setLoadFailed] = useState(false);
  /**
   * ⛔ SEPARATE FROM `loadFailed` (audit pass 4). Whether any lookup EXISTS is a fact about the
   * customer's workspace; whether we could ASK is a fact about us. Collapsing them made the empty
   * state announce "No connected system is set up for this workspace yet" whenever the options
   * read merely failed — telling an admin something about their own configuration that we inferred
   * from our own failed request. It is the identical defect pass 1 fixed for the records read,
   * left sitting in the call directly below it.
   */
  const [optionsFailed, setOptionsFailed] = useState(false);
  /**
   * Spec §4.2 (2026-10-14): `/lookup/options` is this page's availability check, as
   * `/lookup/availability` is the panel's. A 404 — or a 400, from an older backend that reads
   * `options` as an id — means this deployment has no lookups yet, which is said in one line.
   * With that settled, a PRESS that 404s can only mean the customer is not visible to this caller.
   */
  const [optionsNotOnServer, setOptionsNotOnServer] = useState(false);
  /** A press 404: not on this server when the options said so, otherwise not visible to you. */
  const pressNotFoundText = optionsNotOnServer ? LOOKUPS_NOT_ON_SERVER : CONTACT_NOT_VISIBLE;
  const [notFound, setNotFound] = useState(false);

  const [reference, setReference] = useState('');
  const [searching, setSearching] = useState(false);
  /**
   * ⛔ A REF, NOT THE `searching` STATE, IS WHAT BOUNDS THE VENDOR CALLS.
   *
   * State is the wrong instrument here and the first version used it. React flushes a state update
   * between TASKS, so `if (searching) return` holds for a human — two real clicks are two tasks —
   * and fails for anything that reaches the handler twice within one: a synthetic double-fire, a
   * keyboard Enter racing the button's click, a future caller invoking `search()` directly. Every
   * one of those is an extra call to a CLIENT'S vendor against their rate ceiling (D31).
   *
   * ⚠️ AND IT WAS UNPROVABLE THE OTHER WAY. On staging 2026-09-20 three presses produced three
   * POSTs, which is equally consistent with the guard failing and with each lookup finishing
   * before the next press — the requests are fast. Two attempts to observe the busy state mid
   * flight froze the renderer. A ref removes the question instead of answering it: it is set
   * synchronously, in the same tick, before any await.
   *
   * ⛔ IT HOLDS THE CONTACT ID, NOT A BOOLEAN — audit pass 3 of the navigation fix. A plain
   * boolean is shared across the customers this route renders in place, so an agent who opened
   * customer B while A's lookup was still running found their FIRST press silently doing nothing,
   * until a request about someone else came back. A silent no-op on the one control this page
   * exists for is the failure the backend's own manual-press branch refuses to ship. Keyed, the
   * bound still holds exactly where it must — a second press for the SAME customer in the same
   * tick — and A's `finally` no longer releases a claim B has taken.
   */
  const inFlight = useRef<number | null>(null);
  /**
   * ⛔ WHICH CUSTOMER THE PAGE IS SHOWING RIGHT NOW — not the one the in-flight request asked about.
   *
   * This route re-renders IN PLACE when the id changes (records page → records page), so a lookup
   * started for customer A is still running when B appears, and its `setLiveResults`/`setRecords`
   * would land under B's name. `load()` clears the old answers on entry; the outstanding response
   * arrives AFTER that and puts A's records back. It is the same defect the clearing above was
   * written to prevent, entered through the other door, and a closure over `contactId` cannot see
   * it — the closure's own value is the stale one.
   */
  const shownContactId = useRef(contactId);
  // ⛔ IN AN EFFECT, not in the render body. Writing a ref while rendering mutates state React may
  // throw away, and the effect is early enough by construction: it runs at commit, and every
  // reader of this ref is a callback resolving after an awaited network round trip.
  useEffect(() => {
    shownContactId.current = contactId;
  }, [contactId]);
  const [liveResults, setLiveResults] = useState<CustomApiLookupResult[] | null>(null);
  /** The value the live results answer, for an older backend that does not echo `searchedFor`. */
  const [searchedValue, setSearchedValue] = useState<string | undefined>(undefined);
  const [searchError, setSearchError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!Number.isFinite(contactId) || contactId <= 0) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadFailed(false);
    setNotFound(false);
    setOptionsFailed(false);
    setOptionsNotOnServer(false);
    /*
      ⛔ A PREVIOUS CUSTOMER'S ANSWERS DO NOT SURVIVE A NAVIGATION. This route re-renders in place
      when the id changes (records page → records page), so without this the live results and the
      typed reference from customer A stay on screen under customer B's name. Audit pass 1.
    */
    setLiveResults(null);
    setSearchedValue(undefined);
    setReference('');
    setSearchError(null);

    /*
      ⛔ SETTLED, NOT ALL — the same rule the backend's own fan-out follows (SC3). These are three
      independent reads and one failing must not blank the other two. Audit pass 1 found
      `Promise.all` here, which meant an older deployment missing EITHER new route refused to open
      a customer that exists, and — worse — a records route that 404s while the contact loads fine
      fell through to the EMPTY state, telling an agent this customer has no records when the truth
      is that this deployment cannot answer. That is the precise false statement this page was
      written to avoid, and it was in the likeliest skew of all.
    */
    const [profile, stored, options] = await Promise.allSettled([
      contactService.getById(contactId),
      customApiLookupService.storedRecords(contactId),
      useHipaaModeStore.getState().hipaaMode
        ? Promise.resolve([])
        : customApiLookupService.lookupOptions('contact'),
    ]);

    if (profile.status === 'fulfilled') {
      setContact(profile.value);
    } else {
      logger.error('Failed to load the customer', profile.reason);
      setNotFound(true);
    }

    if (stored.status === 'fulfilled') {
      setRecords(stored.value);
    } else {
      // ⛔ NOT an empty list. `loadFailed` is what stops the empty state claiming something about
      // the customer that we did not learn.
      logger.error('Failed to load stored records', stored.reason);
      setRecords([]);
      setLoadFailed(true);
    }

    if (options.status === 'fulfilled') {
      setLookups(options.value);
    } else {
      // The reference box simply does not appear. An older backend has no options route, and a box
      // that cannot run is worse than no box.
      logger.error('Failed to load lookup options', options.reason);
      setLookups([]);
      const status = getErrorStatus(options.reason);
      if (status === 404 || status === 400) setOptionsNotOnServer(true);
      else setOptionsFailed(true);
    }

    setLoading(false);
  }, [contactId]);

  useEffect(() => {
    void load();
  }, [load]);

  /** The lookups that take a reference an agent types (D44). */
  const manualLookups = lookups.filter((lookup) => lookup.parameterSource === 'manual');
  /** D4: the box is named by what the admins called these values, never by a record kind. */
  const referenceBoxName =
    [...new Set(manualLookups.map((lookup) => referenceNameOf(lookup.referenceLabel)))].join(
      ' or '
    ) || DEFAULT_REFERENCE_NAME;

  /**
   * ⛔ EVERY lookup here keeps nothing, so this page can never fill — a configuration gap, not a
   * fact about the customer.
   *
   * ⚠️ `=== false`, NOT `!lookup.storesRecords`. An older backend does not send the field at all
   * (the frontend deploys on a push, the backend on a tag), and `undefined` there means "this
   * deployment cannot tell me", which must not be rendered as "your admin tagged nothing" —
   * that would state something false about a workspace's configuration on the strength of a skew.
   * ⚠️ `every` over a non-empty list only; the `lookups.length === 0` branch above owns the empty
   * case, and `[].every()` is true.
   */
  const keepsNothing =
    lookups.length > 0 && lookups.every((lookup) => lookup.storesRecords === false);

  const search = async () => {
    const value = reference.trim();
    if (hipaaMode || !value || manualLookups.length === 0) return;
    /**
     * ⛔ ONE IN FLIGHT AT A TIME. Audit pass 2: the original press was a `Button` with
     * `disabled={searching || !reference.trim()}`, and converting to the design-system
     * `SearchInput` silently dropped it — that component takes no `disabled` prop, so its
     * magnifier stays live while a lookup runs. Guarding in the handler means it holds however the
     * box is pressed: button, Enter key, or a future control.
     */
    if (inFlight.current === contactId) return;
    inFlight.current = contactId;
    setSearching(true);
    setSearchError(null);
    try {
      // ⛔ ONE call per manual lookup, and ONLY on this press. Every result comes back verified —
      // the backend runs D35 on a named record whichever door it arrives through.
      // ⛔ SETTLED (SC3): one vendor being unreachable must not lose the answers from the others.
      const answers = await Promise.allSettled(
        manualLookups.map((lookup) =>
          customApiLookupService.run({
            contactId,
            endpointId: lookup.endpointId,
            parameter: value,
          })
        )
      );
      // ⛔ PER CARD (2026-10-14): a lookup that threw is said on ITS card, in the same words the
      // panel uses, instead of one sentence for the whole box — and the others still show.
      // A 404 is about the CUSTOMER (or the deployment), not this lookup: said once, not per card.
      const notFound = answers.some(
        (answer) => answer.status === 'rejected' && getErrorStatus(answer.reason) === 404
      );
      const found = answers.flatMap((answer, index): CustomApiLookupResult[] => {
        if (answer.status === 'fulfilled') return answer.value;
        if (getErrorStatus(answer.reason) === 404) return [];
        const lookup = manualLookups[index];
        return [
          {
            endpointId: lookup.endpointId,
            label: lookup.label,
            connectionName: lookup.connectionName,
            resultShape: lookup.resultShape,
            referenceLabel: lookup.referenceLabel ?? null,
            status: 'failed',
            // No class: agents read the generic sentence. What went wrong stays for an admin's
            // Details (the card shows `reason` only to MANAGE_INTEGRATIONS).
            reason: failedRequestReason(answer.reason),
          },
        ];
      });
      // ⛔ A LATE ANSWER BELONGS TO THE CUSTOMER IT WAS ASKED ABOUT. If the agent has moved on to
      // another customer while this was in flight, these rows are a stranger's — drop them rather
      // than paint them under the name now on screen.
      if (shownContactId.current !== contactId) return;
      setSearchedValue(value);
      setLiveResults(found);
      if (notFound) setSearchError(pressNotFoundText);
      // A live answer is also stored by the backend, so the list below can now include it.
      const stored = await customApiLookupService.storedRecords(contactId);
      if (shownContactId.current !== contactId) return;
      setRecords(stored);
    } catch (error) {
      logger.error('Record lookup failed', error);
      if (shownContactId.current !== contactId) return;
      setSearchError('That lookup could not be completed. Try again, or check with an admin.');
    } finally {
      // ⛔ ONLY IF IT IS STILL OURS. Another customer's press may have taken the claim while this
      // was running; clearing it then would unbound THEIR lookup.
      if (inFlight.current === contactId) inFlight.current = null;
      setSearching(false);
    }
  };

  const refresh = async () => {
    if (hipaaMode) return;
    // Same bound as the box, and the same instrument: Refresh is a vendor call too.
    if (inFlight.current === contactId) return;
    inFlight.current = contactId;
    setSearching(true);
    setSearchError(null);
    try {
      // An explicit press, so a vendor call is exactly what the agent asked for.
      const answers = await customApiLookupService.run({ contactId });
      // Same bound as the box: a refresh that outlives the navigation is a stranger's answer here.
      if (shownContactId.current !== contactId) return;
      setSearchedValue(undefined);
      setLiveResults(answers);
      const stored = await customApiLookupService.storedRecords(contactId);
      if (shownContactId.current !== contactId) return;
      setRecords(stored);
    } catch (error) {
      logger.error('Refresh failed', error);
      if (shownContactId.current !== contactId) return;
      setSearchError(
        getErrorStatus(error) === 404
          ? pressNotFoundText
          : 'Could not refresh from the connected systems.'
      );
    } finally {
      // ⛔ ONLY IF IT IS STILL OURS. Another customer's press may have taken the claim while this
      // was running; clearing it then would unbound THEIR lookup.
      if (inFlight.current === contactId) inFlight.current = null;
      setSearching(false);
    }
  };

  const heading = contact?.displayName ?? (senderLabel(contact?.primaryEmail) || 'Customer');

  return (
    <>
      <div className="p-4 space-y-4 max-w-4xl">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-4 w-4 mr-1" aria-hidden />
            Back
          </Button>
        </div>

        {notFound ? (
          /*
            ⛔ ONE branch, and only the reachable one. Audit pass 6: this read
            `notFound || (loadFailed && !contact)`, but since pass 1 a failing CONTACT read sets
            `notFound` — so the second half could never be true and the message behind it was
            unreachable. A records read that fails while the customer loads is a different state
            entirely and is handled where the list would be, not here.
            ⚠️ And it says LINK, not "address": this page is keyed on a contact id in the URL, so
            "that address" described something the agent never typed.
          */
          <Card>
            <CardContent className="py-8 text-center space-y-2">
              <p className="text-sm font-medium">This customer could not be opened.</p>
              <p className="text-[12px] text-muted-foreground">
                That link does not name a customer in this workspace.
              </p>
            </CardContent>
          </Card>
        ) : (
          <>
            <div>
              <h1 className="font-display text-xl font-semibold">{heading}</h1>
              {contact?.primaryEmail && contact.displayName && (
                <p className="font-mono text-[12px] text-muted-foreground">
                  {emailLabel(contact.primaryEmail)}
                </p>
              )}
            </div>

            {/*
              D44: THE REFERENCE BOX IS VISIBLE WITHOUT PRESSING ANYTHING FIRST. It is the whole
              point of the page — "check an order id" was previously a card that only appeared
              inside a panel after a different press.
            */}
            {optionsNotOnServer && (
              <p className="text-[12px] text-muted-foreground">{LOOKUPS_NOT_ON_SERVER}</p>
            )}

            {hipaaMode && (
              <HipaaOffNote what="Custom APIs" detail="Records already held stay readable below." />
            )}
            {!hipaaMode && manualLookups.length > 0 && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Check a reference</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {/*
                    ⚠️ A VISIBLE LABEL, not a placeholder alone. `SearchInput` takes no `aria-label`
                    and renders a bare `<input>`, so a placeholder would be this control's only
                    name — and a placeholder disappears the moment an agent starts typing. The one
                    control this page exists for should not be the unlabelled one.
                  */}
                  <Label htmlFor="ca6-reference">{referenceBoxName}</Label>
                  <SearchInput
                    value={reference}
                    onChange={setReference}
                    placeholder={referenceBoxName}
                    showSearchButton
                    onSearch={() => void search()}
                  />
                  {/*
                    ⛔ NO PROMISE HERE. This said "Every answer is checked against this customer
                    before it is shown", and on staging 2026-09-20 it sat directly above an answer
                    reading "this integration cannot verify ownership" — a caption asserting a
                    check the lookup cannot run. Whether ownership CAN be verified is per-lookup
                    configuration (D35: it needs a source lookup listing the customer's own
                    records), so the honest place for that claim is the verdict on each card, which
                    already carries it. Six audit passes missed this because jsdom never rendered
                    an unverifiable result next to the caption.
                  */}
                  <p className="text-[11px] text-muted-foreground">
                    Checked against{' '}
                    {/* Each connection once, in first-seen order: two lookups on one system
                        named it twice (staging, 2026-10-14). */}
                    {[...new Set(manualLookups.map((lookup) => lookup.connectionName))].join(', ')}.
                    Each answer says what we could confirm about it.
                  </p>
                </CardContent>
              </Card>
            )}

            {searchError && <p className="text-[12px] text-destructive">{searchError}</p>}

            <div role="status" aria-live="polite" className="space-y-2">
              {liveResults?.map((result) => (
                <LiveResult
                  key={`${result.endpointId}-${result.label}`}
                  result={result}
                  typedValue={searchedValue}
                />
              ))}
            </div>

            <Card>
              <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">Records we already hold</CardTitle>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void refresh()}
                  disabled={searching || hipaaMode}
                >
                  <RefreshCw className="h-3 w-3 mr-1" aria-hidden />
                  {/*
                    ⚠️ NEUTRAL WHILE BUSY (audit pass 4). One `searching` flag covers the reference
                    box and this button, so checking a reference used to make THIS control announce
                    "Refreshing…" while no refresh was happening.
                  */}
                  {searching ? 'Working…' : 'Refresh from source'}
                </Button>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <p className="text-[12px] text-muted-foreground">Loading…</p>
                ) : loadFailed ? (
                  /*
                    ⛔ THE RECORDS READ FAILED, and that is NOT "this customer has no records".
                    Audit pass 1: the contact loads from a different route, so the likeliest skew of
                    all — an older backend with no records route — left the customer's name on
                    screen above an EMPTY table, which an agent reads as fact about the customer.
                    Say what actually happened, and offer the retry.
                  */
                  <Alert variant="warning">
                    <div className="space-y-2">
                      <p className="text-sm">
                        We could not read this customer&rsquo;s records just now, so this list is
                        not their record of account.
                      </p>
                      <Button variant="outline" size="sm" onClick={() => void load()}>
                        Try again
                      </Button>
                    </div>
                  </Alert>
                ) : (
                  <>
                    <DataTable<CustomApiStoredRecord>
                      rows={records}
                      rowKey={(record) => record.id}
                      columns={recordColumns}
                      pagination={{ mode: 'client', pageSize: 25 }}
                      /*
                        ⛔ THE EMPTY STATE IS THE COMMONEST STATE ON DAY ONE, not an edge case: a
                        record exists here only once a lookup has fetched it, so a customer nobody
                        has looked up yet has nothing. It must SAY so and offer the way forward
                        rather than render a blank panel that reads like a broken page.
                      */
                      empty={{
                        message: optionsNotOnServer
                          ? 'No records held for this customer yet.'
                          : optionsFailed
                            ? 'No records held for this customer yet. We could not check which lookups are available just now.'
                            : lookups.length === 0
                              ? 'No records held for this customer yet. No connected system is set up for this workspace yet.'
                              : keepsNothing
                                ? /*
                                  🔴 THE STATE THAT READS AS A BROKEN FEATURE. A record is kept only
                                  once an admin tags which field identifies it, so a workspace that
                                  connected an integration correctly and tagged nothing shows EVERY
                                  customer an empty page, for ever, with no press that can change
                                  it. On 2026-09-20 that cost three wrong reports of the feature
                                  being inert — mine. The page can say it only because the option
                                  now carries `storesRecords`; an older backend omits it, which
                                  leaves `keepsNothing` false and this sentence unsaid rather than
                                  asserted on a guess.
                                  ⚠️ SCOPED TO THIS PAGE'S LOOKUPS, audit pass 2. The options read
                                  is per-SURFACE, so an endpoint whose surface is `thread` only is
                                  not in this list — it can still tag an identifier and file a
                                  record that lands here later. "Nothing is ever kept for this
                                  customer" would therefore be false; what is true, and what the
                                  agent needs, is that nothing THEY can press here will fill it.
                                */
                                  'Nothing here keeps a record, so refreshing will not fill this list. No lookup available on this page has a field tagged “The number the customer quotes”, so an answer has no number to be filed under. An admin can tag one where the integration’s fields are set up.'
                                : 'No records held for this customer yet. Check a reference above, or refresh from the connected systems.',
                      }}
                    />
                    {records.length > 0 && (
                      /*
                        ⚠️ DATED, NOT ASSERTED. These are what the vendor said when we FETCHED them,
                        and no ownership check is running now — so the page says so and claims
                        nothing about them being current.
                      */
                      <p className="text-[11px] text-muted-foreground pt-2">
                        Held from earlier lookups, newest first — what each system said when we
                        fetched it, not a live position. Refresh re-runs the lookups available on
                        this page.
                      </p>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </>
  );
};
