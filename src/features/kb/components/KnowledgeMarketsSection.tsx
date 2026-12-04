import { useEffect, useMemo, useState } from 'react';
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

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void Promise.all([knowledgeMarketsService.get(), messageComposeApi.getReceivedAddresses()])
      .then(([markets, received]) => {
        if (!live) return;
        setData(markets);
        const own = (received?.addresses ?? [])
          .filter((row) => row.likelyOurs || row.configured || row.declared)
          .map((row) => row.address.toLowerCase());
        setAddresses([...new Set([...own, ...Object.keys(markets.links)])]);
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
    return () => {
      live = false;
    };
  }, [enabled, refreshSignal]);

  const byKey = useMemo(
    () => new Map((data?.folders ?? []).map((folder) => [keyOf(folder), folder])),
    [data]
  );
  if (!enabled || !data) return error ? <p className="text-sm text-red-500">{error}</p> : null;
  if (data.folders.length === 0) return null;

  const refOf = (key: string): MarketFolderRef | null => {
    const folder = byKey.get(key);
    return folder ? { integrationId: folder.integrationId, folderId: folder.folderId } : null;
  };
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const nextLinks: Record<string, MarketFolderRef> = {};
      for (const [address, key] of Object.entries(links)) {
        const ref = refOf(key);
        if (ref) nextLinks[address] = ref;
      }
      const saved = await knowledgeMarketsService.save({
        links: nextLinks,
        defaultFolder: refOf(defaultKey),
      });
      setData(saved);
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
                  onChange={(next) => setLinks({ ...links, [address]: next })}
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
                onChange={setDefaultKey}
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
