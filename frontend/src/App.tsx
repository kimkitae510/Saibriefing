import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { IntroPage } from './pages/IntroPage';
import { StoryEntryPage } from './pages/StoryEntryPage';
import { NewStoryPage } from './pages/NewStoryPage';
import { VerdictPage } from './pages/VerdictPage';
import { TermsPage } from './pages/TermsPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { OAuthCallbackPage } from './pages/OAuthCallbackPage';
import { SharedResultPage } from './pages/SharedResultPage';

// 같은 판정 주소로 다시 들어오면(카카오 보관 뒤 돌아옴) 경로가 같아 화면이 그대로 남는다 —
// 보관 여부와 판정을 새로 읽도록 이동마다 새로 그린다.
function VerdictRoute() {
  const location = useLocation();
  return <VerdictPage key={location.key} />;
}

// 채팅 시절 분석 주소로 남은 링크는 판정으로 보낸다
function LegacyAssessmentRedirect() {
  const { storyId } = useParams();
  return <Navigate to={`/stories/${storyId}`} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<IntroPage />} />
      {/* 카카오 인가 리다이렉트 도착지 */}
      <Route path="/oauth/callback/:provider" element={<OAuthCallbackPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      {/* 판정 공유의 읽기 전용 화면. /s/는 운영에선 nginx가 백엔드(OG 태그 HTML)로 보내고
          그 HTML이 /shared/로 되돌려보낸다 — 개발(vite)엔 그 관문이 없어 /s/도 직접 받는다 */}
      <Route path="/s/:token" element={<SharedResultPage />} />
      <Route path="/shared/:token" element={<SharedResultPage />} />
      <Route path="/stories" element={<StoryEntryPage />} />
      <Route path="/stories/new" element={<NewStoryPage />} />
      <Route path="/stories/:storyId" element={<VerdictRoute />} />
      <Route path="/stories/:storyId/assessment" element={<LegacyAssessmentRedirect />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
