import { useState } from 'react';
import { TermsContent } from './TermsContent';
import { PrivacyContent } from './PrivacyContent';
import wizard from './IntakeWizard.module.css';
import opening from './Opening.module.css';
import social from './SocialLogin.module.css';
import styles from './ConsentStep.module.css';

// 판정까지 로그인이 없어서 동의는 글을 다 쓴 뒤, 서버로 보내기 직전 여기서 받는다.
// 개인정보와 민감정보(이별 이야기)는 법상 따로 동의받아야 해서 필수가 셋이다. AI 참고 고지는
// 약관 맨 앞의 면책 고지와 같은 글이라 약관 줄이 함께 받는다.
// 선택(사례로 쓰기)은 "필수 모두 동의"에 묶지 않는다 — 한 번에 눌러 모르는 채 동의하게 된다.
export const REQUIRED_CONSENTS = {
  terms: ['TERMS', 'DISCLAIMER'],
  privacy: ['PRIVACY'],
  sensitive: ['SENSITIVE'],
} as const;
export const CASE_USE_CONSENT = 'CASE_USE';

type Required = keyof typeof REQUIRED_CONSENTS;
type Doc = 'terms' | 'privacy';

export interface ConsentState {
  terms: boolean;
  privacy: boolean;
  sensitive: boolean;
  caseUse: boolean;
}

export const NO_CONSENT: ConsentState = { terms: false, privacy: false, sensitive: false, caseUse: false };

export function consentList(state: ConsentState): string[] {
  const out: string[] = [];
  (Object.keys(REQUIRED_CONSENTS) as Required[]).forEach((k) => {
    if (state[k]) out.push(...REQUIRED_CONSENTS[k]);
  });
  if (state.caseUse) out.push(CASE_USE_CONSENT);
  return out;
}

const allRequired = (s: ConsentState) => s.terms && s.privacy && s.sensitive;

function Mark({ on }: { on: boolean }) {
  return on ? (
    <svg className={styles.mark} width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12.5l4.2 4.2L19 7" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <span className={styles.ring} aria-hidden="true" />
  );
}

export function ConsentStep({
  value,
  onChange,
  saved,
  busy,
  error,
  onSubmit,
  onBack,
}: {
  value: ConsentState;
  onChange: (next: ConsentState) => void;
  saved: boolean; // 쓴 글이 이 기기에 저장됐는지 — 저장됐을 때만 그렇다고 적는다
  busy: boolean;
  error: string;
  onSubmit: () => void;
  onBack: () => void;
}) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const ready = allRequired(value);

  function row(key: keyof ConsentState, title: string, sub?: string, view?: Doc) {
    const on = value[key];
    return (
      <div className={styles.row}>
        <button
          type="button"
          className={styles.toggle}
          aria-pressed={on}
          onClick={() => onChange({ ...value, [key]: !on })}
        >
          <span className={styles.text}>
            <span className={on ? styles.titleOn : styles.title}>{title}</span>
            {sub && <span className={styles.sub}>{sub}</span>}
          </span>
          <Mark on={on} />
        </button>
        {/* 내용 보기는 라우트가 아니라 시트다 — 화면을 옮기면 쓰던 글을 두고 떠나는 것처럼 보인다 */}
        {view && (
          <button type="button" className={styles.view} onClick={() => setDoc(view)}>
            내용 보기
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={wizard.wrap}>
      <div className={`${wizard.head} ${wizard.rise}`}>
        <h2 className={wizard.ask}>판정 전에 동의가 필요해요</h2>
        <p className={wizard.why}>필수 3개, 선택 1개. 동의하면 바로 판정을 시작해요.</p>
      </div>

      <div className={`${styles.list} ${wizard.riseLate}`}>
        <div className={styles.row}>
          <button
            type="button"
            className={styles.toggle}
            aria-pressed={ready}
            onClick={() => {
              const next = !ready;
              onChange({ ...value, terms: next, privacy: next, sensitive: next });
            }}
          >
            <span className={ready ? styles.titleOn : styles.allTitle}>필수 항목 모두 동의</span>
            <Mark on={ready} />
          </button>
        </div>
        {row('terms', '이용약관 (필수)', 'AI가 만든 판정은 참고 정보라는 고지를 포함해요.', 'terms')}
        {row('privacy', '개인정보 수집과 이용 (필수)', undefined, 'privacy')}
        {row('sensitive', '이별 이야기 수집과 이용 (필수)', '민감할 수 있는 정보예요. 판정을 만드는 데만 써요.', 'privacy')}
        <div className={styles.gap} />
        {row(
          'caseUse',
          '알아볼 수 없게 바꿔 사례로 쓰기 (선택)',
          '이름, 장소, 날짜를 바꿔 다른 사람 판정의 사례로 써요. 안 해도 판정은 같아요.',
        )}
      </div>

      {error && <div className={opening.error}>{error}</div>}
      <div className={opening.foot}>
        <button className={opening.cta} onClick={onSubmit} disabled={!ready || busy}>
          {busy ? '보내는 중…' : '동의하고 판정 받기'}
        </button>
        {/* 글을 다 쓰고 나서 만나는 화면이라 글이 볼모처럼 느껴진다 — 뒤로 가도 닫아도 남아 있다는 사실을 적는다 */}
        {saved && <div className={styles.kept}>쓴 글은 이 기기에 저장돼 있어요.</div>}
        <button className={opening.quiet} onClick={onBack} disabled={busy}>
          이전
        </button>
      </div>

      {doc && (
        <div className={social.sheetOverlay} onClick={() => setDoc(null)}>
          <div className={`${social.sheet} ${styles.docSheet}`} onClick={(e) => e.stopPropagation()}>
            {doc === 'terms' ? <TermsContent /> : <PrivacyContent />}
            <button type="button" className={opening.cta} onClick={() => setDoc(null)}>
              닫기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
