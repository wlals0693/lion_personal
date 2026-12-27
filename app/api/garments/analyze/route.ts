import { bedrockEnabled, analyzeWithBedrock, BedrockError } from '@/lib/bedrock';
import { isPhotoAnalysis } from '@/lib/garment-analysis';
import { blockReviewerApi } from '@/lib/release-mode';
import { verifyAiIdentity } from '@/lib/ai-auth';
import { reserveAiRequest } from '@/lib/ai-allowance';

export const runtime = 'nodejs';
export const maxDuration = 100;
const MAX_BYTES = 12 * 1024 * 1024;
export async function POST(request: Request) {
  const blocked = blockReviewerApi();
  if (blocked) return blocked;
  const identity = await verifyAiIdentity(request);
  if (identity instanceof Response) return identity;
  const allowance = await reserveAiRequest(identity, request.signal);
  if (allowance) return allowance;
  const origin = request.headers.get('origin');
  const expectedOrigin = new URL(request.url);
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedProto === 'https' || forwardedProto === 'http') {
    expectedOrigin.protocol = forwardedProto + ':';
  }
  // Next can use an internal localhost URL while the browser uses 127.0.0.1.
  expectedOrigin.port = '';
  expectedOrigin.host = request.headers.get('host') || expectedOrigin.host;
  if (origin && origin !== expectedOrigin.origin)
    return Response.json({ error: '허용되지 않은 요청이에요.' }, { status: 403 });
  if (Number(request.headers.get('content-length')) > MAX_BYTES + 64 * 1024)
    return Response.json({ error: '12MB 이하 사진을 선택해주세요.' }, { status: 413 });
  let photo: FormDataEntryValue | null;
  try {
    photo = (await request.formData()).get('photo');
  } catch {
    return Response.json({ error: '사진 파일을 보내주세요.' }, { status: 400 });
  }
  if (!(photo instanceof File) || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type))
    return Response.json({ error: 'JPG, PNG, WebP 사진을 선택해주세요.' }, { status: 400 });
  if (!photo.size || photo.size > MAX_BYTES)
    return Response.json(
      { error: '0바이트보다 크고 12MB 이하인 사진을 선택해주세요.' },
      { status: 413 },
    );
  try {
    if (bedrockEnabled()) {
      const result = await analyzeWithBedrock(Buffer.from(await photo.arrayBuffer()));
      return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
    }
    return Response.json({error:'사진 분석 서비스를 설정하지 못했어요.'},{status:503});
  } catch (error) {
    if (bedrockEnabled())
      return Response.json(
        {
          error:
            error instanceof BedrockError
              ? error.message
              : '사진 분석을 완료하지 못했어요. 이미지와 Bedrock 설정을 확인해주세요.',
        },
        { status: error instanceof BedrockError ? error.status : 502 },
      );
    return Response.json(
      {
        error:
          '사진 분석 서비스를 이용할 수 없어요.',
      },
      { status: 503 },
    );
  }
}
