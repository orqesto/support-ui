import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Languages } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Toggle } from '@/components/ui/Toggle';
import { toast } from '@/lib/toast';
import {
  offlineTranslationSettings,
  type OfflineTranslationInput,
  type OfflineTranslationSettings,
} from '@/services/offlineTranslation.settings';

const KEY = ['platform', 'settings', 'offline-translation'] as const;

const Settings = ({ settings }: { settings: OfflineTranslationSettings }) => {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: offlineTranslationSettings.update,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (error: unknown) => toast.failure('save the offline translator', error),
  });
  const [enabled, setEnabled] = useState<boolean | undefined>(undefined);
  const [memory, setMemory] = useState<string | undefined>(undefined);
  const { minMemoryMb: min, maxMemoryMb: max, languages } = settings;
  const typed = Number(memory?.trim());
  const bad =
    memory !== undefined &&
    !(memory.trim() !== '' && Number.isInteger(typed) && typed >= min && typed <= max);
  const isOn = enabled ?? settings.enabled;
  const changed: OfflineTranslationInput = {};
  if (isOn !== settings.enabled) changed.enabled = isOn;
  if (memory !== undefined && !bad && typed !== settings.memoryMb) changed.memoryMb = typed;
  const installed = languages.length > 0;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        When the AI declines to translate a text, agents can still read it in English: a small
        translator on this server makes a simple translation, marked as such. It is never sent to a
        customer and can get a meaning wrong.
      </p>
      <p className="text-sm">
        {installed
          ? `Languages on this server: ${languages.join(', ').toUpperCase()} to English.`
          : 'This server has no language files, so it cannot translate.'}
      </p>
      <Toggle
        checked={isOn}
        onChange={setEnabled}
        // Without files it can only be switched off.
        disabled={!installed && !isOn}
        label={isOn ? 'On' : 'Off'}
        ariaLabel="Offline translation"
      />
      <div className="space-y-1">
        <Input
          type="number"
          label="Memory limit (MB)"
          min={min}
          max={max}
          step={1}
          value={memory ?? String(settings.memoryMb)}
          error={bad ? `Enter a whole number from ${min} to ${max}.` : undefined}
          onChange={(event) => setMemory(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          It starts only when needed and this much is free, stops when idle, and is stopped if it
          grows over the limit.
        </p>
      </div>
      <Button
        disabled={save.isPending || bad || Object.keys(changed).length === 0}
        onClick={() => save.mutate(changed)}
      >
        Save
      </Button>
    </div>
  );
};

/** Platform Defaults → Offline translation (off by default). */
export const OfflineTranslationCard = () => {
  const query = useQuery({
    queryKey: KEY,
    queryFn: offlineTranslationSettings.get,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  return (
    <Card data-config-card="Offline translation">
      <CardHeader>
        <CardTitle className="flex gap-2 items-center text-xl">
          <Languages className="w-5 h-5" />
          Offline translation
        </CardTitle>
      </CardHeader>
      <CardContent>
        {query.data ? (
          <Settings settings={query.data} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {query.isError
              ? 'This setting could not be loaded. An older server does not have it yet.'
              : 'Loading…'}
          </p>
        )}
      </CardContent>
    </Card>
  );
};
