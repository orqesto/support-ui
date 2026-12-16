import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { useBackendVersion } from '@/hooks/useBackendVersion';
import { useStaleBundle, type BundleFreshness } from '@/hooks/useStaleBundle';

// The dot says whether this tab still runs the deployed FE bundle (useStaleBundle: the entry
// script it loaded against the one a fresh /index.html names). It does NOT compare the FE and BE
// version numbers: the two repos bump their own counters (FE 1.1.x next to BE 1.2.x is a normal
// pair), so a gap between them says nothing about this bundle. The popover lists both versions.
const dotColor: Record<BundleFreshness, string> = {
  current: 'bg-success',
  stale: 'bg-warning',
  checking: 'bg-muted-foreground/40',
  unknown: 'bg-muted-foreground/40',
};

const statusLabel: Record<BundleFreshness, string> = {
  current: 'App up to date',
  stale: 'A newer version of the app is deployed — hard refresh to load it',
  checking: 'Checking…',
  unknown: 'Could not check for a newer app version',
};

export const VersionStatus = () => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const beVersion = useBackendVersion();

  const feVersion = String(__APP_VERSION__);
  const feSha = String(__GIT_SHA__);
  const feBuildTime = String(__BUILD_TIME__);
  const be = beVersion.data;
  const status = useStaleBundle();

  // Portal escapes the sidebar's overflow-hidden, but then we need fixed
  // coords keyed off the trigger's bounding rect. Popover drops down from
  // the button — chip lives in the top header bar now, so up-and-right
  // would clip above the viewport.
  useEffect(() => {
    if (!open || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    setPos({
      left: rect.left,
      top: rect.bottom + 6,
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (popRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  return (
    <div className="relative inline-block">
      <Button
        ref={buttonRef}
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen((val) => !val)}
        title={`${statusLabel[status]} · click for details`}
        className="gap-1.5 px-1.5 py-1 h-auto rounded text-[10px] text-muted-foreground/60 hover:text-muted-foreground hover:bg-accent"
      >
        <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${dotColor[status]}`} aria-hidden />
        <span className="font-mono">v{be?.version ?? feVersion}</span>
      </Button>
      {open && pos && createPortal(
        <div
          ref={popRef}
          role="dialog"
          aria-label="Version details"
          style={{ left: pos.left, top: pos.top }}
          className="fixed z-50 w-[220px] rounded-md border border-border bg-background shadow-lg p-3 text-[11px]"
        >
          <div className="flex items-center gap-2 mb-2 pb-2 border-b border-border">
            <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${dotColor[status]}`} aria-hidden />
            <span className="text-foreground font-medium">{statusLabel[status]}</span>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-muted-foreground">
            <dt>Backend</dt>
            <dd className="font-mono text-foreground">
              {be ? `v${be.version}` : '—'}
              {be?.gitSha && be.gitSha !== 'dev' && ` · ${be.gitSha.slice(0, 7)}`}
            </dd>
            <dt>Frontend</dt>
            <dd className="font-mono text-foreground">
              v{feVersion}
              {feSha !== 'dev' && ` · ${feSha.slice(0, 7)}`}
            </dd>
            {be?.buildTime && be.buildTime !== 'unknown' && (
              <>
                <dt>BE built</dt>
                <dd className="text-foreground/70">{be.buildTime}</dd>
              </>
            )}
            {feBuildTime !== 'unknown' && (
              <>
                <dt>FE built</dt>
                <dd className="text-foreground/70">{feBuildTime}</dd>
              </>
            )}
          </dl>
        </div>,
        document.body
      )}
    </div>
  );
};
