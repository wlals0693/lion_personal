import test from 'node:test';
import assert from 'node:assert/strict';
import { POST as analyze } from '../app/api/garments/analyze/route';
import { isPhotoAnalysis } from '../lib/garment-analysis';
import { purchaseCaptureFixtures } from './fixtures/purchase-captures';
test('deployed photo POST rehearsal: verified identity/quota/Bedrock mock, ambiguous options/targets, invalid output and no provider retry', async () => {
  // Executed in a separate test process with allowlisted environment by the suite command.
  Object.assign(process.env, {
    NODE_ENV: 'production',
    WARDROBE_RELEASE_MODE: 'live',
    WARDROBE_DEV_AUTH_MODE: 'offline',
    NEXT_PUBLIC_SUPABASE_URL: 'https://rehearsal-auth.invalid',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'FAKE_PUBLIC',
    SUPABASE_SERVICE_ROLE_KEY: 'FAKE_SERVER_QUOTA',
    WARDROBE_AI_ENABLED: 'true',
    WARDROBE_AI_PROVIDER: 'bedrock',
    AWS_BEARER_TOKEN_BEDROCK: 'FAKE_PROVIDER',
    AWS_REGION: 'ap-northeast-2',
  });
  const previous = globalThis.fetch,
    fixtures = await purchaseCaptureFixtures();
  let phase = 'valid',
    auth = 0,
    quota = 0,
    provider = 0,
    gpu = 0,
    gpuProtected = false;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === 'https://rehearsal-auth.invalid/auth/v1/user') {
      auth++;
      return phase === 'bad-auth'
        ? Response.json({ message: 'bad' }, { status: 401 })
        : Response.json({ id: '11111111-1111-4111-8111-111111111111', is_anonymous: false });
    }
    if (url === 'https://rehearsal-auth.invalid/rest/v1/rpc/wardrobe_reserve_ai_request') {
      quota++;
      return Response.json(
        phase === 'quota'
          ? { allowed: false, reason: 'user_limit' }
          : { allowed: true, reason: 'reserved' },
      );
    }
    if (url === 'http://gpu-rehearsal.invalid/analyze') {
      gpu++;
      gpuProtected = init?.redirect === 'error';
      return Response.json({ error: 'mock unavailable' }, { status: 503 });
    }
    if (!url.startsWith('https://bedrock-runtime.ap-northeast-2.amazonaws.com/'))
      throw Error('UNEXPECTED_NETWORK_BLOCKED');
    provider++;
    assert.equal(init?.redirect, 'error');
    assert.ok(!JSON.stringify(init).includes('USER_FAKE_SESSION'));
    assert.ok(!JSON.stringify(init).includes('FAKE_SERVER_QUOTA'));
    const body = JSON.parse(String(init?.body));
    assert.ok(body.system[0].text.includes('임의로 고르지'));
    assert.ok(body.system[0].text.includes('판매 옵션 이름'));
    assert.equal(body.inferenceConfig.maxTokens, 1200);
    if (phase === 'provider-error')
      return Response.json({ message: 'RAW_PRIVATE' }, { status: 503 });
    const value = {
      name: phase === 'ambiguous' ? '분석 대상 확인 필요' : '셔츠',
      type: phase === 'ambiguous' ? 'unknown' : 'shirt',
      sleeve: 'unknown',
      color: '잘 모르겠어요',
      style: '잘 모르겠어요',
      pattern: '확인 필요',
      neckline: '확인 필요',
      materialGuess: '확인 필요',
      uncertainFields:
        phase === 'ambiguous' ? ['type', 'color', 'style'] : ['color', 'style', 'materialGuess'],
    };
    return Response.json({
      stopReason: 'tool_use',
      output: {
        message: {
          content: [
            {
              toolUse: {
                name: 'submit_result',
                input: phase === 'invalid' ? { type: 'invented-brand' } : value,
              },
            },
          ],
        },
      },
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    });
  };
  const request = (name = 'single-option-capture', token = true) => {
    const form = new FormData();
    form.append(
      'photo',
      new File([new Uint8Array(fixtures[name])], name + '.png', { type: 'image/png' }),
    );
    return new Request('https://application.invalid/api/garments/analyze', {
      method: 'POST',
      headers: {
        Origin: 'https://application.invalid',
        ...(token ? { Authorization: 'Bearer USER_FAKE_SESSION' } : {}),
      },
      body: form,
    });
  };
  try {
    assert.equal((await analyze(request('single-option-capture', false))).status, 401);
    assert.equal(provider, 0);
    assert.equal(quota, 0);
    phase = 'bad-auth';
    assert.equal((await analyze(request())).status, 401);
    assert.equal(provider, 0);
    assert.equal(quota, 0);
    phase = 'quota';
    assert.equal((await analyze(request())).status, 429);
    assert.equal(provider, 0);
    phase = 'valid';
    const single = await analyze(request());
    assert.equal(single.status, 200);
    const draft = await single.json();
    assert.ok(isPhotoAnalysis(draft));
    assert.equal(draft.color, '잘 모르겠어요');
    assert.ok(draft.uncertainFields.includes('color'));
    assert.ok(!draft.name.includes('IVORY'));
    phase = 'ambiguous';
    for (const name of ['person-outfit-ambiguous', 'multiple-products']) {
      const response = await analyze(request(name));
      assert.equal(response.status, 200);
      const draft = await response.json();
      assert.equal(draft.type, 'unknown');
      assert.equal(draft.color, '잘 모르겠어요');
      assert.ok(draft.uncertainFields.includes('type'));
    }
    phase = 'invalid';
    const before = provider;
    assert.equal((await analyze(request())).status, 502);
    assert.equal(provider, before + 1);
    phase = 'provider-error';
    const count = provider;
    const response = await analyze(request());
    assert.ok(response.status >= 400);
    assert.equal(provider, count + 1);
    assert.ok(!(await response.text()).includes('RAW_PRIVATE'));
    process.env.WARDROBE_AI_PROVIDER = 'unsupported';
    assert.equal((await analyze(request())).status, 503);
    assert.equal(gpu, 0);
    assert.equal(gpuProtected, false);
    assert.equal(provider, 5);
    assert.equal(quota, 7);
    assert.equal(auth, 8);
  } finally {
    globalThis.fetch = previous;
  }
});
