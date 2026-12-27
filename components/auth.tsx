'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Leaf, Check, ArrowLeft, LoaderCircle } from 'lucide-react';
import { useWardrobe } from './store';
import { colors, styles } from '@/lib/types';
import { toggleValue } from '@/lib/utils';
import { ErrorBox } from './ui';
import { supabaseConfigured } from '@/lib/supabase-client';
export function Auth() {
  const { state, update, loginCloud } = useWardrobe();
  const router = useRouter();
  const [signup, setSignup] = useState(false),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''), [notice,setNotice]=useState('');
  async function login() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if(supabaseConfigured()){
        const signedIn=await loginCloud(email,password,signup);
        if(!signedIn){setNotice('가입 확인 메일을 확인한 뒤 로그인해주세요.');return;}
        router.push('/');return;
      }
      if (update((s) => ({ ...s, loggedIn: true })))
        router.push(state.onboarded ? '/' : '/onboarding');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout" id="main-content">
      <section className="auth-form" aria-labelledby="auth-title">
        <div className="auth-heading">
          <span className="auth-wordmark">STYLAI</span>
          <h1 id="auth-title">{signup ? '회원가입' : '로그인'}</h1>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void login();
          }}
        >
          <label className="field">
            이메일
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="hello@example.com"
              required
              autoComplete="email"
            />
          </label>
          <label className="field">
            비밀번호
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={supabaseConfigured()?'8자 이상 입력해주세요':'4자 이상 입력해주세요'}
              minLength={supabaseConfigured()?8:4}
              required
              autoComplete={signup ? 'new-password' : 'current-password'}
            />
          </label>
          {!supabaseConfigured() && (
            <p className="caption">체험용 로그인입니다. 실제 비밀번호를 사용하지 마세요.</p>
          )}
          {error && <ErrorBox message={error} />}
          {notice && <p role="status">{notice}</p>}
          <button className="button primary full" disabled={busy}>
            {busy ? (
              <LoaderCircle className="spin" size={18} />
            ) : (
              <>
                {signup ? '회원가입' : '로그인'}
                <ArrowRight size={17} />
              </>
            )}
          </button>
        </form>
        <p className="auth-switch">
          {signup ? '이미 계정이 있나요?' : '처음 오셨나요?'}{' '}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSignup(!signup);
              setError('');
              setNotice('');
            }}
          >
            {signup ? '로그인' : '회원가입'}
          </button>
        </p>
      </section>
    </main>
  );
}
export function Onboarding() {
  const { state, update } = useWardrobe();
  const router = useRouter();
  const [step, setStep] = useState(1),
    [nickname, setNickname] = useState(state.profile.nickname),
    [selected, setSelected] = useState(state.profile.styles),
    [selectedColors, setColors] = useState(state.profile.colors);
  function next() {
    if (
      update((s) => ({
        ...s,
        profile: {
          ...s.profile,
          nickname: nickname.trim() || '나',
          styles: selected,
          colors: selectedColors,
        },
      }))
    )
      setStep(2);
  }
  function finish(mode: 'empty' | 'skip') {
    if (
      update((s) => ({
        ...s,
        onboarded: true,
        garments: [],
        records: [],
        likes: [],
      }))
    )
      router.push(mode === 'empty' ? '/wardrobe/new' : '/');
  }
  return (
    <main className="onboarding" id="main-content">
      <div className="onboarding-top">
        <span className="auth-brand">
          <Leaf size={23} />
          STYLAI
        </span>
        <span className="subtle">0{step} / 02</span>
      </div>
      <div className="step-track">
        <span className="filled" />
        <span className={step === 2 ? 'filled' : ''} />
      </div>
      {step === 1 ? (
        <>
          <p className="eyebrow">MAKE IT YOURS</p>
          <h1>
            어떤 스타일의
            <br />
            당신인가요?
          </h1>
          <p className="subtle">지금 마음에 드는 것만 골라주세요. 나중에 바꿀 수 있어요.</p>
          <label className="field">
            닉네임
            <input
              maxLength={16}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="어떻게 불러드릴까요?"
            />
          </label>
          <fieldset>
            <legend>
              선호 스타일 <span className="caption">여러 개 선택 가능</span>
            </legend>
            <div className="chips">
              {styles.map((style) => (
                <button
                  key={style}
                  className={`chip ${selected.includes(style) ? 'selected' : ''}`}
                  onClick={() => setSelected(toggleValue(selected, style))}
                  aria-pressed={selected.includes(style)}
                >
                  {style}
                  {selected.includes(style) && <Check size={13} />}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>자주 손이 가는 색</legend>
            <div className="chips">
              {colors
                .filter((c) => c !== '잘 모르겠어요')
                .map((color) => (
                  <button
                    key={color}
                    className={`chip ${selectedColors.includes(color) ? 'selected' : ''}`}
                    aria-pressed={selectedColors.includes(color)}
                    onClick={() => setColors(toggleValue(selectedColors, color))}
                  >
                    {color}
                  </button>
                ))}
            </div>
          </fieldset>
          <button className="button primary full" onClick={next}>
            다음
            <ArrowRight size={17} />
          </button>
          <button className="text-button" onClick={() => setStep(2)}>
            나중에 설정하기
          </button>
        </>
      ) : (
        <>
          <p className="eyebrow">YOUR FIRST WARDROBE</p>
          <h1>
            옷장에 첫 번째 옷을
            <br />
            걸어볼까요?
          </h1>
          <p className="subtle">상의·하의·신발이 있으면 코디 조합을 체험할 수 있어요.</p>
          <button className="button primary full" onClick={() => finish('empty')}>
            내 옷 사진으로 시작
            <ArrowRight size={17} />
          </button>
          <button className="text-button" onClick={() => finish('skip')}>
            건너뛰고 빈 옷장 둘러보기
          </button>
          <button className="text-button" onClick={() => setStep(1)}>
            <ArrowLeft size={14} />
            이전
          </button>
        </>
      )}
    </main>
  );
}
