import { currentWeatherUrl, parseCurrentWeather } from '@/lib/current-weather';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const url = currentWeatherUrl(params.get('region') ?? '');
  if (!url) return Response.json({ error: '지역을 확인해주세요.' }, { status: 400 });
  try {
    const upstream = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 900 },
      redirect: 'error',
    });
    if (!upstream.ok) throw Error('Weather unavailable');
    const result = parseCurrentWeather(await upstream.json());
    if (!result) throw Error('Invalid weather');
    return Response.json(result, { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch {
    return Response.json({ error: '현재 날씨를 불러오지 못했어요.' }, {
      status: 503, headers: { 'Cache-Control': 'no-store' },
    });
  }
}
