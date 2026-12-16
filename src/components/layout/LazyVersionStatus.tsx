import { lazy, type ComponentType } from 'react';
import { importWithReload } from '@/lib/lazyWithReload';

const NoChip = () => null;

/**
 * The version chip in its own chunk: it (and its /index.html freshness check) is not needed to draw
 * the page, so it stays out of the main bundle every page loads first. A chunk that still fails
 * after the retry and the guarded reload (no sessionStorage, or another chunk reloaded the page a
 * moment ago) renders nothing: a missing chip must never blank the app through the root boundary.
 */
export const LazyVersionStatus = lazy<ComponentType>(() =>
  importWithReload(() => import('./VersionStatus'))
    .then((mod) => ({ default: mod.VersionStatus }))
    .catch(() => ({ default: NoChip }))
);
