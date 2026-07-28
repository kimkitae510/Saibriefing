import { guestStart } from '../api/auth';
import { tokenStore } from '../api/tokenStore';
import { createStory, submitStory } from '../api/story';
import { putIntake } from '../api/intake';
import { draftToIntake, partnerSaidText } from '../components/IntakeWizard';
import { clearStoryDraft, partnerSaidAnswer, saveSnapshot, type StoryDraft } from './storyDraft';

// 글을 다 쓴 뒤의 한 번: (처음 온 사람이면) 동의를 실어 게스트 계정을 만들고, 사연을 만들고,
// 문진과 글을 붙인다. 계정은 여기서야 만든다 — 진입만으로 계정을 파면 크롤러가 긁을 때마다
// 계정이 생기고, 질문만 넘기다 나간 사람 뒤에 빈 사연이 남는다.
// 문진 저장이 실패하면 멈춘다 — 판정이 한 번이라 문진 없이 나간 판정은 고칠 수 없다.
export async function startVerdict(story: StoryDraft, consents: string[] | null): Promise<number> {
  if (!tokenStore.getAccess()) {
    await guestStart(consents ?? []);
  }
  const created = await createStory();
  await putIntake(created.id, draftToIntake(story.intake));
  await submitStory(created.id, {
    text: story.text.trim(),
    partnerWords: story.partnerWords.trim(),
    partnerSaid: { ask: partnerSaidText(story.intake).ask, answer: partnerSaidAnswer(story) },
  });
  saveSnapshot(created.id, story);
  clearStoryDraft();
  return created.id;
}
