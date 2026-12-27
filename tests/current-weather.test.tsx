import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentWeatherUrl, parseCurrentWeather, selectionWeather } from '../lib/current-weather';
import { GET } from '../app/api/weather/route';

test('weather normalizes supported city coordinates and provider conditions', () => {
  assert.equal(currentWeatherUrl('고양')?.origin, 'https://api.open-meteo.com');
  assert.equal(currentWeatherUrl('서울')?.searchParams.get('latitude'), '37.5665');
  assert.equal(currentWeatherUrl('constructor'), null);
  assert.equal(currentWeatherUrl('https://example.test/'), null);
  assert.deepEqual(parseCurrentWeather({ current: { temperature_2m: -3.2, weather_code: 75 } }), { temperature: -3.2, condition: '눈' });
  assert.equal(parseCurrentWeather({current: {temperature_2m: null, weather_code: 0}}), null);
  assert.equal(parseCurrentWeather({current: {temperature_2m: 2, weather_code: 101}}), null);
});

test('weather route uses only the allowed city, returns normalized data and never invents a fallback', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async (url) => {
      calls++;
      assert.equal(new URL(String(url)).hostname, 'api.open-meteo.com');
      return calls === 1 ? Response.json({current:{temperature_2m:2.3,weather_code:45}}) : new Response('', {status:502});
    };
    const request = (city: string) => new Request('http://localhost/api/weather?region=' + encodeURIComponent(city));
    assert.equal((await GET(request('unknown'))).status, 400);
    assert.equal(calls, 0);
    const result = await GET(request('서울'));
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {temperature:2.3,condition:'안개'});
    const unavailable = await GET(request('서울'));
    assert.equal(unavailable.status, 503);
    assert.equal((await unavailable.json()).temperature, undefined);
  } finally {
    globalThis.fetch = original;
  }
});

test('selection weather accepts normalized conditions and rejects unknown or missing weather', () => {
  assert.deepEqual(selectionWeather({region:'서울',temperature:3,condition:'눈'}),{region:'서울',temperature:3,condition:'눈'});
  for (const value of [null,{}, {region:'unknown',temperature:3,condition:'눈'}, {region:'서울',temperature:Infinity,condition:'눈'}, {region:'서울',temperature:3,condition:'폭설 추정'}]) assert.equal(selectionWeather(value),null);
});
