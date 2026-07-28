import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PhoneFrame } from '../components/PhoneFrame';
import { SwitchConfirmSheet } from '../components/SwitchConfirmSheet';
import { NO_SAVED_MESSAGE } from '../components/SocialLogin';
import { confirmOAuthSwitch, oauthLogin } from '../api/auth';
import { extractErrorCode, extractErrorMessage } from '../api/client';
import { consumeOAuthIntent, consumeStoredState } from '../utils/socialAuth';
import styles from './OAuthCallbackPage.module.css';
import { BRAND } from '../brand';

// 카카오 인가 후 도착지. 코드를 서버로 넘겨 토큰을 받고, 보관이면 그 판정으로, 보관한 판정
// 보기면 마지막 판정으로 보낸다. 동의는 싣지 않는다 — 보관하는 게스트는 글을 낼 때 이미 동의했고,
// 보관한 판정 보기는 이미 있는 계정만 찾는다(없는 계정이면 서버가 U009로 거절한다).
export function OAuthCallbackPage() {
  const navigate = useNavigate();
  const { provider } = useParams();
  const [searchParams] = useSearchParams();
  const [error, setError] = useState('');
  const [switchTicket, setSwitchTicket] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const [returnTo, setReturnTo] = useState('/stories');
  // 인가 코드는 1회용이라 StrictMode의 이펙트 이중 실행이 곧 이중 교환 실패 — ref로 한 번만 돌린다.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const intent = consumeOAuthIntent();
    const target = intent?.returnTo ?? '/stories';
    setReturnTo(target);
    if (provider !== 'kakao') {
      setError('지원하지 않는 로그인 방식이에요.');
      return;
    }
    if (searchParams.get('error')) {
      setError('로그인을 취소했어요.');
      return;
    }
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const stored = consumeStoredState();
    if (!code) {
      setError('인가 코드를 받지 못했어요. 다시 시도해 주세요.');
      return;
    }
    // 저장된 state가 없으면 이 탭에서 시작한 로그인이 아니다. 남이 만든 콜백 링크를 열면 그 사람의
    // 카카오 계정에 지금 게스트(사연 포함)가 연결되므로, 없을 때도 거절한다.
    if (!stored.state || state !== stored.state) {
      setError('요청을 확인하지 못했어요. 다시 시도해 주세요.');
      return;
    }

    oauthLogin('kakao', {
      code,
      state: state ?? undefined,
      redirectUri: stored.redirectUri ?? window.location.origin + window.location.pathname,
      consents: [],
    })
      .then((result) => {
        if (result.switchTicket) {
          setSwitchTicket(result.switchTicket);
          return;
        }
        navigate(target, { replace: true });
      })
      .catch((err) => setError(extractErrorCode(err) === 'U009'
        ? NO_SAVED_MESSAGE
        : extractErrorMessage(err, '카카오 로그인에 실패했어요.')));
  }, [provider, searchParams, navigate]);

  async function handleConfirmSwitch() {
    if (!switchTicket) return;
    setSwitching(true);
    try {
      await confirmOAuthSwitch(switchTicket);
      navigate('/stories', { replace: true });
    } catch (err) {
      setSwitchTicket(null);
      setError(extractErrorMessage(err, '계정을 바꾸지 못했어요. 다시 시도해 주세요.'));
    } finally {
      setSwitching(false);
    }
  }

  return (
    <PhoneFrame>
      <div className={styles.body}>
        <div className={styles.brand}>
          <div className={styles.title}>{BRAND}</div>
          <div className={styles.subtitle}>
            {error ? '로그인에 문제가 생겼어요.' : switchTicket ? '확인이 필요해요.' : '로그인하는 중이에요…'}
          </div>
        </div>
        <div className={styles.spacer} />
        <div className={styles.error}>{error}</div>
        {error && (
          <button className={styles.primary} type="button" onClick={() => navigate('/', { replace: true })}>
            처음으로
          </button>
        )}

        {switchTicket && (
          <SwitchConfirmSheet
            title="이미 보관한 계정이에요"
            message="이 카카오 계정으로 들어가면 방금 받은 판정은 그 계정으로 옮겨지지 않아요."
            confirmLabel="이 계정으로 들어가기"
            submitting={switching}
            onConfirm={() => void handleConfirmSwitch()}
            onCancel={() => {
              // 전환 포기 — 게스트 토큰은 그대로 유효하니 보던 판정으로 돌려보낸다
              setSwitchTicket(null);
              navigate(returnTo, { replace: true });
            }}
          />
        )}
      </div>
    </PhoneFrame>
  );
}
