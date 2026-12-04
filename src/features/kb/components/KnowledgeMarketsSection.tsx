import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Select, type Option } from '@/components/ui/Select';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { useUiFlags } from '@/hooks/useUiFlags';
import { messageComposeApi } from '@/services/message/messageCompose.api';
import {
  type KnowledgeMarkets,
  type MarketFolderRef,
  knowledgeMarketsService,
} from '@/features/kb/services/knowledgeMarkets.service';

const keyOf = (ref: MarketFolderRef | null | undefined): string =>
  ref ? `${ref.integrationId}:${ref.folderId}` : '';

/**
 * "Help pages per address": a workspace that keeps one copy of its help pages per store links each
 * of its addresses to that store's folder, so an AI draft for mail on that address uses only those
 * pages. Any other address and chat use the default row.
 */
export const KnowledgeMarketsSection = ({ refreshSignal }: { refreshSignal?: number }) => {
  const { isSurfaceEnabled } = useUiFlags();
  const enabled = isSurfaceEnabled('ui.kb_market_folders');
  const [data, setData] = useState<KnowledgeMarkets | null>(null);
  const [addresses, setAddresses] = useState<string[]>([]);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [defaultKey, setDefaultKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addressesError, setAddressesError] = useState<string | null>(null);
  // Unsaved choices survive a reload (a KB change refreshes this section): only the counts and the
  // folder list are replaced then, never what the admin is in the middle of choosing.
  // A ref, read when the reload LANDS: a choice made while it is in flight is kept too.
  const dirty = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void knowledgeMarketsService
      .get()
      .then((markets) => {
        if (!live) return;
        setData(markets);
        setAddresses((current) => [...new Set([...current, ...Object.keys(markets.links)])]);
        if (dirty.current) return;
        setLinks(
          Object.fromEntries(
            Object.entries(markets.links).map(([address, ref]) => [address, keyOf(ref)])
          )
        );
        setDefaultKey(keyOf(markets.defaultFolder));
      })
      .catch((err: unknown) => {
        if (live) setError(getApiErrorMessage(err) ?? 'Could not load help pages per address.');
      });
    // The addresses are a separate read: when it fails, the linked addresses still show.
    void messageComposeApi
      .getReceivedAddresses()
      .then((received) => {
        if (!live) return;
        const own = (received?.addresses ?? [])
          .filter((row) => row.likelyOurs || row.configured || row.declared)
          .map((row) => row.address.toLowerCase());
        setAddresses((current) => [...new Set([...current, ...own])]);
        setAddressesError(null);
      })
      .catch((err: unknown) => {
        if (live)
          setAddressesError(
            getApiErrorMessage(err) ??
              'Could not load your addresses; only the linked ones are listed.'
          );
      });
    return () => {
      live = false;
    };
  }, [enabled, refreshSignal]);

  const byKey = useMemo(
    () => new Map((data?.folders ?? []).map((folder) => [keyOf(folder), folder])),
    [data]
  );
  if (!enabled || !data) return error ? <p className="text-sm text-red-500">{error}</p> : null;
  // No KB folder to choose and nothing linked: nothing to set up here.
  if (data.folders.length === 0 && Object.keys(data.links).length === 0) return null;

  const refOf = (key: string): MarketFolderRef | null => {
    const folder = byKey.get(key);
    return folder ? { integrationId: folder.integrationId, folderId: folder.folderId } : null;
  };
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const nextLinks: Record<string, MarketFolderRef> = {};
      const gone: string[] = [];
      for (const [address, key] of Object.entries(links)) {
        const ref = refOf(key);
        if (ref) nextLinks[address] = ref;
        else if (key) gone.push(address);
      }
      // A chosen folder left the knowledge base meanwhile: say so, never drop the choice silently.
      if (gone.length > 0 || (defaultKey && !refOf(defaultKey))) {
        setError(
          `A chosen folder is no longer in the knowledge base (${[...gone, ...(defaultKey && !refOf(defaultKey) ? ['default'] : [])].join(', ')}). Choose again.`
        );
        return;
      }
      const saved = await knowledgeMarketsService.save({
        links: nextLinks,
        defaultFolder: refOf(defaultKey),
      });
      setData(saved);
      dirty.current = false;
    } catch (err) {
      setError(
        getApiErrorMessage(err) ??
          'Could not save. Check that every chosen folder is still in the knowledge base.'
      );
    } finally {
      setSaving(false);
    }
  };
  const options = (none: string): Option[] => [
    { value: '', label: none },
    ...data.folders.map((folder) => ({
      value: keyOf(folder),
      label: `${folder.title ?? folder.folderId} (${folder.pages} pages)`,
    })),
  ];
  const anyLink = Object.values(links).some(Boolean);

  return (
    <section className="space-y-3" aria-labelledby="kb-markets-title">
      <h3 id="kb-markets-title" className="text-base font-semibold">
        Help pages per address
      </h3>
      <p className="text-sm text-muted-foreground">
        If you keep one copy of your help pages per store, choose which folder answers mail on each
        address. AI drafts then use only that folder's pages.
      </p>
      {data.unstampedPages > 0 && (
        <p className="text-sm text-amber-600">
          Waiting for the next sync: {data.unstampedPages} pages cannot be matched to a folder yet.
        </p>
      )}
      {data.unplacedPages > 0 && (
        <p className="text-sm text-amber-600">
          {data.unplacedPages} pages could not be placed in a folder on the last sync, so drafts for
          every address can use them. The next sync tries again.
        </p>
      )}
      {data.folders.length === 0 && (
        <p className="text-sm text-red-500">
          None of the linked folders is in the knowledge base any more. Add them back under
          Confluence, or remove the links.
        </p>
      )}
      {addressesError && <p className="text-sm text-amber-600">{addressesError}</p>}
      <table className="w-full text-sm">
        <tbody>
          {addresses.map((address) => (
            <tr key={address}>
              <td className="py-1 pr-4">
                {address}
                {data.brokenLinks.includes(address) && (
                  <span className="ml-2 text-red-500">Folder not in knowledge base</span>
                )}
              </td>
              <td className="py-1">
                <Select
                  aria-label={`Help pages for ${address}`}
                  size="sm"
                  options={options('(default)')}
                  value={links[address] ?? ''}
                  onChange={(next) => {
                    setLinks({ ...links, [address]: next });
                    dirty.current = true;
                  }}
                />
              </td>
            </tr>
          ))}
          <tr>
            <td className="py-1 pr-4">Any other address / chat</td>
            <td className="py-1">
              <Select
                aria-label="Default help pages"
                size="sm"
                options={options('All folders')}
                value={defaultKey}
                onChange={(next) => {
                  setDefaultKey(next);
                  dirty.current = true;
                }}
              />
            </td>
          </tr>
        </tbody>
      </table>
      {!anyLink && defaultKey && (
        <p className="text-sm text-muted-foreground">
          Takes effect once at least one address is linked.
        </p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
      <Button onClick={() => void save()} disabled={saving}>
        {saving ? 'Saving…' : 'Save'}
      </Button>
    </section>
  );
};
