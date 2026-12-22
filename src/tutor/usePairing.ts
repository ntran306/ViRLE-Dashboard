import { useEffect, useState, useSyncExternalStore } from 'react';
import { createLabApi } from '../data/labApi.ts';
import { tutorKeys } from './keyStore.ts';
import { createPairController, type PairController, type PairSnapshot } from './pairController.ts';
import type { Permission } from './pairState.ts';

/**
 * Chrome and Edge name the permission differently by version; other browsers don't have it. Reading never prompts.
 * It applies to the published https site only: the dev server is itself on this computer, so what the browser reports
 * there says nothing about whether the request is blocked.
 */
async function localNetworkPermission(): Promise<Permission> {
  if (window.location.protocol !== 'https:') return 'unknown';
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      return (await navigator.permissions.query({ name: name as PermissionName })).state;
    } catch { /* unknown name */ }
  }
  return 'unknown';
}

/** The laptop's pairing state while the page is open. Without a key it makes no request at all. */
export function usePairing(): PairSnapshot & Pick<PairController, 'open' | 'close'> {
  const [controller] = useState(() => createPairController({
    keys: tutorKeys,
    api: (key) => createLabApi(key),
    visible: () => document.visibilityState === 'visible',
    onVisibility: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
    permission: localNetworkPermission,
    now: () => Date.now(),
  }));
  useEffect(() => {
    controller.start();
    return () => controller.stop();
  }, [controller]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.get);
  return { ...snapshot, open: controller.open, close: controller.close };
}
