import {
  EMPTY_DRAFT,
  PARTNER_SAID_FORGOT,
  partnerSaidText,
  type IntakeDraft,
} from '../components/IntakeWizard';

// 문진 답과 쓰던 글을 이 기기에 잠깐 들고 있는다. 밤에 쓰다 나가는 사람이 많고, 판정이 한 번이라
// 다시 쓰라고 하면 처음보다 얇아진다. 판정을 받으면 지운다 — 남겨 두면 이 기기를 같이 쓰는
// 사람에게 이별 이야기가 열린다.
// 사생활 모드나 저장소 차단에서는 읽기와 쓰기가 다 실패할 수 있어 전부 삼킨다.
const KEY = 'story-draft-v2';

// 그 사람이 한 말 칸을 글 대신 고른 답으로 채운 경우. 기억이 안 나거나 말 없이 끝난 사람이
// 이 칸에서 막히지 않게 한다.
export type PartnerSaidSkip = '' | 'FORGOT' | 'SILENT';

export interface StoryDraft {
  intake: IntakeDraft;
  partnerSaid: string;
  partnerSaidSkip: PartnerSaidSkip;
  text: string;
  partnerWords: string;
}

export const EMPTY_STORY: StoryDraft = {
  intake: EMPTY_DRAFT,
  partnerSaid: '',
  partnerSaidSkip: '',
  text: '',
  partnerWords: '',
};

const isSkip = (v: unknown): v is PartnerSaidSkip => v === '' || v === 'FORGOT' || v === 'SILENT';

export function loadStoryDraft(): StoryDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoryDraft>;
    return {
      intake: { ...EMPTY_DRAFT, ...(parsed.intake ?? {}) },
      partnerSaid: typeof parsed.partnerSaid === 'string' ? parsed.partnerSaid : '',
      partnerSaidSkip: isSkip(parsed.partnerSaidSkip) ? parsed.partnerSaidSkip : '',
      text: typeof parsed.text === 'string' ? parsed.text : '',
      partnerWords: typeof parsed.partnerWords === 'string' ? parsed.partnerWords : '',
    };
  } catch {
    return null;
  }
}

export function saveStoryDraft(draft: StoryDraft): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearStoryDraft() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 지우지 못해도 다음 판정 때 덮인다
  }
}

// 이어서 쓸 만한 게 있는지 — 문진 하나라도 답했거나 글이 있으면.
export function hasStoryDraft(draft: StoryDraft | null): boolean {
  if (!draft) return false;
  if (draft.text.trim() || draft.partnerWords.trim() || draft.partnerSaid.trim() || draft.partnerSaidSkip) {
    return true;
  }
  // 단위 칸과 빈 목록은 답이 아니다 — 아무것도 안 고른 접점 목록을 쓰던 사연으로 세지 않는다.
  return Object.entries(draft.intake).some(([key, v]) => {
    if (key === 'otherAnswers' || key === 'sinceUnit' || key === 'datingUnit') return false;
    if (Array.isArray(v)) return v.length > 0;
    return v !== '' && v !== null;
  });
}

// 그 사람이 한 말 칸의 답. 글이 있으면 글이 답이고, 없으면 고른 답의 글귀가 답이다.
export function partnerSaidAnswer(draft: StoryDraft): string {
  const typed = draft.partnerSaid.trim();
  if (typed) return typed;
  if (draft.partnerSaidSkip === 'FORGOT') return PARTNER_SAID_FORGOT;
  if (draft.partnerSaidSkip === 'SILENT') return partnerSaidText(draft.intake).silent;
  return '';
}

// 판정 대기 화면의 "받은 것" 줄이 쓸 몫. 판정을 낸 직후 같은 기기에서만 보인다.
const SNAPSHOT_KEY = 'story-snapshot-v1';

export function saveSnapshot(storyId: number, draft: StoryDraft) {
  try {
    sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ storyId, ...draft }));
  } catch {
    // 줄이 안 보일 뿐이다
  }
}

export function loadSnapshot(storyId: number): StoryDraft | null {
  try {
    const raw = sessionStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoryDraft> & { storyId: number };
    if (parsed.storyId !== storyId) return null;
    return { ...EMPTY_STORY, ...parsed };
  } catch {
    return null;
  }
}
