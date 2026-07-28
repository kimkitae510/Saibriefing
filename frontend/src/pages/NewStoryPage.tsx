import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { PhoneFrame } from '../components/PhoneFrame';
import { Opening } from '../components/Opening';
import { NO_CONSENT } from '../components/ConsentStep';
import { tokenStore } from '../api/tokenStore';
import { extractErrorMessage } from '../api/client';
import { EMPTY_STORY, loadStoryDraft, saveStoryDraft, type StoryDraft } from '../utils/storyDraft';
import { startVerdict } from '../utils/startVerdict';
import styles from './NewStoryPage.module.css';

// 이미 판정을 받은 사람이 다른 이별을 판정받는 자리. 첫 화면은 건너뛰고 첫 질문부터 —
// 무엇을 하는 곳인지는 이미 안다. 동의는 처음 글을 낼 때 받았으니 다시 묻지 않는다.
// 문진은 이별 단위라 새로 받는다 — 상대가 다르면 경과도 연락 상태도 전부 다르다.
export function NewStoryPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [story, setStory] = useState<StoryDraft>(() => loadStoryDraft() ?? EMPTY_STORY);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const phase = (location.state as { openingPhase?: number } | null)?.openingPhase ?? 1;
  const goPhase = (next: number) => navigate('.', { state: { openingPhase: next } });
  // 첫 질문에서 이전은 보던 판정으로 돌아가는 것이다
  const goBack = () => (phase <= 1 ? navigate('/stories') : navigate(-1));

  useEffect(() => {
    setSaved(saveStoryDraft(story));
  }, [story]);

  if (!tokenStore.getAccess()) return <Navigate to="/" replace />;

  async function handleSubmit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const storyId = await startVerdict(story, null);
      navigate(`/stories/${storyId}?run=1`, { replace: true });
    } catch (e) {
      setError(extractErrorMessage(e, '보내지 못했어요. 쓴 글은 그대로 있으니 잠시 뒤 다시 눌러 주세요.'));
      setBusy(false);
    }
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
          needsConsent={false}
          consent={NO_CONSENT}
          onConsent={() => {}}
          busy={busy}
          error={error}
          onSubmit={handleSubmit}
        />
      </div>
    </PhoneFrame>
  );
}
