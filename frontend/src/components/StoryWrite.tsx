import { useEffect, useRef, useState } from 'react';
import { PARTNER_SAID_FORGOT } from './IntakeWizard';
import type { PartnerSaidSkip } from '../utils/storyDraft';
import wizard from './IntakeWizard.module.css';
import opening from './Opening.module.css';
import styles from './StoryWrite.module.css';

// 서버 StorySubmitRequest의 상한과 같다. 글자 수는 75%부터 보인다 — 처음부터 숫자가 있으면
// "이만큼 써야 하나"로 읽혀 짧게 쓰던 사람이 숙제를 받는다.
export const STORY_MAX = 4000;
export const PARTNER_SAID_MAX = 2000;
const COUNT_FROM = 0.75;

// 안내는 칸 안의 흐린 예시가 아니라 칸 위에 고정된 줄이다 — 쓰기 시작하면 사라지는 예시는
// 쓰는 동안 다시 볼 수가 없고, 써 둔 글을 붙여 넣은 사람은 빠진 게 있는지 견줄 데가 없다.
const GUIDES = [
  '왜 헤어졌는지, 헤어지기 전 몇 주는 어땠는지',
  '헤어진 뒤 누가 먼저 연락했는지, 무슨 말이 오갔는지',
];

function Counter({ length, max }: { length: number; max: number }) {
  if (length < max * COUNT_FROM) return null;
  return (
    <span className={length >= max ? styles.countFull : styles.count}>
      {length.toLocaleString()} / {max.toLocaleString()}
    </span>
  );
}

// 칸이 글 길이를 따라 자란다 — 칸 안에서 스크롤하면 앞에 쓴 걸 다시 보기 어렵다.
function useAutoHeight(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return ref;
}

export interface StoryWritePatch {
  text?: string;
  partnerWords?: string;
  partnerSaid?: string;
  partnerSaidSkip?: PartnerSaidSkip;
}

export function StoryWrite({
  said,
  text,
  partnerWords,
  onChange,
  saved,
  finalLabel,
  busy,
  error,
  onNext,
  onBack,
}: {
  // 그 사람이 한 말 칸. 물음과 말 없었던 사람의 답은 문진 답에 따라 문구가 달라 부모가 정해 준다
  said: { ask: string; silentLabel: string; text: string; skip: PartnerSaidSkip };
  text: string;
  partnerWords: string;
  onChange: (patch: StoryWritePatch) => void;
  saved: boolean; // 이 기기에 임시저장이 됐는지 — 실패하면 "저장됨"을 띄우지 않는다
  finalLabel: string; // 동의가 남았으면 "다음", 아니면 바로 판정
  busy: boolean;
  error: string;
  onNext: () => void;
  onBack: () => void;
}) {
  const [pasteOpen, setPasteOpen] = useState(partnerWords.trim() !== '');
  const saidRef = useAutoHeight(said.text);
  const storyRef = useAutoHeight(text);
  const pasteRef = useAutoHeight(partnerWords);

  const saidDone = said.text.trim() !== '' || said.skip !== '';
  const storyDone = text.trim() !== '';

  // "저장됨"은 쓰기를 멈췄을 때만 잠깐 — 칠 때마다 깜박이면 글보다 그 글자를 보게 된다.
  const [showSaved, setShowSaved] = useState(false);
  useEffect(() => {
    if (!saved || (!text && !partnerWords && !said.text)) return;
    const on = window.setTimeout(() => setShowSaved(true), 800);
    const off = window.setTimeout(() => setShowSaved(false), 2800);
    return () => {
      window.clearTimeout(on);
      window.clearTimeout(off);
      setShowSaved(false);
    };
  }, [text, partnerWords, said.text, saved]);

  const skips: { value: PartnerSaidSkip; label: string }[] = [
    { value: 'FORGOT', label: PARTNER_SAID_FORGOT },
    { value: 'SILENT', label: said.silentLabel },
  ];

  return (
    <div className={wizard.wrap}>
      <div className={wizard.top}>
        <div className={wizard.progress}>
          <div className={wizard.progressFill} style={{ width: '100%' }} />
        </div>
        <div className={`${wizard.count} ${showSaved ? styles.saved : styles.savedHidden}`}>저장됨</div>
      </div>

      <div className={`${wizard.head} ${wizard.rise}`}>
        <h2 className={wizard.ask}>사연을 써 주세요</h2>
      </div>

      <div className={wizard.riseLate}>
        {/* 그 사람이 한 말은 따로 칸으로 받는다 — 글에서 빠지면 판정이 붙잡을 말이 없어 좋은 쪽으로
            기운다. 이 칸에서 막히는 사람이 없게, 기억이 안 나거나 말이 없었던 것도 답으로 받는다 */}
        <div className={styles.field}>
          <div className={styles.fieldLabel}>{said.ask}</div>
          <div className={styles.fieldHint}>기억나는 대로, 들은 말 그대로 써 주세요.</div>
          <label className={styles.storyBox}>
            <textarea
              ref={saidRef}
              className={`${styles.textarea} ${styles.saidArea}`}
              value={said.text}
              maxLength={PARTNER_SAID_MAX}
              autoFocus
              aria-label={said.ask}
              // 쓰기 시작하면 고른 답은 풀린다 — 답은 둘 중 하나만 간다
              onChange={(e) => onChange({ partnerSaid: e.target.value, partnerSaidSkip: '' })}
            />
          </label>
          {/* 글이 있는 동안에는 고르는 답을 숨긴다 — 쓴 말과 "기억이 안 나요"가 같이 켜져 보이면 어느 쪽이 가는지 모른다 */}
          {said.text.trim() === '' ? (
            <div className={styles.skips}>
              {skips.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  className={said.skip === s.value ? `${styles.skip} ${styles.skipOn}` : styles.skip}
                  aria-pressed={said.skip === s.value}
                  onClick={() => onChange({ partnerSaidSkip: said.skip === s.value ? '' : s.value })}
                >
                  {s.label}
                </button>
              ))}
            </div>
          ) : (
            <div className={styles.meta}>
              <span />
              <Counter length={said.text.length} max={PARTNER_SAID_MAX} />
            </div>
          )}
        </div>

        <div className={styles.field}>
          <div className={styles.fieldLabel}>있었던 일</div>
          <div className={styles.guides}>
            {GUIDES.map((g) => (
              <div key={g}>{g}</div>
            ))}
          </div>
          <label className={styles.storyBox}>
            <textarea
              ref={storyRef}
              className={styles.textarea}
              value={text}
              maxLength={STORY_MAX}
              aria-label="있었던 일"
              onChange={(e) => onChange({ text: e.target.value })}
            />
          </label>
          <div className={styles.meta}>
            <span>여기 쓴 내용만 보고 판정해요.</span>
            <Counter length={text.length} max={STORY_MAX} />
          </div>
        </div>

        {pasteOpen ? (
          <div className={styles.paste}>
            <div className={styles.pasteLabel}>그 사람이 보낸 말</div>
            <div className={styles.pasteHint}>카톡이나 문자를 그대로 붙여 넣어도 돼요.</div>
            <label className={`${styles.storyBox} ${styles.pasteBox}`}>
              <textarea
                ref={pasteRef}
                className={`${styles.textarea} ${styles.pasteArea}`}
                value={partnerWords}
                maxLength={STORY_MAX}
                autoFocus
                aria-label="그 사람이 보낸 말"
                onChange={(e) => onChange({ partnerWords: e.target.value })}
              />
            </label>
            <div className={styles.meta}>
              <span />
              <Counter length={partnerWords.length} max={STORY_MAX} />
            </div>
          </div>
        ) : (
          <button type="button" className={styles.pasteOpen} onClick={() => setPasteOpen(true)}>
            카톡이나 문자 붙여 넣기 (선택)
          </button>
        )}
      </div>

      {error && <div className={opening.error}>{error}</div>}
      {/* 버튼은 하단에 고정하지 않는다 — 키보드 위에 뜨면 글칸을 가린다 */}
      <div className={`${opening.foot} ${styles.foot}`}>
        {/* 버튼이 왜 안 눌리는지를 말해 준다 — 아래 칸만 채우고 내려온 사람은 위 칸이 비었다는 걸 모른다 */}
        {storyDone && !saidDone && (
          <div className={styles.missing}>
            맨 위 칸이 비어 있어요. 기억이 안 나면 "{PARTNER_SAID_FORGOT}"를 골라 주세요.
          </div>
        )}
        <button className={opening.cta} onClick={onNext} disabled={!storyDone || !saidDone || busy}>
          {busy ? '보내는 중…' : finalLabel}
        </button>
        {/* 한 번뿐이라는 규칙은 여기 한 곳에만 적는다. "못 고친다"를 앞세우면 버튼을 못 누르는
            사람이 생겨서, 내기 전까지는 고칠 수 있다는 쪽을 먼저 말한다 */}
        <div className={styles.once}>내기 전까지는 고칠 수 있어요. 판정은 사연 하나에 한 번이에요.</div>
        <button className={opening.quiet} onClick={onBack} disabled={busy}>
          이전
        </button>
      </div>
    </div>
  );
}
