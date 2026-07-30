import type {
  BreakupInitiator,
  ContactMode,
  ContactPoint,
  PartnerNewRelation,
  PausePlan,
  PriorReunion,
  PriorReunionPath,
  RelationState,
  RepeatBreakupPattern,
  StoryIntake,
} from '../api/intake';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EMPTY_INTAKE } from '../api/intake';
import styles from './IntakeWizard.module.css';

// 사연을 받기 전에 한 장씩 넘기며 받는 것들. 사연자가 글에 스스로 안 쓰는데 판정이 쓰는 닫힌 사실만 묻는다 —
// 곁의 사람, 지난 재회, 다시 마주칠 접점은 긴 글에서도 대부분 빠지고, 만난 기간과 누가 끝냈는지는
// 짧게 쓰는 사람이 먼저 떨군다. 판정이 한 번이라 여기서 빠진 것은 되돌릴 길이 없다.
// 끝낸 까닭, 붙잡았을 때의 반응, 이별 직전의 변화는 보기로 묻지 않는다 — 사연자의 해석이 고른 보기로
// 굳어 판정이 그대로 받게 된다. 그건 글로 받는다. 나이와 성별은 판정이 거의 쓰지 않아 묻지 않는다.
// 건너뛰기는 없다. 모르면 "잘 모르겠어요"가 답이다 — 비운 칸은 판정 입력에서 줄째 빠져
// "모름"과 "해당 없음"을 판정이 못 가른다.

export type StepId = 'relation' | 'dating' | 'pausePlan' | 'since' | 'initiator' | 'contactMode'
  | 'partnerHasNew' | 'priorReunion' | 'priorPath' | 'repeatPattern' | 'contactPoints';

export type DatingUnit = 'MONTH' | 'YEAR';

// 숫자를 문자열로 들고 있는다 — number로 받으면 "1"을 지우는 중간 상태가 0으로 굳어,
// 안 지워지는 칸이 된다.
export interface IntakeDraft {
  relationState: RelationState | null;
  datingValue: string;
  datingUnit: DatingUnit | null;
  pausePlan: PausePlan | null;
  sinceValue: string;
  sinceUnit: SinceUnit;
  initiator: BreakupInitiator | null;
  contactMode: ContactMode | null;
  partnerHasNew: PartnerNewRelation | null;
  priorReunion: PriorReunion | null;
  priorReunionPath: PriorReunionPath | null;
  repeatBreakupPattern: RepeatBreakupPattern | null;
  contactPoints: ContactPoint[];
  // "기타"를 고른 칸의 직접 입력. 키는 칸 이름. 기타를 풀면 글은 남겨두되 안 보낸다.
  otherAnswers: Record<string, string>;
}

// 경과 기본 단위는 일이다 — 핵심 사연자는 이별 1~4주라, 개월을 기본으로 두면 "9"를 친 사람이
// 9개월로 저장된다(판정이 한 번이라 되돌릴 수 없다).
// 만난 기간은 기본 단위를 두지 않는다 — 몇 달 만난 사람과 몇 년 만난 사람이 섞여 있어 어느 쪽을
// 기본으로 둬도 "2"가 2개월이나 2년으로 잘못 굳는다. 단위를 직접 골라야 넘어간다.
export const EMPTY_DRAFT: IntakeDraft = {
  relationState: null,
  datingValue: '',
  datingUnit: null,
  pausePlan: null,
  sinceValue: '',
  sinceUnit: 'DAY',
  initiator: null,
  contactMode: null,
  partnerHasNew: null,
  priorReunion: null,
  priorReunionPath: null,
  repeatBreakupPattern: null,
  contactPoints: [],
  otherAnswers: {},
};

// 가지가 열리는 조건. 여기 한 곳에서만 판단한다 — 단계 목록과 저장 둘 다 이걸 본다.
// 목록만 보고 저장을 안 거르면, 답을 바꿔 가지가 닫힌 뒤에도 옛 가지 답이 서버로 간다.
const asksPause = (d: IntakeDraft) => d.relationState === 'ON_BREAK';
const asksPriorPath = (d: IntakeDraft) => d.priorReunion === 'ONCE' || d.priorReunion === 'MANY';

// 관계 상태는 경과보다 앞이다 — "헤어진 지"를 물을지 "시간을 갖기 시작한 지"를 물을지가 여기서 갈린다.
// 지난 재회의 가지는 둘이다 — 어떻게 다시 만났는지와 이번도 같은 이유인지. 접점은 맨 끝에 둔다:
// 여러 개를 고르는 유일한 장이라 고르면 넘어가는 흐름 한가운데 두면 손이 걸린다.
export function intakeSteps(draft: IntakeDraft): StepId[] {
  const steps: StepId[] = ['relation', 'dating'];
  if (asksPause(draft)) steps.push('pausePlan');
  steps.push('since', 'initiator', 'contactMode', 'partnerHasNew', 'priorReunion');
  if (asksPriorPath(draft)) steps.push('priorPath', 'repeatPattern');
  steps.push('contactPoints');
  return steps;
}

// 첫 화면이 길이를 미리 말할 때 쓰는 값. 기본 여덟에 시간 갖기 가지 하나, 지난 재회 가지 둘이
// 붙는다 — intakeSteps를 고치면 같이 고친다.
export const STEP_RANGE = '8~11';

// 이어서 쓸 때 돌아갈 자리. 다 답했으면 단계 수를 돌려준다(글 장으로 간다는 뜻).
export function firstOpenStep(draft: IntakeDraft): number {
  const steps = intakeSteps(draft);
  const open = steps.findIndex((id) => !answered(id, draft));
  return open === -1 ? steps.length : open;
}

// 경과는 숫자 한 칸과 단위 하나로 받는다. 사람이 말하는 단위 그대로 받고 일 수로는 여기서만 접는다.
// 개월과 년은 30일, 365일 근사 — 판정이 보는 경계(5주, 1개월, 3개월)를 가르기엔 충분하다.
export type SinceUnit = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';
const SINCE_UNITS: { value: SinceUnit; label: string; days: number }[] = [
  { value: 'DAY', label: '일', days: 1 },
  { value: 'WEEK', label: '주', days: 7 },
  { value: 'MONTH', label: '개월', days: 30 },
  { value: 'YEAR', label: '년', days: 365 },
];
const sinceUnit = (unit: SinceUnit) => SINCE_UNITS.find((u) => u.value === unit) ?? SINCE_UNITS[0];

function sinceToDays(value: string, unit: SinceUnit): number | null {
  if (value === '') return null;
  return (Number(value) || 0) * sinceUnit(unit).days;
}

const DATING_UNITS: { value: DatingUnit; label: string; months: number }[] = [
  { value: 'MONTH', label: '개월', months: 1 },
  { value: 'YEAR', label: '년', months: 12 },
];

// 서버 상한(720개월)을 넘는 숫자는 상한으로 접는다 — 그대로 보내면 문진 저장이 거절돼 판정까지 못 간다.
function datingToMonths(value: string, unit: DatingUnit | null): number | null {
  if (value === '' || unit === null) return null;
  const months = Math.round((Number(value) || 0) * (unit === 'YEAR' ? 12 : 1));
  return Math.min(720, Math.max(0, months));
}

export function draftToIntake(draft: IntakeDraft): StoryIntake {
  return {
    ...EMPTY_INTAKE,
    relationState: draft.relationState,
    datingMonths: datingToMonths(draft.datingValue, draft.datingUnit),
    pausePlan: asksPause(draft) ? draft.pausePlan : null,
    daysSinceBreakup: sinceToDays(draft.sinceValue, draft.sinceUnit),
    initiator: draft.initiator,
    contactMode: draft.contactMode,
    partnerHasNew: draft.partnerHasNew,
    priorReunion: draft.priorReunion,
    priorReunionPath: asksPriorPath(draft) ? draft.priorReunionPath : null,
    repeatBreakupPattern: asksPriorPath(draft) ? draft.repeatBreakupPattern : null,
    contactPoints: draft.contactPoints,
    otherAnswers: activeOthers(draft),
  };
}

// 기타를 고른 채로 있는 칸의 글만 보낸다. 보기를 바꿔 기타가 풀렸거나 가지가 닫힌 칸의 글은
// 화면에는 남아 있어도 서버로 안 간다.
function activeOthers(draft: IntakeDraft): Record<string, string> {
  const picked: Record<string, string | null> = {
    relationState: draft.relationState,
    pausePlan: asksPause(draft) ? draft.pausePlan : null,
    initiator: draft.initiator,
    contactMode: draft.contactMode,
    partnerHasNew: draft.partnerHasNew,
    priorReunion: draft.priorReunion,
    priorReunionPath: asksPriorPath(draft) ? draft.priorReunionPath : null,
    repeatBreakupPattern: asksPriorPath(draft) ? draft.repeatBreakupPattern : null,
  };
  const out: Record<string, string> = {};
  for (const [field, value] of Object.entries(picked)) {
    const text = (draft.otherAnswers[field] ?? '').trim();
    if (value === 'OTHER' && text) out[field] = text;
  }
  return out;
}

type Option<T extends string> = { value: T; label: string };

// 보기 문구는 화면에만 있다. 저장값은 서버 enum 이름이라 문구를 고쳐도 데이터는 안 흔들린다.
// 목록 끝은 "잘 모르겠어요"와 "기타"다. 모름을 안 두면 아무 보기나 고르고 그게 사실로 저장되며,
// 기타를 안 두면 보기에 없는 상황이 가장 비슷한 보기로 뭉개진다.
const UNSURE_OTHER = [
  { value: 'UNSURE', label: '잘 모르겠어요' },
  { value: 'OTHER', label: '기타' },
] as const;
const UNKNOWN_OTHER = [
  { value: 'UNKNOWN', label: '잘 모르겠어요' },
  { value: 'OTHER', label: '기타' },
] as const;

const RELATION_STATES: Option<RelationState>[] = [
  { value: 'BROKEN_UP', label: '헤어졌어요' },
  { value: 'ON_BREAK', label: '시간을 갖는 중이에요' },
  // 애매함은 모름이 아니라 그 자체가 정보다 — 헤어지자는 말 없이 끊긴 사이가 여기다
  { value: 'UNCLEAR', label: '헤어진 건지 애매해요' },
  { value: 'OTHER', label: '기타' },
];

const PAUSE_PLANS: Option<PausePlan>[] = [
  { value: 'NONE_SET', label: '기간을 정하지 않았어요' },
  { value: 'WITHIN_TWO_WEEKS', label: '2주 안' },
  { value: 'ABOUT_A_MONTH', label: '한 달 정도' },
  { value: 'LONGER', label: '한 달보다 길게' },
  ...UNSURE_OTHER,
];

const INITIATORS: Option<BreakupInitiator>[] = [
  { value: 'PARTNER', label: '그 사람이' },
  { value: 'SELF', label: '내가' },
  // 겉으로는 내가 통보한 이별인데 구도는 상대 통보인 판
  { value: 'PUSHED', label: '말은 내가 꺼냈지만 그 사람이 그렇게 만들었어요' },
  ...UNKNOWN_OTHER,
];

// 누가 먼저 연락하는지가 판정을 가르므로 "가끔 주고받음" 하나로 접지 않는다.
const CONTACT_MODES: Option<ContactMode>[] = [
  { value: 'BLOCKED', label: '차단됐어요' },
  { value: 'READ_NO_REPLY', label: '보냈는데 읽고 답이 없어요' },
  { value: 'NONE', label: '서로 연락하지 않아요' },
  { value: 'I_INITIATE', label: '내가 보내면 답은 와요' },
  { value: 'PARTNER_REACHES', label: '그 사람이 먼저 연락해 와요' },
  { value: 'MUTUAL', label: '서로 주고받아요' },
  ...UNKNOWN_OTHER,
];

// "없음"과 "모름"을 반드시 가른다 — 확인 안 된 것을 없음으로 저장하면 판정이 유리한 쪽으로
// 조용히 기운다. 정황만 본 판은 확인과도 모름과도 다르다. 사귀지 않아도 곁에 드나드는 사람은
// 따로 받는다 — 판정은 이름 없는 사이도 곁의 사람으로 치는데, 연인이 있느냐고만 물으면 "없다"가 된다.
const PARTNER_NEW: Option<PartnerNewRelation>[] = [
  { value: 'CONFIRMED', label: '사귀는 사람이 생긴 걸 확인했어요' },
  { value: 'CLOSE', label: '사귀진 않지만 가까이 지내는 사람이 있어요' },
  { value: 'SUSPECTED', label: '확인은 못 했고 정황만 있어요' },
  { value: 'DENIED', label: '없는 걸 확인했어요' },
  { value: 'UNKNOWN', label: '잘 모르겠어요' },
];

const PRIOR_REUNIONS: Option<PriorReunion>[] = [
  { value: 'NONE', label: '없어요, 이번이 처음이에요' },
  { value: 'ONCE', label: '한 번 있어요' },
  { value: 'MANY', label: '두 번 이상 있어요' },
];

const PRIOR_PATHS: Option<PriorReunionPath>[] = [
  { value: 'PARTNER_RETURNED', label: '그 사람이 먼저 연락해서' },
  { value: 'I_HELD_ON', label: '내가 붙잡아서' },
  { value: 'DRIFTED_BACK', label: '자연스럽게 다시 닿아서' },
  { value: 'UNSURE', label: '잘 모르겠어요' },
];

const REPEAT_PATTERNS: Option<RepeatBreakupPattern>[] = [
  { value: 'SAME_ISSUE', label: '같은 문제로 헤어졌어요' },
  { value: 'DIFFERENT', label: '이번엔 다른 이유예요' },
  ...UNSURE_OTHER,
];

// 없음은 맨 아래에 두고 다른 보기와 함께 고를 수 없다.
const CONTACT_POINTS: Option<ContactPoint>[] = [
  { value: 'SCHOOL_OR_WORK', label: '같은 학교나 직장이에요' },
  { value: 'NEIGHBORHOOD', label: '같은 동네에 살아요' },
  { value: 'MUTUAL_FRIENDS', label: '같이 아는 친구 모임이 있어요' },
  { value: 'SCHEDULED', label: '만나기로 잡힌 일정이 있어요' },
  { value: 'UNSETTLED', label: '돌려줄 물건이나 정리할 게 남았어요' },
  { value: 'NONE', label: '마주칠 일이 없어요' },
];

// 고른 표시(체크)가 눈에 들어올 만큼은 머물고 넘어간다. 180이면 표시가 뜨기 전에 화면이 바뀐다.
const ADVANCE_DELAY = 260;

// 고른 줄의 표시. 색 조각으로 줄을 칠하지 않고 오른쪽 끝에 얇은 체크 하나 — iOS 목록의 선택 문법이다.
function Check() {
  return (
    <svg className={styles.check} width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12.5l4.2 4.2L19 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// 질문은 보기를 소리 내어 읽었을 때 그대로 답이 되게 쓴다. 보조 줄은 이 답에 따라 판정이 무엇을
// 다르게 보는지를 그 질문의 보기를 예로 들어 말한다 — 왜 묻는지가 납득돼야 성의 있게 고른다.
// 중요하다는 주장만 하는 줄은 쓰지 않고, 어느 답이 유리한지도 적지 않는다(유리한 쪽을 알면 그쪽을
// 고른다). 고르는 기준이 필요하면 뒤에 한 문장으로 붙인다.
const TEXT: Record<StepId, { ask: string; why: string }> = {
  relation: {
    ask: '지금 그 사람과 어떤 상태예요?',
    why: '',
  },
  dating: {
    ask: '그 사람과 얼마나 만났어요?',
    why: '만난 기간이 길수록 헤어진 뒤에도 남는 게 있는지를 따로 봐요. 대략이어도 돼요.',
  },
  pausePlan: {
    ask: '시간을 얼마 동안 갖기로 했어요?',
    why: '기간을 정한 것과 정하지 않은 것은 다르게 봐요.',
  },
  since: {
    ask: '헤어진 지 얼마나 됐어요?',
    why: '일주일째의 침묵과 석 달째의 침묵은 가능성을 다르게 읽어요.',
  },
  initiator: {
    ask: '누가 먼저 헤어지자고 했어요?',
    why: '끝내자고 한 쪽이 누구냐에 따라 그 뒤의 연락과 침묵이 뜻하는 게 달라져요.',
  },
  contactMode: {
    ask: '지금 그 사람과 연락이 돼요?',
    why: '차단, 읽고 답 없음, 답은 오는 것을 각각 다른 상태로 봐요. 가장 최근 상태로 골라 주세요.',
  },
  partnerHasNew: {
    ask: '그 사람 곁에 다른 사람이 있어요?',
    why: '확인한 것과 정황만 있는 것을 다르게 봐요. 확인 못 했으면 잘 모르겠어요를 골라 주세요.',
  },
  priorReunion: {
    ask: '이 사람과 헤어졌다가 다시 만난 적이 있어요?',
    why: '전에 돌아온 적이 있는 사이인지에 따라 이번 이별을 다르게 읽어요. 실제로 헤어졌다가 다시 사귄 것만 세요.',
  },
  priorPath: {
    ask: '그때는 어떻게 다시 만나게 됐어요?',
    why: '그 사람이 스스로 돌아온 건지, 내가 붙잡아서였는지를 봐요. 여러 번이면 가장 최근 것으로 골라 주세요.',
  },
  repeatPattern: {
    ask: '이번도 그때와 같은 이유예요?',
    why: '같은 문제가 되풀이된 건지, 이번엔 다른 일인지에 따라 판정이 갈려요.',
  },
  contactPoints: {
    ask: '앞으로 그 사람과 마주칠 일이 있어요?',
    why: '안 마주치는 사이와 계속 얼굴을 보는 사이는 다르게 봐요. 해당하는 걸 모두 골라 주세요.',
  },
};

// 시간을 갖는 중이거나 애매하면 같은 칸을 다른 말로 묻는다. 저장 칸은 같다.
function textOf(id: StepId, d: IntakeDraft): { ask: string; why: string } {
  const base = TEXT[id];
  if (id === 'since' && asksPause(d)) return { ...base, ask: '시간을 갖기 시작한 지 얼마나 됐어요?' };
  if (id === 'since' && d.relationState === 'UNCLEAR') return { ...base, ask: '애매해진 지 얼마나 됐어요?' };
  if (id === 'initiator' && asksPause(d)) {
    return {
      ask: '누가 먼저 시간을 갖자고 했어요?',
      why: '시간을 갖자고 한 쪽이 누구냐에 따라 그 뒤의 연락과 침묵이 뜻하는 게 달라져요.',
    };
  }
  return base;
}

// 글 화면이 따로 묻는 "그 사람이 한 말"의 물음과, 말이 없었던 사람이 고를 답. 문진 답에 맞춰
// 말을 바꾼다 — 내가 끝낸 사람에게 "헤어지자고 하면서 뭐라고 했어요"라고 물으면 답할 말이 없다.
export const PARTNER_SAID_FORGOT = '기억이 안 나요';

export function partnerSaidText(d: IntakeDraft): { ask: string; silent: string } {
  const mine = d.initiator === 'SELF' || d.initiator === 'PUSHED';
  if (asksPause(d)) {
    return {
      ask: mine
        ? '시간을 갖자고 했을 때 그 사람이 뭐라고 했어요?'
        : '시간을 갖자고 하면서 그 사람이 뭐라고 했어요?',
      silent: '별말 없었어요',
    };
  }
  if (d.relationState === 'UNCLEAR') {
    return { ask: '마지막으로 그 사람이 뭐라고 했어요?', silent: '별말 없었어요' };
  }
  if (mine) return { ask: '헤어지자고 했을 때 그 사람이 뭐라고 했어요?', silent: '별말 없었어요' };
  if (d.initiator === 'PARTNER') {
    return { ask: '헤어지자고 하면서 그 사람이 뭐라고 했어요?', silent: '말 없이 끝났어요' };
  }
  return { ask: '헤어질 때 그 사람이 뭐라고 했어요?', silent: '말 없이 끝났어요' };
}

function answered(id: StepId, d: IntakeDraft): boolean {
  switch (id) {
    case 'relation':
      return d.relationState !== null;
    case 'dating':
      return d.datingValue !== '' && d.datingUnit !== null;
    case 'pausePlan':
      return d.pausePlan !== null;
    case 'since':
      return d.sinceValue !== '';
    case 'initiator':
      return d.initiator !== null;
    case 'contactMode':
      return d.contactMode !== null;
    case 'partnerHasNew':
      return d.partnerHasNew !== null;
    case 'priorReunion':
      return d.priorReunion !== null;
    case 'priorPath':
      return d.priorReunionPath !== null;
    case 'repeatPattern':
      return d.repeatBreakupPattern !== null;
    case 'contactPoints':
      return d.contactPoints.length > 0;
  }
}

const FIELD: Partial<Record<StepId, keyof IntakeDraft>> = {
  relation: 'relationState',
  pausePlan: 'pausePlan',
  initiator: 'initiator',
  contactMode: 'contactMode',
  partnerHasNew: 'partnerHasNew',
  priorReunion: 'priorReunion',
  priorPath: 'priorReunionPath',
  repeatPattern: 'repeatBreakupPattern',
};

function pickedOther(id: StepId, d: IntakeDraft): boolean {
  const key = FIELD[id];
  return key !== undefined && d[key] === 'OTHER';
}

export function IntakeWizard({
  step,
  draft,
  onChange,
  onNext,
  onBack,
  lead,
  tail,
}: {
  step: number;
  draft: IntakeDraft;
  onChange: (patch: Partial<IntakeDraft>) => void;
  onNext: () => void;
  onBack: () => void;
  lead?: ReactNode; // 첫 화면의 머리 — 있으면 진행 줄 자리에 이것이 서고 이전이 빠진다
  tail?: ReactNode; // 첫 화면 아래쪽의 링크들
}) {
  const steps = intakeSteps(draft);
  const id = steps[Math.min(step, steps.length - 1)];
  const filled = answered(id, draft);
  const text = textOf(id, draft);
  // 고르는 질문은 누르면 넘어가니 다음이 없다. 숫자나 글을 받는 자리, 그리고 이미 답한 질문으로
  // 되돌아온 자리에만 선다 — 답을 안 바꾸고 앞으로 갈 길은 있어야 한다.
  const [arrival, setArrival] = useState({ id, filled });
  if (arrival.id !== id) setArrival({ id, filled });
  const arrivedFilled = arrival.id === id ? arrival.filled : filled;
  const showNext = id === 'since' || id === 'dating' || id === 'contactPoints'
    || pickedOther(id, draft) || arrivedFilled;
  // 보기를 고르면 바로 다음으로 넘어간다 — 고르고 또 "다음"을 누르게 하면 탭이 두 배가 된다.
  // 고른 보기가 칠해지는 걸 잠깐은 보여준다. 기타는 글을 받아야 하니 안 넘긴다.
  const advanceTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current);
  }, []);
  function pickAndAdvance(patch: Partial<IntakeDraft>, value: string) {
    onChange(patch);
    if (value === 'OTHER' || advanceTimer.current !== null) return;
    advanceTimer.current = window.setTimeout(() => {
      advanceTimer.current = null;
      onNext();
    }, ADVANCE_DELAY);
  }

  function single<K extends keyof IntakeDraft>(key: K, options: Option<string>[]) {
    const current = draft[key] as string | null;
    return (
      <div className={styles.list}>
        {options.map((o) => (
          <button
            key={o.value}
            className={`${styles.listOption} ${
              current === o.value ? styles.listOptionOn : current ? styles.listOptionDim : ''
            }`}
            onClick={() => pickAndAdvance({ [key]: o.value } as Partial<IntakeDraft>, o.value)}
          >
            <span>{o.label}</span>
            {current === o.value && <Check />}
          </button>
        ))}
        {current === 'OTHER' && otherBox(key)}
      </div>
    );
  }

  // 여러 개를 고르는 장. 누를 때마다 켜고 끄며, 넘어가는 건 다음 버튼이 한다.
  // "마주칠 일이 없어요"는 다른 보기와 함께 켜지지 않는다.
  function togglePoint(value: ContactPoint) {
    const current = draft.contactPoints;
    if (value === 'NONE') {
      onChange({ contactPoints: current.includes('NONE') ? [] : ['NONE'] });
      return;
    }
    const rest = current.filter((v) => v !== 'NONE');
    onChange({ contactPoints: rest.includes(value) ? rest.filter((v) => v !== value) : [...rest, value] });
  }

  function points() {
    return (
      <div className={styles.list}>
        {CONTACT_POINTS.map((o) => {
          const on = draft.contactPoints.includes(o.value);
          return (
            <button
              key={o.value}
              className={`${styles.listOption} ${on ? styles.listOptionOn : ''}`}
              aria-pressed={on}
              onClick={() => togglePoint(o.value)}
            >
              <span>{o.label}</span>
              {on && <Check />}
            </button>
          );
        })}
      </div>
    );
  }

  // 기타를 고르면 바로 아래 글 칸이 열린다. 글은 칸 이름을 키로 따로 들고 있어 보기를 바꿔도
  // 지워지지 않는다(다시 기타로 돌아오면 그대로 있다).
  function otherBox(field: string) {
    return (
      <label className={styles.textBox}>
        <input
          className={styles.text}
          type="text"
          maxLength={200}
          autoFocus
          placeholder="한두 줄로 적어 주세요"
          value={draft.otherAnswers[field] ?? ''}
          onChange={(e) => onChange({ otherAnswers: { ...draft.otherAnswers, [field]: e.target.value } })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) onNext();
          }}
        />
      </label>
    );
  }

  return (
    <div className={styles.wrap}>
      {/* 진행이 아니라 남은 수를 보여준다. 가지가 열리면 전체 수가 바뀌는데, 분모가 움직이는
          "4 / 8"은 늘어난 게 티가 나고 남은 수는 그냥 하나 덜 줄 뿐이다 */}
      {lead ?? (
        <div className={styles.top}>
          <div className={styles.progress}>
            <div
              className={styles.progressFill}
              style={{ width: `${Math.round((step / steps.length) * 100)}%` }}
            />
          </div>
          <div className={styles.count}>남은 질문 {steps.length - step}개</div>
        </div>
      )}
      {/* key로 단계마다 새로 그린다 — 글이 뜨는 움직임이 곧 "누가 말하고 있다"는 느낌이다.
          첫 화면에서는 위에 서비스 이름과 설명이 이미 서 있어 질문을 한 단계 낮추고 이유 줄을 뺀다 */}
      <div className={`${lead ? styles.headLead : styles.head} ${styles.rise}`} key={`head-${id}`}>
        <h2 className={lead ? styles.askLead : styles.ask}>{text.ask}</h2>
        {!lead && text.why && <p className={styles.why}>{text.why}</p>}
      </div>

      {/* 단계가 바뀌면 통째로 새로 그린다 — 안 그러면 리액트가 같은 input을 재활용해서
          앞 단계에 준 자동 초점이 다음 단계에서 안 걸린다 */}
      <div className={`${styles.body} ${styles.riseLate}`} key={id}>
        {id === 'relation' && single('relationState', RELATION_STATES)}
        {id === 'pausePlan' && single('pausePlan', PAUSE_PLANS)}

        {id === 'dating' && (
          <div className={styles.sinceRow}>
            <label className={styles.numberBox}>
              <input
                className={styles.number}
                type="number"
                inputMode="decimal"
                min={0}
                autoFocus
                value={draft.datingValue}
                onChange={(e) => onChange({ datingValue: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && filled) onNext();
                }}
              />
              <span className={styles.unit}>
                {DATING_UNITS.find((u) => u.value === draft.datingUnit)?.label ?? ''}
              </span>
            </label>
            <div className={styles.unitToggle}>
              {DATING_UNITS.map((u) => (
                <button
                  key={u.value}
                  className={`${styles.unitOption} ${draft.datingUnit === u.value ? styles.optionOn : ''}`}
                  onClick={() => onChange({ datingUnit: u.value })}
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {id === 'since' && (
          <div className={styles.sinceRow}>
            <label className={styles.numberBox}>
              <input
                className={styles.number}
                type="number"
                inputMode="numeric"
                min={0}
                autoFocus
                value={draft.sinceValue}
                onChange={(e) => onChange({ sinceValue: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && filled) onNext();
                }}
              />
              {/* 고른 단위를 숫자 옆에 붙인다 — 아래 토글만 보면 "9"가 무엇의 9인지 칸에서 안 읽힌다 */}
              <span className={styles.unit}>{sinceUnit(draft.sinceUnit).label}</span>
            </label>
            <div className={styles.unitToggle}>
              {SINCE_UNITS.map((u) => (
                <button
                  key={u.value}
                  className={`${styles.unitOption} ${draft.sinceUnit === u.value ? styles.optionOn : ''}`}
                  onClick={() => onChange({ sinceUnit: u.value })}
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {id === 'initiator' && single('initiator', INITIATORS)}
        {id === 'contactMode' && single('contactMode', CONTACT_MODES)}
        {id === 'partnerHasNew' && single('partnerHasNew', PARTNER_NEW)}
        {id === 'priorReunion' && single('priorReunion', PRIOR_REUNIONS)}
        {id === 'priorPath' && single('priorReunionPath', PRIOR_PATHS)}
        {id === 'repeatPattern' && single('repeatBreakupPattern', REPEAT_PATTERNS)}
        {id === 'contactPoints' && points()}
      </div>

      <div className={styles.foot}>
        {/* 첫 화면에는 돌아갈 앞 장이 없다 */}
        {lead ? (
          <span />
        ) : (
          <button className={styles.back} onClick={onBack}>
            이전
          </button>
        )}
        {showNext && (
          <button
            className={`${styles.next} ${filled ? styles.nextReady : ''}`}
            onClick={onNext}
            disabled={!filled}
          >
            다음
          </button>
        )}
      </div>
      {tail}
    </div>
  );
}
