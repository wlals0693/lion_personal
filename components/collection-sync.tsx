'use client';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { CollectionSync } from '@/lib/collection-sync';
import { collectionTransport } from '@/lib/cloud-collections';
const Context = createContext<CollectionSync | null>(null);
export function CollectionSyncProvider({
  owner,
  children,
}: {
  owner: string | null;
  children: ReactNode;
}) {
  const [sync, setSync] = useState<CollectionSync | null>(null);
  useEffect(() => {
    if (!owner) return;
    const next = new CollectionSync(owner, collectionTransport, {
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
      removeItem: (key) => localStorage.removeItem(key),
    });
    setSync(next);
    void next.load();
    return () => next.close();
  }, [owner]);
  return <Context.Provider value={sync}>{children}</Context.Provider>;
}
const empty = { rows: [], revision: 0, busy: false, loaded: false, error: '', pending: false };
const subscribe = () => () => {};
const snapshot = () => empty;
export function useCloudCollections() {
  const sync = useContext(Context);
  const value = useSyncExternalStore(
    sync?.subscribe || subscribe,
    sync?.snapshot || snapshot,
    sync?.snapshot || snapshot,
  );
  return { sync, ...value };
}
