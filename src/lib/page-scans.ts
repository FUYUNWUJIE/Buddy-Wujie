import { useEffect, useSyncExternalStore } from "react";
import * as api from "./api";
import type { SessionGroupClient, SessionGroupList, WbVariant } from "./types";

type Snapshot<T> = { data?: T; loading: boolean; error?: string };

// Keep only the latest successful result per scope, in this window's memory.
export function pageScan<T>(read: () => Promise<T>, ttl: number, revision = () => 0) {
  const listeners = new Set<() => void>();
  let state: Snapshot<T> = { loading: true };
  let expires = 0;
  let generation = -1;
  let pending: Promise<void> | undefined;

  function publish(next: Snapshot<T>) {
    state = next;
    listeners.forEach(listener => listener());
  }

  function load(force = false): Promise<void> {
    const version = revision();
    if (!force && generation === version) {
      if (pending) return pending;
      if (Date.now() < expires) return Promise.resolve();
    }
    generation = version;
    expires = 0;
    const task = Promise.resolve().then(read).then(
      data => {
        if (pending !== task) return;
        expires = Date.now() + ttl;
        publish({ data, loading: false });
      },
      cause => {
        if (pending === task) publish({ data: state.data, loading: false, error: api.asError(cause) });
      },
    ).finally(() => {
      if (pending === task) pending = undefined;
    });
    pending = task;
    publish({ data: state.data, loading: true });
    return task;
  }

  return {
    load,
    refresh: () => load(true),
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export function usePageScan<T>(scan: ReturnType<typeof pageScan<T>>) {
  const state = useSyncExternalStore(scan.subscribe, scan.snapshot);
  useEffect(() => { void scan.load(); }, [scan]);
  return state;
}

export const tokenScan = pageScan(() => api.getTokenStatistics(), 30_000);
const sessions = new Map<string, ReturnType<typeof pageScan<SessionGroupList>>>();
export function sessionScan(client: SessionGroupClient, scope?: WbVariant) {
  const key = client + ":" + (scope ?? "all");
  let scan = sessions.get(key);
  if (!scan) {
    scan = pageScan(() => api.listSessionGroups(client, scope), 15_000, () => api.sessionRevision);
    sessions.set(key, scan);
  }
  return scan;
}
