import { parseCollections, type CollectionEntry } from './collections';
export type CollectionSnapshot = { revision: number; rows: CollectionEntry[] };
export type CollectionTransport = {
  load(owner: string): Promise<CollectionSnapshot>;
  save(owner: string, revision: number, rows: CollectionEntry[]): Promise<number>;
};
export const collectionPendingKey = (owner: string) =>
  'stylai-collection-pending:v1:' + encodeURIComponent(owner);
export class CollectionSync {
  private active = true;
  private running = false;
  private listeners = new Set<() => void>();
  private pending: CollectionSnapshot | null = null;
  private journalKey: string | null = null;
  value = {
    rows: [] as CollectionEntry[],
    revision: 0,
    busy: true,
    loaded: false,
    error: '',
    pending: false,
  };
  constructor(
    readonly owner: string,
    private transport: CollectionTransport,
    private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  ) {}
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.value;
  private emit(p: Partial<typeof this.value>) {
    if (!this.active) return;
    this.value = { ...this.value, ...p };
    for (const fn of this.listeners) fn();
  }
  close() {
    this.active = false;
  }
  async load() {
    if (this.running || !this.active) return;
    this.running = true;
    this.emit({ busy: true, error: '' });
    try {
      const raw = this.storage.getItem(collectionPendingKey(this.owner));
      if (raw) {
        const p = JSON.parse(raw);
        const rows = parseCollections(JSON.stringify({ version: 1, rows: p.rows }));
        if (!Number.isSafeInteger(p.revision) || p.revision < 0) throw Error();
        this.pending = { revision: p.revision, rows };
      }
      const next = await this.transport.load(this.owner);
      if (!this.active) return;
      this.emit({
        ...next,
        loaded: true,
        pending: !!this.pending,
        error: this.pending
          ? '완료를 확인하지 못한 변경이 남아 있어요. 다시 저장하거나 서버 버전을 유지해주세요.'
          : '',
      });
    } catch {
      this.emit({ error: '컬렉션을 불러오지 못했어요. 기존 브라우저 내용은 그대로 남아 있어요.' });
    } finally {
      this.running = false;
      this.emit({ busy: false });
    }
  }
  async write(rows: CollectionEntry[]) {
    if (!this.active || this.running || !this.value.loaded || this.pending)
      throw Error('연결 상태와 남은 변경을 먼저 확인해주세요.');
    const clean = parseCollections(JSON.stringify({ version: 1, rows }));
    const pending = { revision: this.value.revision, rows: clean };
    // Durable intent precedes cloud mutation. Never overwrite an unresolved intent.
    try {
      if (this.storage.getItem(collectionPendingKey(this.owner))) throw Error();
      // Immutable intent journal protects even competing tabs / interrupted pointer writes.
      this.journalKey = collectionPendingKey(this.owner) + ':intent:' + crypto.randomUUID();
      this.storage.setItem(this.journalKey, JSON.stringify(pending));
      this.storage.setItem(collectionPendingKey(this.owner), JSON.stringify(pending));
    } catch {
      throw Error('브라우저에 복구 내용을 보관하지 못해 서버 저장을 시작하지 않았어요.');
    }
    this.pending = pending;
    this.emit({ pending: true });
    await this.retry();
  }
  async retry() {
    if (!this.active || this.running || !this.pending) return;
    const pending = this.pending;
    this.running = true;
    this.emit({ busy: true, error: '' });
    try {
      const revision = await this.transport.save(this.owner, pending.revision, pending.rows);
      if (!this.active) return;
      const currentRaw = this.storage.getItem(collectionPendingKey(this.owner));
      const current = currentRaw ? JSON.parse(currentRaw) : null;
      if (
        current?.revision === pending.revision &&
        JSON.stringify(parseCollections(JSON.stringify({ version: 1, rows: current.rows }))) ===
          JSON.stringify(pending.rows)
      )
        this.storage.removeItem(collectionPendingKey(this.owner));
      if (this.journalKey) this.storage.removeItem(this.journalKey);
      this.journalKey = null;
      this.pending = null;
      this.emit({ rows: pending.rows, revision, pending: false, loaded: true });
    } catch (e) {
      this.emit({
        error:
          (e as Error).message === 'COLLECTION_CONFLICT'
            ? '다른 세션의 변경이 있어 저장하지 않았어요. 복구 사본을 남기고 서버 버전을 확인해주세요.'
            : '서버 저장 완료를 확인하지 못했어요. 변경은 복구용으로만 보관했으며 저장된 컬렉션으로 표시하지 않아요.',
      });
    } finally {
      this.running = false;
      this.emit({ busy: false });
    }
  }
  async keepServer() {
    if (this.running || !this.active) return;
    try {
      if (this.pending) {
        // Unique backup key, preserve prior intent before clearing active pending.
        const key = collectionPendingKey(this.owner) + ':recovery:' + crypto.randomUUID();
        this.storage.setItem(key, JSON.stringify(this.pending));
        const raw = this.storage.getItem(collectionPendingKey(this.owner));
        const current = raw ? JSON.parse(raw) : null;
        if (
          current?.revision === this.pending.revision &&
          JSON.stringify(parseCollections(JSON.stringify({ version: 1, rows: current.rows }))) ===
            JSON.stringify(this.pending.rows)
        )
          this.storage.removeItem(collectionPendingKey(this.owner));
        this.pending = null;
        this.emit({ pending: false });
      }
    } catch {
      this.emit({ error: '복구 사본을 보관하지 못해 기존 변경을 유지했어요.' });
      return;
    }
    await this.load();
  }
}
