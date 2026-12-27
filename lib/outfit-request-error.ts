export type OutfitFailure =
  'photo' | 'input' | 'unavailable' | 'busy' | 'network' | 'timeout' | 'invalid' | 'auth' | 'daily_limit';
const messages: Record<OutfitFailure, string> = {
  photo: '분석할 사진을 준비하지 못했어요. 사진 형식·용량을 확인한 뒤 다시 시도해주세요.',
  input: '분석할 코디 구성을 확인하지 못했어요. 옷 정보와 후보를 확인해주세요.',
  daily_limit: '오늘 AI 분석 요청 한도에 도달했어요. 옷장은 계속 이용할 수 있어요.',
  auth: '로그인이 확인되지 않아요. 다시 로그인한 뒤 시도해주세요.',
  unavailable: '지금은 코디 분석을 이용하기 어려워요. 잠시 후 다시 시도해주세요.',
  busy: '요청이 몰려 코디 분석을 마치지 못했어요. 잠시 후 다시 시도해주세요.',
  network: '연결이 끊겨 코디 분석을 마치지 못했어요. 연결을 확인하고 다시 시도해주세요.',
  timeout: '코디 분석이 오래 걸려 중단했어요. 원할 때 다시 시도해주세요.',
  invalid: '분석 내용을 확인하지 못했어요. 원할 때 다시 시도해주세요.',
};
export class OutfitRequestError extends Error {
  constructor(readonly kind: OutfitFailure) {
    super(messages[kind]);
  }
}
