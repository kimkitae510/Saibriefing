import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SwitchConfirmSheet } from './SwitchConfirmSheet';
import { confirmOAuthSwitch, oauthLogin } from '../api/auth';
import { extractErrorCode, extractErrorMessage } from '../api/client';
import { redirectUriFor, saveOAuthIntent, startSocialLogin, type OAuthIntent } from '../utils/socialAuth';
import styles from './SocialLogin.module.css';

// 로그인은 둘뿐이다. 판정 뒤 "이 판 보관하기"(게스트를 카카오에 연결)와, 다른 기기에서
// "보관한 판정 보기". 둘 다 동의를 다시 묻지 않는다 — 보관은 글을 낼 때 이미 동의했고,
// 보관한 판정 보기는 이미 있는 계정만 찾는다(없으면 서버가 동의 누락으로 거절하고, 그게 곧
// "보관한 판정이 없다"는 뜻이다). 네이버는 공개 전 검수가 필요해 붙이지 않는다.
export const NO_SAVED_MESSAGE = '이 카카오 계정에 보관한 판정이 없어요.';

const kakaoSymbol = (className: string) => (
  // 심볼 색과 비율은 카카오 가이드 규격 — 형태를 바꾸지 않는다
  <svg className={className} viewBox="0 0 24 22" aria-hidden="true">
    <path
      d="M12 1 C5.9 1 1 4.9 1 9.7 c0 3.1 2 5.8 5.1 7.3 L5 21 l4.7-3 c.7 .1 1.5 .2 2.3 .2 6.1 0 11-3.9 11-8.5 C23 4.9 18.1 1 12 1 Z"
      fill="#000000"
    />
  </svg>
);

export function KakaoLogin({
  intent,
  onError,
}: {
  intent: OAuthIntent;
  onError: (message: string) => void;
}) {
  const navigate = useNavigate();
  // 게스트가 이미 보관한 카카오 계정으로 들어가면 서버가 토큰 대신 전환 티켓을 내린다
  const [switchTicket, setSwitchTicket] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  async function handleKakao() {
    onError('');
    saveOAuthIntent(intent);
    if (startSocialLogin('kakao') === 'redirected') return;
    // 키 미설정(개발) — 백엔드 mock 프로바이더로 바로 교환한다. 같은 code라 항상 같은 개발 계정.
    try {
      const result = await oauthLogin('kakao', {
        code: 'dev-kakao',
        redirectUri: redirectUriFor('kakao'),
        consents: [],
      });
      if (result.switchTicket) {
        setSwitchTicket(result.switchTicket);
        return;
      }
      navigate(intent.returnTo ?? '/stories', { replace: true });
    } catch (err) {
      onError(extractErrorCode(err) === 'U009'
        ? NO_SAVED_MESSAGE
        : extractErrorMessage(err, '카카오 로그인에 실패했어요.'));
    }
  }

  async function handleConfirmSwitch() {
    if (!switchTicket) return;
    setSwitching(true);
    try {
      await confirmOAuthSwitch(switchTicket);
      navigate('/stories', { replace: true });
    } catch (err) {
      setSwitchTicket(null);
      onError(extractErrorMessage(err, '계정을 바꾸지 못했어요. 다시 시도해 주세요.'));
    } finally {
      setSwitching(false);
    }
  }

  return (
    <>
      {intent.kind === 'save' ? (
        // 판은 배경 결에 맞춰 중립으로 두고, 브랜드 색은 왼쪽 동그란 심볼만 갖는다
        <button className={styles.wideBtn} type="button" onClick={() => void handleKakao()}>
          <span className={`${styles.badge} ${styles.badgeKakao}`}>{kakaoSymbol(styles.badgeSymbol)}</span>
          카카오로 이 판 보관하기
        </button>
      ) : (
        <button className={styles.returnBtn} type="button" onClick={() => void handleKakao()}>
          <span className={`${styles.badge} ${styles.badgeKakao} ${styles.badgeSmall}`}>
            {kakaoSymbol(styles.badgeSymbol)}
          </span>
          보관한 판정 보기
        </button>
      )}

      {switchTicket && (
        <SwitchConfirmSheet
          title="이미 보관한 계정이에요"
          message="이 카카오 계정으로 들어가면 방금 받은 판정은 그 계정으로 옮겨지지 않아요."
          confirmLabel="이 계정으로 들어가기"
          submitting={switching}
          onConfirm={() => void handleConfirmSwitch()}
          onCancel={() => setSwitchTicket(null)}
        />
      )}
    </>
  );
}
