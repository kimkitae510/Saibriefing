import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// SPA라 모든 경로가 같은 index.html을 받는다. 자바스크립트를 안 돌리는 크롤러는 HTML만
// 가져가므로, 그대로 두면 /terms, /privacy가 메인과 바이트 단위로 똑같아
// "정책 페이지를 줬는데 열어보니 다 같은 페이지"가 된다 — 없는 것과 같다.
//
// 그래서 경로마다 index.html을 따로 만들어 그 경로의 내용을 <noscript>에 심는다.
// nginx의 try_files $uri $uri/ /index.html 이 dist/terms/index.html 을 먼저 집는다.
// 약관과 방침 본문은 화면과 같은 컴포넌트를 렌더해서 넣는다(따로 적으면 조용히 어긋난다).
// 브랜드는 빌드 때 넘긴 값을 그대로 쓴다(vite와 같은 값이라야 화면과 메타가 안 어긋난다)
const BRAND = process.env.VITE_BRAND || '사이브리핑';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '../dist');

// 윈도우에서는 절대 경로를 그대로 import 못 한다(c: 를 프로토콜로 읽는다) — file:// URL로 바꾼다
const { renderDocs } = await import(pathToFileURL(resolve(here, '../dist-ssr/entry.js')).href);
const docs = renderDocs();

const CONTACT = `
  <p>문의 <a href="mailto:rlarlxo516@gmail.com">rlarlxo516@gmail.com</a></p>
`;

const NAV = `
  <ul>
    <li><a href="/">홈</a></li>
    <li><a href="/terms">이용약관</a></li>
    <li><a href="/privacy">개인정보처리방침</a></li>
  </ul>
`;

const ROUTES = [
  {
    path: 'terms',
    title: `이용약관과 면책 고지 | ${BRAND}`,
    description: `${BRAND} 이용약관과 면책 고지. 서비스 내용, 이용권과 환불, 책임의 제한.`,
    body: docs.terms,
  },
  {
    path: 'privacy',
    title: `개인정보처리방침 | ${BRAND}`,
    description: `${BRAND} 개인정보처리방침. 수집 항목, 이용 목적, 국외 이전, 보유 기간, 파기.`,
    body: docs.privacy,
  },
];

const shell = readFileSync(resolve(dist, 'index.html'), 'utf8');

for (const route of ROUTES) {
  const html = shell
    .replace(/<title>[^<]*<\/title>/, `<title>${route.title}</title>`)
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${route.description}$2`)
    .replace(
      /<noscript>[\s\S]*?<\/noscript>/,
      `<noscript>${route.body}${NAV}${CONTACT}</noscript>`,
    );

  if (html === shell) {
    throw new Error(`prerender: ${route.path} 치환이 하나도 안 됐다 — index.html 구조가 바뀌었는지 확인`);
  }

  mkdirSync(resolve(dist, route.path), { recursive: true });
  writeFileSync(resolve(dist, route.path, 'index.html'), html, 'utf8');
  console.log(`prerendered /${route.path}`);
}
