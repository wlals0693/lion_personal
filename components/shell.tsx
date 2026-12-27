'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { House, Shirt, Layers, ScanLine, UserRound, ArrowUpRight, CloudSun, Sun, Cloud, CloudFog, CloudRain, Snowflake, CloudLightning } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { type CurrentWeather } from '@/lib/current-weather';
const WeatherContext = createContext<{region:string;weather:CurrentWeather|null|undefined}>({region:'',weather:null});
export const useOutfitWeather = () => useContext(WeatherContext);
const nav = [
  { href: '/', label: 'HOME', icon: House },
  { href: '/wardrobe', label: '옷장', icon: Shirt },
  { href: '/collections', label: '컬렉션', icon: Layers },
  { href: '/outfits', label: '코디', icon: Layers },
  { href: '/purchase', label: '구매분석', icon: ScanLine },
];
export function Shell({ children, region }: { children: ReactNode; region?: string }) {
  const path = usePathname();
  const city = region || '서울';
  const weather = useCurrentWeather(city);
  return (
    <WeatherContext.Provider value={{region:city,weather}}><div className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="brand">
          <span className="brand-wordmark">STYL<span>AI</span></span>
        </Link>
        <nav aria-label="주요 메뉴">
          {nav.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`side-link ${(href === '/' ? path === '/' : path.startsWith(href)) ? 'active' : ''}`}
            >
              <Icon size={19} strokeWidth={1.6} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <Link href="/insights">
            내 옷장 돌아보기
            <ArrowUpRight size={16} />
          </Link>
          <Link href="/records">
            착용 기록
            <ArrowUpRight size={16} />
          </Link>
          <AccountWeather city={city} weather={weather} />
        </div>
      </aside>
      <div className="workspace">
        <header className="mobile-header">
          <Link href="/" className="mobile-brand">STYLAI</Link>
          <AccountWeather city={city} weather={weather} />
        </header>
        <main id="main-content">{children}</main>
      </div>
      <nav className="bottom-nav" aria-label="모바일 주요 메뉴">
        {nav.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={
              (href === '/' ? path === '/' : path.startsWith(href)) ? 'page' : undefined
            }
          >
            <Icon size={20} strokeWidth={1.6} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </div></WeatherContext.Provider>
  );
}

function useCurrentWeather(city: string) {
  const [result, setResult] = useState<{ city: string; data: CurrentWeather | null }>();
  useEffect(() => {
    let request: AbortController | undefined;
    async function refresh() {
      if (request) return;
      const active = new AbortController();
      request = active;
      try {
        const res = await fetch('/api/weather?region=' + encodeURIComponent(city), { signal: active.signal });
        if (!res.ok) throw Error('Weather unavailable');
        const data: CurrentWeather = await res.json();
        if (!active.signal.aborted) setResult({ city, data });
      } catch {
        if (!active.signal.aborted) setResult({ city, data: null });
      } finally {
        request = undefined;
      }
    }
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 15 * 60_000);
    return () => { window.clearInterval(timer); request?.abort(); };
  }, [city]);
  return result?.city === city ? result.data : undefined;
}

function AccountWeather({ city, weather }: { city: string; weather: CurrentWeather | null | undefined }) {
  const Icon = weather?.condition === '맑음' ? Sun
    : weather?.condition === '흐림' ? Cloud
    : weather?.condition === '안개' ? CloudFog
    : weather?.condition === '눈' ? Snowflake
    : weather?.condition === '뇌우' ? CloudLightning
    : weather && ['이슬비', '비', '소나기'].includes(weather.condition) ? CloudRain : CloudSun;
  return (
    <div className="account-weather">
      <div className="topbar-weather">
        <Icon size={19} strokeWidth={1.4} aria-hidden="true" />
        {weather && <strong>{Math.round(weather.temperature)}°</strong>}
        <div className="topbar-weather-copy">
          <span title={weather ? city + ' · ' + weather.condition : undefined}>
            {weather ? city + ' · ' + weather.condition : city}
          </span>
          {weather ? <small><a className="weather-source" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a></small>
            : <small>{weather === null ? '날씨 확인 불가' : '날씨 확인 중…'}</small>}
        </div>
      </div>
      <Link href="/profile" className="profile-link" aria-label="마이페이지">
        <UserRound size={19} aria-hidden="true" />
      </Link>
    </div>
  );
}
