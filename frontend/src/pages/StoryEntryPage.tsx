import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PhoneFrame } from '../components/PhoneFrame';
import { listStories } from '../api/story';
import { extractErrorMessage } from '../api/client';
import styles from './StoryEntryPage.module.css';

// /stories 는 머무는 화면이 아니라 통로다(사연 목록은 없다 — 이별 하나에 판정 하나).
// 가장 최근 사연의 판정으로 보내고, 하나도 없으면 문진으로 보낸다 — 사연은 거기서 글을 낼 때
// 만들어진다. 여기서 만들면 문진 없는 사연이 생긴다.
export function StoryEntryPage() {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const ran = useRef(false); // 개발 모드의 이펙트 두 번 실행으로 빈 방이 두 개 생기는 것을 막는다

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    (async () => {
      try {
        const stories = await listStories();
        if (!stories.length) {
          navigate('/stories/new', { replace: true });
          return;
        }
        navigate(`/stories/${stories[0].id}`, { replace: true });
      } catch (e) {
        setError(extractErrorMessage(e, '판정을 여는 데 실패했어요.'));
      }
    })();
  }, [navigate]);

  return (
    <PhoneFrame>
      <div className={styles.wrap}>{error || '여는 중…'}</div>
    </PhoneFrame>
  );
}
