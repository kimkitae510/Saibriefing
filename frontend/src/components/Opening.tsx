import type { ReactNode } from 'react';
import { IntakeWizard, intakeSteps, partnerSaidText, type IntakeDraft } from './IntakeWizard';
import { StoryWrite } from './StoryWrite';
import { ConsentStep, type ConsentState } from './ConsentStep';
import type { StoryDraft } from '../utils/storyDraft';

// 판정까지 가는 입구: 문진 몇 장, 글 한 장, (처음 온 사람만) 동의 한 장. 채팅이 없어진 뒤로
// 판정이 읽는 재료는 이 셋이 전부다.
// 첫 방문(IntroPage)과 새 이별(NewStoryPage)이 같은 흐름을 쓴다 — 두 화면이 따로 그리면 한쪽만
// 고쳐져 어긋난다. 단계 번호는 부모가 히스토리에 들고 있고(뒤로가기가 사이트 밖으로 안 나가게),
// 여기는 그 번호로 무엇을 그릴지만 정한다: 1~N 문진, N+1 글, N+2 동의.

export function storyPhaseOf(draft: IntakeDraft): number {
  return intakeSteps(draft).length + 1;
}

export function Opening({
  phase,
  goPhase,
  goBack,
  story,
  onStory,
  saved,
  needsConsent,
  consent,
  onConsent,
  busy,
  error,
  onSubmit,
  intro,
}: {
  phase: number;
  goPhase: (next: number) => void;
  goBack: () => void;
  story: StoryDraft;
  onStory: (patch: Partial<StoryDraft>) => void;
  saved: boolean;
  needsConsent: boolean; // 이미 동의한 계정(게스트 포함)이면 동의 장을 건너뛴다
  consent: ConsentState;
  onConsent: (next: ConsentState) => void;
  busy: boolean;
  error: string;
  onSubmit: () => void;
  // 첫 방문의 첫 질문에만 얹는 머리와 아래 링크. 소개만 하는 화면을 따로 두지 않으려고
  // 서비스 설명과 첫 질문을 한 화면에 세운다
  intro?: { lead: ReactNode; tail: ReactNode };
}) {
  const draft = story.intake;
  const steps = intakeSteps(draft);
  if (phase >= 1 && phase <= steps.length) {
    return (
      <IntakeWizard
        step={phase - 1}
        draft={draft}
        onChange={(patch) => onStory({ intake: { ...draft, ...patch } })}
        onNext={() => goPhase(phase + 1)}
        onBack={goBack}
        lead={phase === 1 ? intro?.lead : undefined}
        tail={phase === 1 ? intro?.tail : undefined}
      />
    );
  }

  if (phase === steps.length + 1 || !needsConsent) {
    const saidText = partnerSaidText(draft);
    return (
      <StoryWrite
        said={{
          ask: saidText.ask,
          silentLabel: saidText.silent,
          text: story.partnerSaid,
          skip: story.partnerSaidSkip,
        }}
        text={story.text}
        partnerWords={story.partnerWords}
        onChange={(patch) => onStory(patch)}
        saved={saved}
        finalLabel={needsConsent ? '다음' : '판정 받기'}
        busy={busy}
        error={needsConsent ? '' : error}
        onNext={() => (needsConsent ? goPhase(phase + 1) : onSubmit())}
        onBack={goBack}
      />
    );
  }

  return (
    <ConsentStep
      value={consent}
      onChange={onConsent}
      saved={saved}
      busy={busy}
      error={error}
      onSubmit={onSubmit}
      onBack={goBack}
    />
  );
}
