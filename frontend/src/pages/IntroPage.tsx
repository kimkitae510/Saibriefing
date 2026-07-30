import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { PhoneFrame } from '../components/PhoneFrame';
import { KakaoLogin } from '../components/SocialLogin';
import { Opening } from '../components/Opening';
import { STEP_RANGE, firstOpenStep } from '../components/IntakeWizard';
import { NO_CONSENT, consentList, type ConsentState } from '../components/ConsentStep';
import { tokenStore } from '../api/tokenStore';
import { extractErrorMessage } from '../api/client';
import {
  EMPTY_STORY,
  clearStoryDraft,
  hasStoryDraft,
  loadStoryDraft,
  saveStoryDraft,
  type StoryDraft,
} from '../utils/storyDraft';
import { startVerdict } from '../utils/startVerdict';
import opening from '../components/Opening.module.css';
import styles from './IntroPage.module.css';
import { BRAND } from '../brand';

// 첫 화면은 소개만 하고 버튼을 누르게 하지 않는다. 서비스 이름과 사실 두 줄 아래에 첫 질문이
// 바로 서 있고, 보기 하나를 누르면 시작이다 — 답만 받으러 온 사람은 누르기만 하면 되고,
// 의심하는 사람은 무엇을 내고 무엇을 받는지를 먼저 읽는다. 문구는 이름과 사실과 숫자로만 쓴다.
// 이별 서비스는 충동적으로 들어오는데 로그인 폼이 먼저 뜨면 그 자리에서 나간다 — 판정까지 로그인이
// 없다. 계정(게스트)은 동의를 받고 글을 내는 순간에 만든다.
export function IntroPage() {
  const navigate = useNavigate();
  const location = useLocation();
  // 이 기기에 쓰다 만 것이 있으면 이어서 쓸 수 있게 한다. 처음 그린 값만 쓴다(렌더마다 읽지 않게).
  const [resume] = useState(() => {
    const saved = loadStoryDraft();
    return hasStoryDraft(saved) ? saved : null;
  });
  const [story, setStory] = useState<StoryDraft>(resume ?? EMPTY_STORY);
  const [consent, setConsent] = useState<ConsentState>(NO_CONSENT);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // 단계를 화면 state가 아니라 히스토리에 둔다 — state로 들고 있으면 질문 도중에 뒤로가기를
  // 누른 사람이 이전 질문이 아니라 사이트 밖으로 나간다.
  const entered = (location.state as { introPhase?: number } | null)?.introPhase;
  // 쓰던 사연이 있는 사람에게 첫 질문을 바로 내밀면 보기를 눌러 새로 시작해 버린다 —
  // 이어 쓸지부터 묻는다.
  const askResume = entered === undefined && resume !== null;
  const phase = entered ?? 1;
  const goPhase = (next: number) => navigate('.', { state: { introPhase: next } });
  // 이전은 새 칸을 밀지 않고 되감는다 — 밀면 뒤로가기가 지나온 자리를 다시 밟아 맴돈다.
  const goBack = () => navigate(-1);

  // 쓰는 대로 이 기기에 남긴다 — 밤에 쓰다 나가는 사람이 많다.
  useEffect(() => {
    if (askResume) return;
    setSaved(saveStoryDraft(story));
  }, [story, askResume]);

  // 토큰을 들고 온 재방문자는 인사도 질문도 다시 볼 이유가 없다 — 마지막 판정으로 보낸다
  if (tokenStore.getAccess()) return <Navigate to="/stories" replace />;

  async function handleSubmit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const storyId = await startVerdict(story, consentList(consent));
      navigate(`/stories/${storyId}?run=1`, { replace: true });
    } catch (e) {
      setError(extractErrorMessage(e, '보내지 못했어요. 쓴 글은 그대로 있으니 잠시 뒤 다시 눌러 주세요.'));
      setBusy(false);
    }
  }

  const head = (
    <>
      <div className={styles.logo}>{BRAND}</div>
      <h1 className={styles.title}>재회 가능성 판정</h1>
    </>
  );

  // 다른 기기에서 보관한 사람의 입구와 상시 링크. 처음 온 사람의 길과 무게를 겨루지 않게 아래에 둔다.
  // 개인정보처리방침은 가입 전에도 볼 수 있어야 한다(개인정보 보호법 상시 공개).
  const tail = (
    <div className={styles.bottom}>
      <KakaoLogin intent={{ kind: 'return' }} onError={setError} />
      {(askResume || phase === 1) && error && <div className={styles.error}>{error}</div>}
      <div className={styles.docLinks}>
        {/* button이 아니라 a로 둔다 — onClick만 있는 button은 크롤러가 따라갈 링크가 없다 */}
        <a
          className={styles.docLink}
          href="/terms"
          onClick={(e) => { e.preventDefault(); navigate('/terms'); }}
        >
          이용약관
        </a>
        <a
          className={styles.docLink}
          href="/privacy"
          onClick={(e) => { e.preventDefault(); navigate('/privacy'); }}
        >
          개인정보처리방침
        </a>
      </div>
    </div>
  );

  if (askResume) {
    return (
      <PhoneFrame>
        <div className={styles.wrap}>
          <div className={styles.lead}>
            {head}
            <p className={styles.sub}>쓰던 사연이 이 기기에 남아 있어요.</p>
          </div>
          <div className={styles.resume}>
            <button className={opening.cta} onClick={() => goPhase(firstOpenStep(story.intake) + 1)}>
              이어서 쓰기
            </button>
            <button
              className={opening.quiet}
              onClick={() => {
                clearStoryDraft();
                setStory(EMPTY_STORY);
                goPhase(1);
              }}
            >
              처음부터 다시
            </button>
          </div>
          {tail}
        </div>
      </PhoneFrame>
    );
  }

  return (
    <PhoneFrame>
      <div className={styles.wrap}>
        <Opening
          phase={phase}
          goPhase={goPhase}
          goBack={goBack}
          story={story}
          onStory={(patch) => setStory((prev) => ({ ...prev, ...patch }))}
          saved={saved}
          needsConsent
          consent={consent}
          onConsent={setConsent}
          busy={busy}
          error={error}
          onSubmit={handleSubmit}
          intro={{
            lead: (
              <div className={styles.lead}>
                {head}
                {/* 첫 줄은 무엇을 받는지, 둘째 줄은 무엇을 하면 되는지. 네 등급을 다 적어 낮은 판정도
                    나온다는 걸 시작 전에 알게 한다 */}
                <p className={styles.sub}>
                  사연을 읽고 재회 가능성이 매우 낮음, 낮음, 높음, 매우 높음 중 어디인지 판정해요. 왜 그렇게
                  봤는지도 글로 적어 드려요.
                </p>
                {/* 왜 묻는지는 문진에 들어가기 전에 한 번 말한다 — 질문마다의 이유는 각 장의 보조 줄이 잇는다 */}
                <p className={styles.sub}>
                  먼저 질문 {STEP_RANGE}개에 답하고 사연을 써요. 질문은 사연에 잘 안 쓰지만 판정에 꼭 필요한
                  것만 골랐어요.
                </p>
                <p className={styles.sub}>무료이고, 가입은 안 해도 돼요.</p>
              </div>
            ),
            tail,
          }}
        />
      </div>
    </PhoneFrame>
  );
}
