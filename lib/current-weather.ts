const coordinates = new Map<string, readonly [number, number]>([
  ['서울', [37.5665, 126.9780]], ['부산', [35.1796, 129.0756]],
  ['대구', [35.8714, 128.6014]], ['인천', [37.4563, 126.7052]],
  ['광주', [35.1595, 126.8526]], ['대전', [36.3504, 127.3845]],
  ['제주', [33.4996, 126.5312]], ['고양', [37.6584, 126.8320]],
]);

export const weatherRegions = [...coordinates.keys()];
export type CurrentWeather = { temperature: number; condition: string };

export function currentWeatherUrl(region: string): URL | null {
  const point = coordinates.get(region);
  if (!point) return null;
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: String(point[0]), longitude: String(point[1]),
    current: 'temperature_2m,weather_code', temperature_unit: 'celsius',
    forecast_days: '1',
  }).toString();
  return url;
}

export function parseCurrentWeather(value: unknown): CurrentWeather | null {
  const current = (value as { current?: { temperature_2m?: unknown; weather_code?: unknown } } | null)?.current;
  const t = current?.temperature_2m;
  const code = current?.weather_code;
  if (typeof t !== 'number' || !Number.isFinite(t) || t < -100 || t > 70 ||
      typeof code !== 'number' || !Number.isInteger(code)) return null;
  const condition =
    code === 0 ? '맑음' :
    code === 1 || code === 2 ? '구름 조금' :
    code === 3 ? '흐림' :
    [45, 48].includes(code) ? '안개' :
    [51, 53, 55, 56, 57].includes(code) ? '이슬비' :
    [61, 63, 65, 66, 67].includes(code) ? '비' :
    [71, 73, 75, 77, 85, 86].includes(code) ? '눈' :
    [80, 81, 82].includes(code) ? '소나기' :
    [95, 96, 97, 99].includes(code) ? '뇌우' : null;
  return condition ? { temperature: t, condition } : null;
}

export type OutfitWeather = CurrentWeather & { region: string };
export function selectionWeather(value: unknown): OutfitWeather | null {
  const w = value as OutfitWeather | null;
  if (!w || !weatherRegions.includes(w.region) || !Number.isFinite(w.temperature) ||
      w.temperature < -100 || w.temperature > 70 ||
      !['맑음','구름 조금','흐림','안개','이슬비','비','눈','소나기','뇌우'].includes(w.condition)) return null;
  return {region: w.region, temperature: w.temperature, condition: w.condition};
}
