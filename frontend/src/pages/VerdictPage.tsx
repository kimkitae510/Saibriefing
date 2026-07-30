import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PhoneFrame } from '../components/PhoneFrame';
import { VerdictBook } from '../components/VerdictBook';
import { ReviewBlock } from '../components/ReviewBlock';
import { KakaoLogin } from '../components/SocialLogin';
import { intakeSteps } from '../components/IntakeWizard';
import {
  getAssessmentJob,
  getAssessmentProgress,
  getAssessments,
  runAssessment,
  type AssessmentResponse,
} from '../api/assessment';
import { getUsage } from '../api/usage';
import { extractErrorCode, extractErrorMessage, isTransientError } from '../api/client';
import { loadSnapshot } from '../utils/storyDraft';
import wizard from '../components/IntakeWizard.module.css';
import opening from '../components/Opening.module.css';
import styles from './VerdictPage.module.css';
import { BRAND } from '../brand';

// 판정 한 장. 글을 낸 직후(?run=1)면 판정을 접수하고 끝날 때까지 기다리고, 이미 있으면 그대로 보여 준다.
// 판정은 사연당 한 번이라 다시 판정하는 버튼이 없다(서버도 AS008로 막는다).
// 기다림은 몇 분이다. 화면을 나가도 서버에서 이어지고, 다시 들어오면 진행 중인 작업에 붙는다.

const POLL_MS = 1000;
const LONG_WAIT_MS = 240_000; // 이 뒤로는 "평소보다 오래"로 문구만 바꾼다
// 서버가 5분 갱신 없는 작업을 조회 때 실패로 돌려서 작업은 결국 끝난다. 이 값은 그게 어긋났을 때의
// 안전장치라 판정 잠금(700초)보다 길게 둔다 — 서버가 아직 돌 수 있는 동안 화면이 먼저 포기하지 않게.
const POLL_MAX_MS = 900_000;
// 조회가 이 시간 넘게 연달아 실패해야 실패로 본다. 조회 한 번의 실패(순간 단절, 429, 재시작 중의 502)로
// 화면이 포기하면 서버에서 끝난 판정을 못 본다. 배포 재시작(30~50초)을 넘기는 길이로 잡았다.
const POLL_FAIL_GRACE_MS = 90_000;
const POLL_BACKOFF_MS = 2000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type View =
  | { kind: 'loading' }
  | { kind: 'running'; startedAt: number }
  | { kind: 'done'; result: AssessmentResponse }
  | { kind: 'stalled' }
  | { kind: 'failed'; message: string }
  | { kind: 'noStory' }
  | { kind: 'quota' };

export function VerdictPage() {
  const { storyId: idParam } = useParams();
  const storyId = Number(idParam);
  const navigate = useNavigate();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [guest, setGuest] = useState<boolean | null>(null);
  const [saveError, setSaveError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const alive = useRef(true);
  const started = useRef(false);
  const snapshot = loadSnapshot(storyId);

  async function poll(jobId: number, startedAt: number) {
    let failingSince: number | null = null;
    for (;;) {
      await sleep(POLL_MS);
      if (!alive.current) return;
      if (Date.now() - startedAt > POLL_MAX_MS) {
        setView({ kind: 'stalled' });
        return;
      }
      let job;
      try {
        job = await getAssessmentJob(storyId, jobId);
        failingSince = null;
      } catch (e) {
        // 서버가 답한 거절(없는 작업, 권한)은 기다려도 안 바뀐다
        if (!isTransientError(e)) throw e;
        failingSince ??= Date.now();
        if (Date.now() - failingSince > POLL_FAIL_GRACE_MS) throw e;
        await sleep(POLL_BACKOFF_MS);
        continue;
      }
      if (job.status === 'DONE' && job.result) {
        setView({ kind: 'done', result: job.result });
        document.title = '판정이 나왔어요';
        return;
      }
      if (job.status === 'FAILED') {
        setView({ kind: 'failed', message: job.error || '판정을 만들지 못했어요.' });
        return;
      }
    }
  }

  async function run() {
    const startedAt = Date.now();
    setView({ kind: 'running', startedAt });
    try {
      const job = await runAssessment(storyId);
      if (job.jobId == null) {
        // LLM 없이 사전 가드에서 끝난 판(글 없음 등)은 안내가 result로 바로 온다
        if (job.result) setView({ kind: 'done', result: job.result });
        else setView({ kind: 'failed', message: job.error || '판정을 시작하지 못했어요.' });
        return;
      }
      if (job.status === 'DONE' && job.result) {
        setView({ kind: 'done', result: job.result });
        return;
      }
      await poll(job.jobId, startedAt);
    } catch (e) {
      if (!alive.current) return;
      const code = extractErrorCode(e);
      if (code === 'AS001') setView({ kind: 'noStory' });
      else if (code === 'Q001') setView({ kind: 'quota' });
      else if (code === 'AS008') void load(false);
      else setView({ kind: 'failed', message: extractErrorMessage(e, '판정을 만들지 못했어요.') });
    }
  }

  // 있으면 보여 주고, 돌고 있으면 붙고, 없으면 접수한다. 같은 사연을 다시 판정하지 않는다.
  async function load(allowRun: boolean) {
    try {
      const saved = await getAssessments(storyId);
      if (!alive.current) return;
      if (saved.length > 0) {
        setView({ kind: 'done', result: saved[0] });
        return;
      }
      const progress = await getAssessmentProgress(storyId);
      if (!alive.current) return;
      if (progress.jobId != null) {
        const startedAt = Date.now();
        setView({ kind: 'running', startedAt });
        await poll(progress.jobId, startedAt);
        return;
      }
      if (allowRun) await run();
      else setView({ kind: 'noStory' });
    } catch (e) {
      if (alive.current) setView({ kind: 'failed', message: extractErrorMessage(e, '판정을 불러오지 못했어요.') });
    }
  }

  useEffect(() => {
    alive.current = true;
    if (!started.current) {
      started.current = true;
      // 글을 낸 직후의 진입 표시는 한 번 쓰고 지운다 — 새로고침이 접수를 다시 하지 않게
      // (서버도 같은 사연의 두 번째 판정과 진행 중 작업을 막는다)
      window.history.replaceState(window.history.state, '', window.location.pathname);
      void load(true);
      getUsage().then((u) => alive.current && setGuest(u.guest)).catch(() => {});
    }
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyId]);

  // 기다리는 동안 4분이 넘었는지만 본다
  useEffect(() => {
    if (view.kind !== 'running') return;
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, [view.kind]);

  if (view.kind === 'loading') {
    return (
      <PhoneFrame>
        <div className={styles.wrap}>
          <div className={styles.logo}>{BRAND}</div>
        </div>
      </PhoneFrame>
    );
  }

  if (view.kind === 'running' || view.kind === 'stalled') {
    const long = view.kind === 'stalled' || now - (view.kind === 'running' ? view.startedAt : 0) > LONG_WAIT_MS;
    // 받은 것을 개수로만 되돌려 준다 — 답과 글을 다시 펼치면 기다리는 화면이 사연을 다시 읽히는
    // 화면이 된다. 진행 단계는 그리지 않는다: 서버의 두 단계 중 하나는 설정에 따라 처음부터
    // 끝남으로 와서, 그대로 줄로 세우면 꾸민 진행이 된다.
    const received: string[] = [];
    if (snapshot) {
      received.push(`고른 답 ${intakeSteps(snapshot.intake).length}개`);
      const saidLength = snapshot.partnerSaid.trim().length;
      const textLength = snapshot.text.trim().length;
      const pastedLength = snapshot.partnerWords.trim().length;
      if (saidLength > 0) received.push(`그 사람이 한 말 ${saidLength.toLocaleString()}자`);
      if (textLength > 0) received.push(`글 ${textLength.toLocaleString()}자`);
      if (pastedLength > 0) received.push(`붙여 넣은 말 ${pastedLength.toLocaleString()}자`);
    }
    return (
      <PhoneFrame>
        <div className={styles.wrap}>
          <div className={styles.logo}>{BRAND}</div>
          <div className={wizard.head}>
            <h2 className={wizard.ask}>판정하고 있어요</h2>
            <p className={wizard.why}>
              {view.kind === 'stalled'
                ? '평소보다 오래 걸리고 있어요. 판정은 서버에서 이어지니 잠시 뒤 다시 열어 주세요.'
                : long
                  ? '평소보다 오래 걸리고 있어요. 끝나면 이 화면에 바로 떠요.'
                  : '보통 1분 안에 나와요. 닫아도 판정은 계속되고, 다시 열면 여기서 볼 수 있어요.'}
            </p>
          </div>
          <span className={styles.dots} aria-hidden="true">
            <span className={styles.dot} />
            <span className={styles.dot} />
            <span className={styles.dot} />
          </span>
          {received.length > 0 && (
            <div className={styles.received}>
              <span className={styles.receivedLabel}>받은 것</span>
              <span>{received.join(', ')}</span>
            </div>
          )}
        </div>
      </PhoneFrame>
    );
  }

  if (view.kind !== 'done') {
    const text: Record<'failed' | 'noStory' | 'quota', { ask: string; why: string }> = {
      failed: { ask: '판정을 만들지 못했어요', why: '쓴 글은 그대로 있어요. 다시 시도해 주세요.' },
      noStory: { ask: '아직 낸 글이 없어요', why: '문진과 글을 내면 판정을 시작해요.' },
      quota: guest
        ? { ask: '이 기기의 판정은 이미 받았어요', why: '카카오로 보관하면 다른 이별을 한 번 더 판정받을 수 있어요.' }
        : { ask: '판정 횟수를 다 썼어요', why: '받은 판정은 그대로 다시 볼 수 있어요.' },
    };
    const t = text[view.kind];
    return (
      <PhoneFrame>
        <div className={styles.wrap}>
          <div className={styles.logo}>{BRAND}</div>
          <div className={wizard.head}>
            <h2 className={wizard.ask}>{t.ask}</h2>
            <p className={wizard.why}>{view.kind === 'failed' && view.message ? `${view.message} ${t.why}` : t.why}</p>
          </div>
          <div className={opening.foot}>
            {view.kind === 'failed' && (
              <button className={opening.cta} onClick={() => void run()}>
                다시 시도
              </button>
            )}
            {view.kind === 'noStory' && (
              <button className={opening.cta} onClick={() => navigate('/stories/new')}>
                글 쓰러 가기
              </button>
            )}
            {view.kind === 'quota' && guest && (
              <>
                {/* 글은 이미 이 사연에 들어가 있다 — 보관하면 이 사연으로 돌아와 판정을 이어 받는다 */}
                <KakaoLogin intent={{ kind: 'save', returnTo: `/stories/${storyId}` }} onError={setSaveError} />
                {saveError && <div className={opening.error}>{saveError}</div>}
              </>
            )}
            <button className={opening.quiet} onClick={() => navigate('/stories', { replace: true })}>
              받은 판정 보기
            </button>
          </div>
        </div>
      </PhoneFrame>
    );
  }

  const result = view.result;
  const verdict = result.reading?.report?.verdict ?? null;
  return (
    <PhoneFrame>
      <div className={styles.wrap}>
        {/* 머리 줄 — 맨 위 한 화면을 캡처한 한 장이 어디서 언제 나온 무엇인지 스스로 말하게.
            번호나 도장 같은 서류 흉내는 두지 않는다 */}
        <div className={styles.headRow}>
          <span>{BRAND} 재회 가능성 판정</span>
          {result.createdAt && <span>{result.createdAt.slice(0, 10).replace(/-/g, '.')}</span>}
        </div>
        <div className={styles.book}>
          {verdict ? (
            <VerdictBook verdict={verdict} />
          ) : (
            // 판정판 이전 저장분이나 근거 부족 안내 — 글만 보여 준다
            <p className={styles.plain}>{result.reason}</p>
          )}
        </div>

        {/* 보관 — 판정을 본 직후가 남기고 싶은 마음이 가장 큰 때다. 판정 앞에서 받지 않는다 */}
        {guest && (
          <div className={styles.save}>
            <KakaoLogin intent={{ kind: 'save', returnTo: `/stories/${storyId}` }} onError={setSaveError} />
            <p className={styles.saveNote}>보관하지 않으면 이 브라우저에서만 볼 수 있어요.</p>
            {saveError && <div className={opening.error}>{saveError}</div>}
          </div>
        )}
        {guest === false && (
          <p className={styles.savedNote}>
            보관했어요. 다른 기기에서는 첫 화면의 보관한 판정 보기로 열 수 있어요.
          </p>
        )}

        {result.createdAt && (
          <div className={styles.review}>
            <ReviewBlock storyId={storyId} resultKey={result.createdAt} />
          </div>
        )}

        <button className={`${opening.quiet} ${styles.another}`} onClick={() => navigate('/stories/new')}>
          다른 이별 판정받기
        </button>
      </div>
    </PhoneFrame>
  );
}
