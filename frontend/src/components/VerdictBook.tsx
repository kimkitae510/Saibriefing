import { useState } from 'react';
import type { ReadingVerdict, VerdictItem } from '../api/assessment';
import styles from './VerdictBook.module.css';

// 판정판 화면 — 등급과 게이지 아래에 판정 칸을 그린다. 유형은 따로 서는 상자가 아니라
// 가능성을 가른 첫 항목이라 올림이면 올리는 것 맨 위, 내림이면 걸리는 것 맨 위에 선다.
// 칸 표식 없이 저장된 판은 판정 글 문단을 그대로 그린다. [판정] 글이 있는 판은 근거 이름 목록, 판정 글 순이다 —
// 스크롤 전 한 화면(등급, 근거, 글의 첫머리)이 캡처 한 장으로도 읽히게.

const POSITIONS: { level: string; short: string }[] = [
  { level: 'VERY_LOW', short: '매우 낮음' },
  { level: 'LOW', short: '낮음' },
  { level: 'HIGH', short: '높음' },
  { level: 'VERY_HIGH', short: '매우 높음' },
];

const LEVEL_BY_WORD: Record<string, string> = {
  '매우 낮음': 'VERY_LOW',
  낮음: 'LOW',
  높음: 'HIGH',
  '매우 높음': 'VERY_HIGH',
};

// 칸 제목이 이미 방향을 말하므로 본문 끝의 "올림/내림"은 화면에서 뗀다.
const DIRECTION_TAIL = /\s*(올림|내림)(입니다)?[.。]?\s*$/;

// 첫 문장은 판단이라 밝게, 나머지 이유는 한 단계 낮춘다 — 접힌 두 줄이 판단 문장이 되게.
// 따옴표 안 마침표에서 끊기지 않게 닫는 따옴표까지 첫 문장에 넣는다.
function splitLead(text: string): [string, string] {
  const m = text.match(/^([\s\S]+?[.!?]['"”’]?)(?=\s|$)([\s\S]*)$/);
  return m ? [m[1], m[2].trim()] : [text, ''];
}

function CardBody({ text, clamp }: { text: string; clamp: boolean }) {
  const [lead, rest] = splitLead(text);
  return (
    <p className={clamp ? `${styles.cardBody} ${styles.cardPreview}` : styles.cardBody}>
      <span className={styles.cardLead}>{lead}</span>
      {rest ? ` ${rest}` : null}
    </p>
  );
}

// 판을 가른 첫 카드의 이름은 이별 유형(신뢰붕괴형, 환승형 같은)이라 그렇다고 밝혀 단다.
// 유형 이름을 쓰기 전 저장분은 첫 카드가 "충동형에 가까운 멈춤" 같은 구절이라 "형"으로 끝날 때만 단다.
// 모델이 "환승형 이별", "소진형과 신뢰붕괴형이 섞인 이별"처럼 꼬리를 붙여 오기도 해 떼고 본다.
const TYPE_NAME = /형$/;
const TYPE_TAIL = /(이 섞인)?\s*이별$/;

// 항목 하나가 카드 하나 — 예전 판독 카드처럼 접힌 채 두 줄만 보여 뒷내용을 궁금하게 하고,
// 누르면 전체가 열린다. 판을 가른 첫 항목만 펼친 채 시작한다. 이름 없는 옛 저장분은 접지 않는다.
function ItemCard({ item, lead }: { item: VerdictItem; lead: boolean }) {
  const [open, setOpen] = useState(lead);
  const typeName = item.name.replace(TYPE_TAIL, '');
  const title = lead && TYPE_NAME.test(typeName) ? `이별 유형 - ${typeName}` : item.name;
  const text = item.text.replace(DIRECTION_TAIL, '');
  if (!item.name) {
    return (
      <div className={styles.card}>
        <CardBody text={text} clamp={false} />
      </div>
    );
  }
  const toggle = () => setOpen((v) => !v);
  return (
    <div
      className={`${styles.card} ${styles.cardClickable}`}
      role="button"
      tabIndex={0}
      aria-expanded={open}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      }}
    >
      <div className={styles.cardTitle}>{title}</div>
      <CardBody text={text} clamp={!open} />
      <div className={styles.cardMore}>{open ? '접기' : '더 읽기'}</div>
    </div>
  );
}

function Items({ title, items, openFirst = false }: {
  title: string;
  items: VerdictItem[];
  openFirst?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <section className={styles.group}>
      <h3 className={styles.groupTitle}>{title}</h3>
      {items.map((it, i) => (
        <ItemCard key={i} item={it} lead={openFirst && i === 0} />
      ))}
    </section>
  );
}

// 한 판의 근거 이름 목록 — 본문을 다 읽기 전에 무엇이 올리고 내렸는지 훑게. 방향은 색이 아니라 줄 이름과 순서가 말한다.
// 한쪽이 비어도 줄을 지우지 않고 "없음"으로 둔다 — 줄이 통째로 없으면 빼 버린 것으로 읽히고,
// 낮은 판을 받은 사람이 가장 먼저 찾는 게 올리는 것 줄이다. 둘 다 비면 그리지 않는다.
function Grounds({ low, raises, blocks }: { low: boolean; raises: VerdictItem[]; blocks: VerdictItem[] }) {
  if (raises.length === 0 && blocks.length === 0) return null;
  const rows: [string, VerdictItem[]][] = low
    ? [['내리는 것', blocks], ['올리는 것', raises]]
    : [['올리는 것', raises], ['내리는 것', blocks]];
  return (
    <section className={styles.grounds}>
      {rows.map(([label, items]) => (
        <div key={label} className={styles.groundRow}>
          <span className={styles.groundLabel}>{label}</span>
          <span className={items.length > 0 ? styles.groundNames : styles.groundNone}>
            {items.length > 0 ? items.map((it) => it.name).join(', ') : '없음'}
          </span>
        </div>
      ))}
    </section>
  );
}

function Block({ title, text }: { title: string; text?: string }) {
  if (!text) return null;
  return (
    <section className={styles.group}>
      <h3 className={styles.groupTitle}>{title}</h3>
      <p className={styles.para}>{text}</p>
    </section>
  );
}

export function VerdictBook({ verdict }: { verdict: ReadingVerdict }) {
  const level = LEVEL_BY_WORD[verdict.grade ?? ''] ?? 'LOW';
  const low = level === 'LOW' || level === 'VERY_LOW';
  // 재시작 전 저장분은 모양이 달라 body가 없을 수 있다 — 비어도 등급만은 그린다.
  const body = typeof verdict.body === 'string' ? verdict.body : '';
  const sectioned = Boolean(verdict.typeName || verdict.raises?.length || verdict.conclusion);
  const typeItem: VerdictItem[] = verdict.typeName
    ? [{ name: verdict.typeName, text: verdict.typeText ?? '' }]
    : [];
  // 유형 방향은 유동적 — 올림이면 올리는 것 맨 위, 내림이면 걸리는 것 맨 위, 갈리면 따로 맨 앞에 선다.
  const dir = verdict.typeDirection ?? '';
  const raises = [...(dir === '올림' ? typeItem : []), ...(verdict.raises ?? [])];
  const blocks = [...(dir === '내림' ? typeItem : []), ...(verdict.blocks ?? [])];
  const typeAlone = dir === '' ? typeItem : [];
  const paras = body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  // 결론 첫 문단은 이 사연을 꿰는 한 줄이라 게이지 바로 아래로 올린다 — 판정이 무엇인지
  // 맨 아래까지 내려가야 알던 것을 첫 화면에서 읽게. 아래 결론 칸에는 나머지만 남겨 겹치지 않게 한다.
  const conclusionParas = (verdict.conclusion ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const conclusionRest = conclusionParas.slice(1).join('\n\n');
  // 한 판은 판정 글이 통째로 본문이다. 첫 문단은 한 줄이 아니라 문단 하나로 오기 때문에 통째로 키우면
  // 굵은 글자 벽이 된다 — 근거를 등급 바로 아래에 두고, 글은 첫 문장만 밝게 세운다.
  const judgmentParas = (verdict.judgment ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const onePiece = judgmentParas.length > 0;
  const headline = onePiece ? judgmentParas[0] : sectioned ? conclusionParas[0] : undefined;
  const short = POSITIONS.find((p) => p.level === level)?.short ?? verdict.grade;
  return (
    <article className={styles.book}>
      {/* 답(등급)이 화면에서 가장 큰 글자다. 무엇의 등급인지는 화면 머리 줄이 말한다.
          게이지는 글자를 되풀이하는 그림이 아니라 넷 중 어느 자리인지를 보여 주는 것이라 얇게 둔다 —
          "낮음"만 봐서는 그 아래 칸이 하나 더 있다는 걸 모르고, 캡처를 받아 보는 사람은 더 모른다.
          켜진 칸만 보라고, 라벨은 흰 글자로 둬서 보라가 두 번 소리치지 않게 한다 */}
      <header className={styles.head}>
        <div className={styles.grade}>{short}</div>
        <div className={styles.segs}>
          {POSITIONS.map(({ level: l }) => (
            <span key={l} className={l === level ? `${styles.seg} ${styles.segOn}` : styles.seg} />
          ))}
        </div>
        <div className={styles.labels}>
          {POSITIONS.map(({ level: l, short: s }) => (
            <span key={l} className={l === level ? styles.labelOn : undefined}>
              {s}
            </span>
          ))}
        </div>
        {/* 확신(높음/중간/낮음)과 "무엇 없이 읽었는지"는 화면에 내지 않는다 — 판정 바로 아래 붙으면
            확신도 없이 말하는 판정으로 읽히고, 판정이 한 번이라 알아도 더할 길이 없다. 빠진 것을
            챙기는 자리는 판정 전 글칸이다. 확신 값은 저장분에 남아 내부 지표로만 쓴다 */}
      </header>

      {onePiece ? (
        <>
          <div className={styles.basis}>
            <Grounds low={low} raises={verdict.raises ?? []} blocks={verdict.blocks ?? []} />
            {/* 사연자가 실제로 묻는 건 "연락해도 되나"인데 판정 글은 거기에 답하지 않는다. 본문에서 그 말을
                찾다 닫게 두지 않고 무엇을 판정했는지를 근거 바로 아래에 적는다 — 본문 끝에 두면 변명으로 읽힌다 */}
            <p className={styles.scope}>재회 가능성만 판정해요. 연락할지는 다루지 않아요.</p>
          </div>
          <section className={styles.body}>
            {judgmentParas.map((p, i) => {
              const [lead, rest] = i === 0 ? splitLead(p) : ['', p];
              return (
                <p key={i} className={styles.para}>
                  {lead && <span className={styles.paraLead}>{lead}</span>}
                  {lead && rest ? ` ${rest}` : rest}
                </p>
              );
            })}
          </section>
        </>
      ) : sectioned ? (
        <>
          {headline ? <p className={styles.headline}>{headline}</p> : null}
          <Items title="이별 유형" items={typeAlone} openFirst />
          {/* 등급을 만든 쪽이 먼저 — 낮은 판은 내리는 것부터. 그 첫 카드가 판을 가른 항목이라 펼쳐 둔다 */}
          {low ? (
            <>
              <Items title="가능성을 내리는 것" items={blocks} openFirst={typeAlone.length === 0} />
              <Items title="가능성을 올리는 것" items={raises} />
            </>
          ) : (
            <>
              <Items title="가능성을 올리는 것" items={raises} openFirst={typeAlone.length === 0} />
              <Items title="가능성을 내리는 것" items={blocks} />
            </>
          )}
          <Block title="결론" text={conclusionRest} />
          <Block title="사연 안에서 못 보고 있는 것" text={verdict.blindSpot} />
          <Block title="지금 사연자님이 할 수 있는 것" text={verdict.canDo} />
        </>
      ) : (
        <section className={styles.body}>
          {paras.map((p, i) => (
            <p key={i} className={styles.para}>{p}</p>
          ))}
        </section>
      )}
    </article>
  );
}
