'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useWardrobe } from './store';
import { Auth, Onboarding } from './auth';
import { Shell } from './shell';
import { Home } from './home';
import { Wardrobe, GarmentEditor, GarmentDetail } from './wardrobe';
import { Outfits, OutfitDetail } from './outfits';
import { Purchase } from './purchase';
import { Collections } from './collections';
import { CollectionSyncProvider } from './collection-sync';
import { Records } from './records';
import { Insights } from './insights';
import { Profile } from './profile';
import { Empty, ErrorBox, Loading } from './ui';
const subscribeHydration = () => () => {};
export function Application() {
  // A parent store effect can finish before this streamed boundary hydrates.
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
  const { state, ready, error, reset, cloudUser, cloudStatus, cloudError, retryCloud, importLocal, logout, notify, reloadCloud } = useWardrobe();
  const path = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (
      !ready ||
      error
    )
      return;
    if (!state.loggedIn && path !== '/login') router.replace('/login');
    else if (state.loggedIn && !state.onboarded && path !== '/onboarding')
      router.replace('/onboarding');
    else if (state.loggedIn && state.onboarded && (path === '/login' || path === '/onboarding'))
      router.replace('/');
  }, [ready, error, state.loggedIn, state.onboarded, path, router]);
  if (!ready || !hydrated) return <Loading />;
  if (error)
    return (
      <main className="onboarding">
        <ErrorBox message={error} />
        <button className="button primary" onClick={cloudUser?retryCloud:reset}>{cloudUser?'서버 다시 불러오기':'체험 데이터 초기화'}</button>
        {cloudUser&&<button className="button secondary" onClick={()=>void logout().catch(e=>notify(e.message))}>로그아웃</button>}
      </main>
    );
  if (!state.loggedIn) return path === '/login' ? <Auth /> : <Loading />;
  if (!state.onboarded) return path === '/onboarding' ? <Onboarding /> : <Loading />;
  const segments = path.split('/').filter(Boolean);
  let screen;
  if (path === '/') screen = <Home />;
  else if (path === '/wardrobe') screen = <Wardrobe />;
  else if (path === '/wardrobe/new') screen = <GarmentEditor />;
  else if (segments[0] === 'wardrobe' && segments.length === 3 && segments[2] === 'edit')
    screen = <GarmentEditor key={segments[1]} id={segments[1]} />;
  else if (segments[0] === 'wardrobe' && segments.length === 2)
    screen = <GarmentDetail key={segments[1]} id={segments[1]} />;
  else if (path === '/outfits') screen = <Outfits />;
  else if (path === '/outfits/detail') screen = <OutfitDetail />;
  else if (path === '/purchase') screen = <Purchase />;
  else if (path === '/collections') screen = <Collections />;
  else if (path === '/records') screen = <Records />;
  else if (path === '/insights') screen = <Insights />;
  else if (path === '/profile') screen = <Profile />;
  else
    screen = (
      <Empty
        title="페이지를 찾을 수 없어요"
        description="주소를 확인하거나 HOME으로 돌아가주세요."
        href="/"
        label="HOME으로"
      />
    );
  return <Shell region={state.profile.region}>{cloudUser&&path!=='/'&&(path==='/profile'||cloudStatus==='error')&&<section className="cloud-status" aria-label="서버 저장 상태">
    <span role="status">{path==='/collections'?'옷장: ':''}{cloudStatus==='saved'?'서버 저장 완료':cloudStatus==='saving'?'서버에 저장 중…':cloudStatus==='loading'?'서버 옷장 불러오는 중…':'서버 저장 확인 필요'}</span>
    {cloudStatus==='error'&&<><p role="alert">{cloudError}</p><button className="text-button" onClick={retryCloud}>다시 저장 / 연결 확인</button></>}
    {cloudStatus==='error'&&<button className="text-button" onClick={()=>{if(confirm('현재 화면의 변경 대신 서버 옷장을 불러올까요? 현재 변경은 이 브라우저에 별도 복구 사본으로 보관합니다.'))void reloadCloud().catch(e=>notify(e.message));}}>서버 버전 불러오기</button>}
    <button className="text-button" disabled={cloudStatus==='saving'||cloudStatus==='loading'} onClick={()=>{if(confirm('이 브라우저의 옷을 계정에 복사할까요? 기존 브라우저 데이터는 남겨둡니다.'))void importLocal().catch(e=>notify(e.message));}}>브라우저 옷 가져오기</button>
  </section>}<CollectionSyncProvider key={cloudUser || 'local'} owner={cloudUser}>{screen}</CollectionSyncProvider></Shell>;
}
