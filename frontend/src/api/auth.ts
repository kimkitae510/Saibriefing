import { api } from './client';
import { tokenStore } from './tokenStore';

export interface LoginRequest {
  email: string;
  password: string;
}

export interface TokenResponse {
  grantType: string;
  accessToken: string;
  refreshToken: string;
}

// 서버 ConsentType 이름과 1:1. 가입이 성립하려면 전부 필요하다(서버가 다시 검증).
export const SIGNUP_CONSENTS = ['TERMS', 'PRIVACY', 'SENSITIVE', 'DISCLAIMER'] as const;

export interface SignupRequest {
  email: string;
  password: string;
  verificationCode: string;
  consents: string[];
}

export type OAuthProvider = 'kakao' | 'naver';

export interface OAuthLoginRequest {
  code: string;
  state?: string;
  redirectUri: string;
  // 소셜은 첫 로그인이 곧 가입이라 동의를 같이 싣는다. 기존 계정 로그인이면 서버가 무시한다.
  consents?: string[];
}

export interface SignupResponse {
  id: number;
  email: string;
}

export async function login(body: LoginRequest): Promise<TokenResponse> {
  const { data } = await api.post<TokenResponse>('/api/auth/login', body);
  tokenStore.set(data.accessToken, data.refreshToken);
  return data;
}

export async function signup(body: SignupRequest): Promise<SignupResponse> {
  const { data } = await api.post<SignupResponse>('/api/users/signup', body);
  return data;
}

export async function requestEmailVerification(email: string): Promise<void> {
  await api.post('/api/users/email-verifications', { email });
}

export interface OAuthLoginResponse {
  grantType: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  // 게스트가 이미 가입된 소셜 계정으로 로그인한 경우 토큰 대신 이 티켓이 온다(5분 유효).
  // 전환하면 게스트 대화를 잃으므로, 경고를 거쳐 confirmOAuthSwitch로 확정해야 한다.
  switchTicket: string | null;
}

export async function oauthLogin(provider: OAuthProvider, body: OAuthLoginRequest): Promise<OAuthLoginResponse> {
  const { data } = await api.post<OAuthLoginResponse>(`/api/auth/oauth/${provider}`, body);
  if (data.accessToken && data.refreshToken) {
    tokenStore.set(data.accessToken, data.refreshToken);
  }
  return data;
}

// 게스트 사연 유실 경고를 확인한 뒤 기존 소셜 계정으로 전환 확정.
export async function confirmOAuthSwitch(switchTicket: string): Promise<TokenResponse> {
  const { data } = await api.post<TokenResponse>('/api/auth/oauth/confirm-switch', { switchTicket });
  tokenStore.set(data.accessToken, data.refreshToken);
  return data;
}

// 로그인 없이 시작 — 서버가 게스트 계정을 만들어 토큰을 준다(대화 총 3회, 분석/결제는 계정 연결 후).
// 판정까지 로그인이 없어서 동의는 게스트를 만드는 이 호출에 싣는다(필수 넷 + 고른 선택 동의).
export async function guestStart(consents: string[]): Promise<TokenResponse> {
  const { data } = await api.post<TokenResponse>('/api/auth/guest', { consents });
  tokenStore.set(data.accessToken, data.refreshToken);
  return data;
}

// 게스트 → 이메일 계정 승격. 성공하면 같은 계정이 회원이 되므로 토큰 재발급이 필요 없다.
export async function linkGuestEmail(body: SignupRequest): Promise<void> {
  await api.post('/api/users/guest-link', body);
}

export interface UserMeResponse {
  id: number;
  email: string | null; // 소셜 가입은 이메일 미제공일 수 있다
  provider: 'EMAIL' | 'KAKAO' | 'NAVER' | 'GUEST';
}

// 문의 대응용 회원번호 조회 — 유저가 자기 식별자(소셜 계정)를 알 방법이 없어서 필요하다
export async function getMe(): Promise<UserMeResponse> {
  const { data } = await api.get<UserMeResponse>('/api/users/me');
  return data;
}

export async function logout(): Promise<void> {
  try {
    await api.post('/api/auth/logout');
  } finally {
    // 서버 응답과 무관하게 클라이언트 토큰은 반드시 비운다.
    tokenStore.clear();
  }
}
