'use client';
import {clearLastOutfit} from '@/lib/last-outfit';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { WardrobeState } from '@/lib/types';
import type { AnalysisSession } from '@/lib/analysis-session';
import { initialState } from '@/lib/seed';
import { wardrobeRepository } from '@/lib/repository';
import { supabase, supabaseConfigured } from '@/lib/supabase-client';
import {
  loadCloudWardrobe,
  renewCloudPhotoUrls,
  prepareCloudImages,
  readCloudCache,
  writeCloudCache,
  saveCloudWardrobe,
  emptyCloudState,
} from '@/lib/cloud-wardrobe';
interface Store {
  state: WardrobeState;
  analysisSession: AnalysisSession;
  ready: boolean;
  error: string;
  update: (transform: (state: WardrobeState) => WardrobeState) => boolean;
  notify: (message: string) => void;
  reset: () => void;
  cloudUser: string | null;
  cloudStatus: 'local' | 'loading' | 'saving' | 'saved' | 'error';
  cloudError: string;
  loginCloud: (email: string, password: string, signup: boolean) => Promise<boolean>;
  logout: () => Promise<void>;
  retryCloud: () => void;
  importLocal: () => Promise<void>;
  reloadCloud: () => Promise<void>;
}
const Context = createContext<Store | null>(null);
export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<WardrobeState>(initialState);
  const current = useRef(state);
  const [analysisSession, setAnalysisSession] = useState<AnalysisSession>(() => ({}));
  function clearAnalysisSession() {
    clearLastOutfit(owner.current);
    delete analysisSession.outfit;
    delete analysisSession.outfitRequest;
    delete analysisSession.purchase;
    setAnalysisSession({});
  }
  const [ready, setReady] = useState(false),
    [error, setError] = useState(''),
    [toast, setToast] = useState('');
  const [cloudUser, setCloudUser] = useState<string | null>(null),
    [cloudStatus, setCloudStatus] = useState<Store['cloudStatus']>('local'),
    [cloudError, setCloudError] = useState('');
  const owner = useRef<string | null>(null),
    revision = useRef(0),
    loaded = useRef(false),
    generation = useRef(0);
  const pending = useRef<WardrobeState | null>(null),
    running = useRef(false),
    change = useRef(0);
  const loading = useRef<string | null>(null);
  function display(next: WardrobeState) {
    current.current = next;
    setState(next);
  }
  async function loadAccount(userId: string) {
    if (owner.current === userId && (loaded.current || loading.current === userId)) return;
    loading.current = userId;
    const token = ++generation.current;
    if (owner.current !== userId) clearAnalysisSession();
    owner.current = userId;
    setCloudUser(userId);
    loaded.current = false;
    setCloudStatus('loading');
    setReady(false);
    setError('');
    setCloudError('');
    pending.current = null;
    display(emptyCloudState());
    try {
      const cached = await readCloudCache(userId);
      if (token !== generation.current || owner.current !== userId) return;
      const result = cached?.pending
        ? cached
        : await loadCloudWardrobe(
            userId,
            () => token === generation.current && owner.current === userId,
          );
      if (token !== generation.current) return;
      revision.current = result.revision;
      // A pending browser cache is recovery material, never proof of a complete server load.
      loaded.current = !result.pending;
      display(result.state);
      setCloudStatus(result.pending ? 'error' : 'saved');
      if (result.pending) {
        pending.current = result.state;
        setCloudError('미완료 변경을 복구용으로 보관했어요. 서버 옷장 다시 불러오기를 선택한 뒤 수정해주세요.');
      } else await writeCloudCache(userId, result);
    } catch (e) {
      if (token === generation.current) {
        setError((e as Error).message);
        setCloudError((e as Error).message);
        setCloudStatus('error');
      }
    } finally {
      if (token === generation.current) {
        loading.current = null;
        setReady(true);
      }
    }
  }
  useEffect(() => {
    let alive = true;
    let authEpoch = 0;
    const local = () => {
      if (!alive) return;
      try {
        display(wardrobeRepository.load());
      } catch (e) {
        setError((e as Error).message);
      }
      setReady(true);
    };
    if (!supabaseConfigured()) {
      local();
      return;
    }
    const c = supabase();
    const {
      data: { subscription },
    } = c.auth.onAuthStateChange((event, session) => {
      if (!alive) return;
      const eventEpoch = ++authEpoch;
      if (session) {
        setTimeout(() => {
          if (alive && eventEpoch === authEpoch) void loadAccount(session.user.id);
        }, 0);
      } else if (event === 'INITIAL_SESSION') {
        local();
      } else if (event === 'SIGNED_OUT') {
        clearAnalysisSession();
        generation.current++;
        owner.current = null;
        loaded.current = false;
        pending.current = null;
        setCloudUser(null);
        setCloudStatus('local');
        setCloudError('');
        setError('');
        try {
          display({ ...wardrobeRepository.load(), loggedIn: false });
        } catch {
          display(initialState());
        }
        setReady(true);
      }
    });
    void c.auth.getSession().then(({ data, error }) => {
      if (!alive || authEpoch !== 0) return;
      if (error) {
        setCloudError('로그인 상태를 확인하지 못했어요.');
        local();
      } else if (data.session) void loadAccount(data.session.user.id);
      else local();
    });
    return () => {
      alive = false;
      generation.current++;
      loading.current = null;
      subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (!cloudUser) return;
    let alive = true, busy = false, renewedAt = Date.now();
    async function renew() {
      if (!alive || busy || document.hidden || Date.now()-renewedAt < 40*60_000 || !loaded.current || running.current || pending.current) return;
      const userId = cloudUser!, token = generation.current;
      busy = true;
      try {
        const urls = await renewCloudPhotoUrls(userId,current.current.garments);
        if (!alive || owner.current !== userId || generation.current !== token || running.current || pending.current) return;
        display({...current.current, garments:current.current.garments.map(g => {
          const image = g.cloudImage && urls.get(g.cloudImage.path);
          return image ? {...g,image} : g;
        })});
        renewedAt = Date.now();
      } catch { /* Keep existing data; retry on the next visible timer/focus. */ }
      finally { busy = false; }
    }
    const timer = setInterval(() => { void renew(); },60_000);
    const focus = () => { void renew(); };
    window.addEventListener('focus',focus);
    document.addEventListener('visibilitychange',focus);
    return () => { alive=false; clearInterval(timer); window.removeEventListener('focus',focus); document.removeEventListener('visibilitychange',focus); };
  },[cloudUser]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (pending.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  async function flush() {
    if (running.current || !owner.current || !loaded.current) return;
    running.current = true;
    const userId = owner.current;
    const token = generation.current;
    try {
      while (pending.current && owner.current === userId && token === generation.current) {
        const next = pending.current;
        const sequence = change.current;
        setCloudStatus('saving');
        setCloudError('');
        await writeCloudCache(userId, { state: next, revision: revision.current, pending: true });
        if (owner.current !== userId || token !== generation.current) return;
        const prepared = await prepareCloudImages(userId, next);
        if (owner.current !== userId || token !== generation.current) return;
        const latest = pending.current!;
        pending.current = {
          ...latest,
          garments: latest.garments.map((g) => {
            const old = next.garments.find((v) => v.id === g.id);
            const upload = prepared.garments.find((v) => v.id === g.id);
            return old && upload && upload !== old && old.image === g.image
              ? { ...g, image: upload.image, cloudImage: upload.cloudImage }
              : g;
          }),
        };
        await writeCloudCache(userId, {
          state: pending.current,
          revision: revision.current,
          pending: true,
        });
        if (owner.current !== userId || token !== generation.current) return;
        const savedRevision = await saveCloudWardrobe(prepared, revision.current);
        if (owner.current !== userId || token !== generation.current) return;
        revision.current = savedRevision;
        if (change.current === sequence) {
          pending.current = null;
          display(prepared);
          await writeCloudCache(userId, {
            state: prepared,
            revision: savedRevision,
            pending: false,
          });
          if (owner.current !== userId || token !== generation.current) return;
          setCloudStatus('saved');
        } else {
          display(pending.current);
        }
      }
    } catch (e) {
      if (owner.current === userId && token === generation.current) {
        if (pending.current)
          await writeCloudCache(userId, {
            state: pending.current,
            revision: revision.current,
            pending: true,
          }).catch(() => {});
        if (owner.current !== userId || token !== generation.current) return;
        setCloudStatus('error');
        setCloudError((e as Error).message);
      }
    } finally {
      running.current = false;
      // An account switch can queue a new owner's change while this old save is in flight.
      // Resume that generation only; never silently retry an error in the same generation.
      if (token !== generation.current && pending.current && owner.current && loaded.current)
        void flush();
    }
  }
  function update(transform: (s: WardrobeState) => WardrobeState) {
    if (owner.current && !loaded.current) {
      setToast('서버 옷장을 불러온 뒤 수정해주세요.');
      return false;
    }
    const next = transform(current.current);
    if (next.garments !== current.current.garments)
      next.evaluatedOutfits = (next.evaluatedOutfits || []).filter((o) =>
        o.itemIds.every((id) => {
          const before = current.current.garments.find((g) => g.id === id);
          const after = next.garments.find((g) => g.id === id);
          return (
            before && after && !after.excluded && JSON.stringify(before) === JSON.stringify(after)
          );
        }),
      );
    if (owner.current) {
      change.current++;
      pending.current = next;
      display(next);
      setCloudStatus('saving');
      void flush();
      return true;
    }
    try {
      wardrobeRepository.save(next);
      display(next);
      return true;
    } catch (e) {
      setToast((e as Error).message);
      return false;
    }
  }
  async function loginCloud(email: string, password: string, signup: boolean) {
    const c = supabase();
    const result = signup
      ? await c.auth.signUp({ email, password })
      : await c.auth.signInWithPassword({ email, password });
    if (result.error)
      throw new Error(
        signup
          ? '가입하지 못했어요. 이메일·비밀번호 조건을 확인해주세요.'
          : '로그인하지 못했어요. 이메일 인증과 비밀번호를 확인해주세요.',
      );
    if (!result.data.session) return false;
    await loadAccount(result.data.session.user.id);
    return true;
  }
  async function logout() {
    if (owner.current) {
      if (pending.current || running.current)
        throw new Error('저장이 끝나지 않았어요. 저장을 완료한 뒤 로그아웃해주세요.');
      const { error } = await supabase().auth.signOut({ scope: 'local' });
      if (error) throw new Error('로그아웃하지 못했어요.');
    } else if (update((s) => ({ ...s, loggedIn: false }))) clearAnalysisSession();
  }
  function retryCloud() {
    if (owner.current) {
      if (loaded.current) {
        void flush();
      } else void loadAccount(owner.current);
    }
  }
  async function reloadCloud() {
    if (!owner.current || running.current) return;
    const userId = owner.current;
    const token = generation.current;
    const isCurrent = () => owner.current === userId && token === generation.current;
    // Keep a separate recovery copy before explicitly choosing the remote version.
    if (pending.current)
      await writeCloudCache(userId + ':recovery', {
        state: pending.current,
        revision: revision.current,
        pending: true,
      });
    if (!isCurrent()) return;
    const remote = await loadCloudWardrobe(userId, isCurrent);
    if (!isCurrent()) return;
    await writeCloudCache(userId, remote);
    if (!isCurrent()) return;
    pending.current = null;
    loaded.current = false;
    await loadAccount(userId);
  }
  async function importLocal() {
    if (!owner.current || !loaded.current)
      throw new Error('실제 계정으로 로그인한 뒤 이전해주세요.');
    const local = wardrobeRepository.load();
    if (!local.garments.length) throw new Error('이전할 브라우저 옷장이 없어요.');
    const existing = new Set(current.current.garments.map((g) => g.id));
    const additions = local.garments.filter((g) => !existing.has(g.id));
    if (!additions.length) {
      setToast('이미 가져온 옷들이에요.');
      return;
    }
    update((s) => ({ ...s, garments: [...s.garments, ...additions], onboarded: true }));
  }
  function reset() {
    if (owner.current) {
      setToast('서버 옷장은 체험 초기화로 삭제하지 않아요.');
      return;
    }
    try {
      wardrobeRepository.clear();
      clearAnalysisSession();
      display(initialState());
      setError('');
      setToast('체험 데이터를 초기화했어요.');
    } catch {
      setToast('브라우저 저장 설정을 확인해주세요.');
    }
  }
  return (
    <Context.Provider
      value={{
        state,
        analysisSession,
        ready,
        error,
        update,
        notify: setToast,
        reset,
        cloudUser,
        cloudStatus,
        cloudError,
        loginCloud,
        logout,
        retryCloud,
        importLocal,
        reloadCloud,
      }}
    >
      {children}
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button onClick={() => setToast('')} aria-label="알림 닫기">
            ×
          </button>
        </div>
      )}
    </Context.Provider>
  );
}
export function useWardrobe() {
  const value = useContext(Context);
  if (!value) throw new Error('StoreProvider missing');
  return value;
}
