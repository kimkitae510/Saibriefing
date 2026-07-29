import { api } from './client';

// 분석 평가. 대상은 항상 그 사연의 최신 분석이라 분석 id 없이 storyId로만 부른다.
// 점수는 업서트(다시 누르면 바뀜), 후기도 언제든 고칠 수 있다.
export interface ReviewStatus {
  reviewed: boolean;
  score: number | null;
  comment: string | null;
}

export async function getReviewStatus(storyId: number): Promise<ReviewStatus> {
  const { data } = await api.get<ReviewStatus>(`/api/stories/${storyId}/review`);
  return data;
}

export async function submitReviewScore(storyId: number, score: number): Promise<void> {
  await api.post(`/api/stories/${storyId}/review`, { score });
}

export async function submitReviewComment(storyId: number, comment: string): Promise<void> {
  await api.put(`/api/stories/${storyId}/review/comment`, { comment });
}
