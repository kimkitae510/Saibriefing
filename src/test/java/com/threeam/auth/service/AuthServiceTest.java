package com.threeam.auth.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;

import com.threeam.global.util.TokenHasher;
import com.threeam.auth.dto.LoginRequest;
import com.threeam.auth.dto.OAuthLoginResponse;
import com.threeam.auth.dto.TokenResponse;
import com.threeam.auth.entity.RefreshToken;
import com.threeam.auth.repository.RefreshTokenRepository;
import com.threeam.global.config.JwtProperties;
import com.threeam.global.exception.ErrorCode;
import com.threeam.global.exception.custom.BusinessException;
import com.threeam.security.jwt.JwtTokenProvider;
import com.threeam.user.entity.Role;
import com.threeam.user.entity.User;
import com.threeam.user.repository.UserRepository;
import java.time.LocalDateTime;
import java.util.Optional;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class AuthServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private RefreshTokenRepository refreshTokenRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private JwtTokenProvider jwtTokenProvider;

    @Mock
    private JwtProperties jwtProperties;

    @Mock
    private LoginAttemptGuard loginAttemptGuard;

    @Mock
    private com.threeam.security.jwt.TokenInvalidationRegistry tokenInvalidationRegistry;

    @Mock
    private com.threeam.auth.oauth.OAuthClient oAuthClient;

    @Mock
    private com.threeam.usage.WelcomeGiftService welcomeGiftService;

    @Mock
    private com.threeam.consent.service.ConsentService consentService;

    @Mock
    private com.threeam.user.service.SignupRateLimiter signupRateLimiter;

    @InjectMocks
    private AuthService authService;

    @Test
    @DisplayName("게스트 시작 - 동의를 받아 기록하고 계정을 만들어 토큰과 체험분(판정 1회)을 준다")
    void guestStart_createsGuestAndIssuesTokens() {
        given(userRepository.save(any(User.class))).willAnswer(inv -> {
            User saved = inv.getArgument(0);
            ReflectionTestUtils.setField(saved, "id", 9L);
            return saved;
        });
        stubTokenIssue(9L);
        java.util.Set<String> consents = java.util.Set.of("TERMS", "PRIVACY", "SENSITIVE", "DISCLAIMER", "CASE_USE");

        TokenResponse response = authService.guestStart(consents, "1.1.1.1");

        assertThat(response.getAccessToken()).isEqualTo("access");
        // 게스트 재발급 어뷰징도 가입 IP 상한을 공유하되, 거절 문구는 둘러보기용(U011)으로 갈린다
        verify(signupRateLimiter).check("1.1.1.1", ErrorCode.GUEST_START_LIMITED);
        org.mockito.ArgumentCaptor<User> captor = org.mockito.ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(captor.capture());
        assertThat(captor.getValue().isGuest()).isTrue();
        assertThat(captor.getValue().getProviderId()).isNotBlank(); // (provider, providerId) 유니크 충족
        // 판정까지 로그인이 없으므로 이별 이야기를 받기 전, 게스트를 만드는 이 자리에서 동의를 받는다
        verify(consentService).requireSignupConsents(consents);
        verify(consentService).recordSignupConsents(9L);
        verify(consentService).recordOptionalConsents(9L, consents);
        verify(welcomeGiftService).grantGuestTrial(9L);
        org.mockito.Mockito.verify(welcomeGiftService, org.mockito.Mockito.never())
                .grantSignupGift(org.mockito.ArgumentMatchers.any());
    }

    @Test
    @DisplayName("게스트 시작 - 필수 동의가 빠지면 계정을 만들지 않는다")
    void guestStart_rejectsWithoutConsents() {
        org.mockito.BDDMockito.willThrow(new com.threeam.global.exception.custom.BusinessException(ErrorCode.CONSENT_REQUIRED))
                .given(consentService).requireSignupConsents(any());

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> authService.guestStart(java.util.Set.of("TERMS"), "1.1.1.1"))
                .isInstanceOf(com.threeam.global.exception.custom.BusinessException.class);

        verify(userRepository, org.mockito.Mockito.never()).save(any(User.class));
        org.mockito.Mockito.verifyNoInteractions(welcomeGiftService);
    }

    @Test
    @DisplayName("소셜 로그인 - 사연을 내며 이미 동의한 게스트는 보관(승격)할 때 동의를 다시 묻지 않는다")
    void oauthLogin_upgradesConsentedGuestWithoutConsentsAgain() {
        User guest = guestUser(9L);
        given(oAuthClient.fetchProfile(com.threeam.user.entity.AuthProvider.KAKAO, "code1", "st", "http://r"))
                .willReturn(new com.threeam.auth.oauth.OAuthProfile(
                        com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1", null));
        given(userRepository.findByProviderAndProviderId(
                com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1")).willReturn(Optional.empty());
        given(userRepository.findByIdAndDeletedAtIsNull(9L)).willReturn(Optional.of(guest));
        given(consentService.hasSignupConsents(9L)).willReturn(true);
        stubTokenIssue(9L);

        authService.oauthLogin(com.threeam.user.entity.AuthProvider.KAKAO,
                oauthRequest("code1", "st", "http://r"), 9L);

        assertThat(guest.getProviderId()).isEqualTo("kakao-1");
        verify(consentService, org.mockito.Mockito.never()).requireSignupConsents(any());
        verify(consentService, org.mockito.Mockito.never()).recordSignupConsents(any());
        verify(welcomeGiftService).grantGuestUpgradeGift(9L);
    }

    @Test
    @DisplayName("소셜 로그인 - 게스트가 토큰을 지닌 채 처음 온 소셜이면 새 계정 대신 게스트 행을 승격한다")
    void oauthLogin_upgradesGuest() {
        User guest = guestUser(9L);
        given(oAuthClient.fetchProfile(com.threeam.user.entity.AuthProvider.KAKAO, "code1", "st", "http://r"))
                .willReturn(new com.threeam.auth.oauth.OAuthProfile(
                        com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1", null));
        given(userRepository.findByProviderAndProviderId(
                com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1")).willReturn(Optional.empty());
        given(userRepository.findByIdAndDeletedAtIsNull(9L)).willReturn(Optional.of(guest));
        stubTokenIssue(9L);

        authService.oauthLogin(com.threeam.user.entity.AuthProvider.KAKAO,
                oauthRequest("code1", "st", "http://r"), 9L);

        verify(userRepository, org.mockito.Mockito.never()).save(any(User.class)); // 새 계정 없음
        assertThat(guest.getProvider()).isEqualTo(com.threeam.user.entity.AuthProvider.KAKAO);
        assertThat(guest.getProviderId()).isEqualTo("kakao-1");
        verify(consentService).recordSignupConsents(9L); // 승격이 실질적 가입 — 동의 이력
        verify(welcomeGiftService).grantGuestUpgradeGift(9L);      // 선물은 이때 — 체험분이 있어 승격분
    }

    @Test
    @DisplayName("소셜 로그인 - 게스트가 이미 가입된 소셜 계정으로 오면 로그인 대신 전환 티켓을 내린다(사연 유실 경고 지점)")
    void oauthLogin_guestWithExistingAccountGetsSwitchTicket() {
        User existing = socialUser(7L, null);
        given(oAuthClient.fetchProfile(com.threeam.user.entity.AuthProvider.KAKAO, "code1", "st", "http://r"))
                .willReturn(new com.threeam.auth.oauth.OAuthProfile(
                        com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1", null));
        given(userRepository.findByProviderAndProviderId(
                com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1")).willReturn(Optional.of(existing));
        given(userRepository.findByIdAndDeletedAtIsNull(9L)).willReturn(Optional.of(guestUser(9L)));
        given(jwtTokenProvider.generateOAuthSwitchTicket("KAKAO", "kakao-1")).willReturn("ticket");

        OAuthLoginResponse response = authService.oauthLogin(com.threeam.user.entity.AuthProvider.KAKAO,
                oauthRequest("code1", "st", "http://r"), 9L);

        assertThat(response.getSwitchTicket()).isEqualTo("ticket");
        assertThat(response.getAccessToken()).isNull(); // 아직 전환 전 — 게스트 토큰이 유효한 상태
        verify(jwtTokenProvider, org.mockito.Mockito.never()).generateAccessToken(org.mockito.ArgumentMatchers.anyLong(), any());
        verify(userRepository, org.mockito.Mockito.never()).save(any(User.class));
        org.mockito.Mockito.verifyNoInteractions(welcomeGiftService); // 승격 아님
    }

    @Test
    @DisplayName("전환 확정 - 유효한 티켓이면 기존 소셜 계정으로 토큰을 발급한다")
    void confirmOAuthSwitch_issuesTokensForExistingAccount() {
        given(jwtTokenProvider.validateToken("ticket")).willReturn(true);
        given(jwtTokenProvider.isOAuthSwitchTicket("ticket")).willReturn(true);
        given(jwtTokenProvider.getStringClaim("ticket", "provider")).willReturn("KAKAO");
        given(jwtTokenProvider.getStringClaim("ticket", "providerId")).willReturn("kakao-1");
        given(userRepository.findByProviderAndProviderId(
                com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1"))
                .willReturn(Optional.of(socialUser(7L, null)));
        stubTokenIssue(7L);

        TokenResponse response = authService.confirmOAuthSwitch("ticket");

        assertThat(response.getAccessToken()).isEqualTo("access");
    }

    @Test
    @DisplayName("전환 확정 - 전환 티켓이 아닌 토큰(access 등)으로는 진입할 수 없다")
    void confirmOAuthSwitch_rejectsNonSwitchToken() {
        given(jwtTokenProvider.validateToken("access-token")).willReturn(true);
        given(jwtTokenProvider.isOAuthSwitchTicket("access-token")).willReturn(false);

        assertThatThrownBy(() -> authService.confirmOAuthSwitch("access-token"))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.INVALID_TOKEN);
    }

    private User guestUser(Long id) {
        User user = User.builder()
                .role(Role.USER)
                .provider(com.threeam.user.entity.AuthProvider.GUEST)
                .providerId("guest-uuid")
                .build();
        ReflectionTestUtils.setField(user, "id", id);
        return user;
    }

    @Test
    @DisplayName("소셜 로그인 - 처음 온 계정이면 그 자리에서 가입하고 토큰을 발급한다")
    void oauthLogin_registersNewUser() {
        given(oAuthClient.fetchProfile(com.threeam.user.entity.AuthProvider.KAKAO, "code1", "st", "http://r"))
                .willReturn(new com.threeam.auth.oauth.OAuthProfile(
                        com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1", null));
        given(userRepository.findByProviderAndProviderId(
                com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1")).willReturn(Optional.empty());
        given(userRepository.save(any(User.class))).willAnswer(inv -> {
            User saved = inv.getArgument(0);
            ReflectionTestUtils.setField(saved, "id", 7L);
            return saved;
        });
        stubTokenIssue(7L);

        OAuthLoginResponse response = authService.oauthLogin(
                com.threeam.user.entity.AuthProvider.KAKAO, oauthRequest("code1", "st", "http://r"), null);

        assertThat(response.getAccessToken()).isEqualTo("access");
        org.mockito.ArgumentCaptor<User> captor = org.mockito.ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(captor.capture());
        assertThat(captor.getValue().getProvider()).isEqualTo(com.threeam.user.entity.AuthProvider.KAKAO);
        assertThat(captor.getValue().getProviderId()).isEqualTo("kakao-1");
        assertThat(captor.getValue().hasPassword()).isFalse(); // 소셜 계정은 비밀번호 없음
        verify(consentService).recordSignupConsents(7L); // 소셜 첫 로그인도 동의 이력을 남긴다
        verify(welcomeGiftService).grantSignupGift(7L); // 소셜 첫 로그인도 가입 선물을 받는다
    }

    @Test
    @DisplayName("소셜 로그인 - 신규 가입인데 필수 동의가 없으면 계정을 만들지 않는다")
    void oauthLogin_consentMissing() {
        given(oAuthClient.fetchProfile(com.threeam.user.entity.AuthProvider.KAKAO, "code1", "st", "http://r"))
                .willReturn(new com.threeam.auth.oauth.OAuthProfile(
                        com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1", null));
        given(userRepository.findByProviderAndProviderId(
                com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1")).willReturn(Optional.empty());
        org.mockito.BDDMockito.willThrow(new BusinessException(ErrorCode.CONSENT_REQUIRED))
                .given(consentService).requireSignupConsents(any());

        assertThatThrownBy(() -> authService.oauthLogin(
                com.threeam.user.entity.AuthProvider.KAKAO, oauthRequest("code1", "st", "http://r"), null))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.CONSENT_REQUIRED);
        verify(userRepository, org.mockito.Mockito.never()).save(any(User.class));
    }

    @Test
    @DisplayName("소셜 로그인 - 기존 계정 로그인은 동의를 다시 요구하지 않는다")
    void oauthLogin_existingUserSkipsConsent() {
        User user = socialUser(7L, null);
        given(oAuthClient.fetchProfile(com.threeam.user.entity.AuthProvider.KAKAO, "code1", "st", "http://r"))
                .willReturn(new com.threeam.auth.oauth.OAuthProfile(
                        com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1", null));
        given(userRepository.findByProviderAndProviderId(
                com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1")).willReturn(Optional.of(user));
        stubTokenIssue(7L);

        authService.oauthLogin(com.threeam.user.entity.AuthProvider.KAKAO, oauthRequest("code1", "st", "http://r"), null);

        org.mockito.Mockito.verifyNoInteractions(consentService);
    }

    @Test
    @DisplayName("소셜 로그인 - 기존 계정이면 새로 만들지 않고 토큰만 발급한다")
    void oauthLogin_existingUser() {
        User user = socialUser(7L, null);
        given(oAuthClient.fetchProfile(com.threeam.user.entity.AuthProvider.NAVER, "code1", "st", "http://r"))
                .willReturn(new com.threeam.auth.oauth.OAuthProfile(
                        com.threeam.user.entity.AuthProvider.NAVER, "naver-1", "n@n.com"));
        given(userRepository.findByProviderAndProviderId(
                com.threeam.user.entity.AuthProvider.NAVER, "naver-1")).willReturn(Optional.of(user));
        stubTokenIssue(7L);

        authService.oauthLogin(com.threeam.user.entity.AuthProvider.NAVER, oauthRequest("code1", "st", "http://r"), null);

        verify(userRepository, org.mockito.Mockito.never()).save(any(User.class));
    }

    @Test
    @DisplayName("소셜 로그인 - 프로필 이메일이 기존 계정과 겹치면 통합 대신 거부한다")
    void oauthLogin_emailConflict() {
        given(oAuthClient.fetchProfile(com.threeam.user.entity.AuthProvider.NAVER, "code1", "st", "http://r"))
                .willReturn(new com.threeam.auth.oauth.OAuthProfile(
                        com.threeam.user.entity.AuthProvider.NAVER, "naver-9", "dup@a.com"));
        given(userRepository.findByProviderAndProviderId(
                com.threeam.user.entity.AuthProvider.NAVER, "naver-9")).willReturn(Optional.empty());
        given(userRepository.existsByEmail("dup@a.com")).willReturn(true);

        assertThatThrownBy(() -> authService.oauthLogin(
                com.threeam.user.entity.AuthProvider.NAVER, oauthRequest("code1", "st", "http://r"), null))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.OAUTH_EMAIL_CONFLICT);
        verify(userRepository, org.mockito.Mockito.never()).save(any(User.class));
    }

    @Test
    @DisplayName("소셜 로그인 - 탈퇴한 계정이면 재가입/재로그인을 거부한다")
    void oauthLogin_withdrawnUser() {
        User user = socialUser(7L, null);
        user.withdraw(LocalDateTime.now());
        given(oAuthClient.fetchProfile(com.threeam.user.entity.AuthProvider.KAKAO, "code1", null, "http://r"))
                .willReturn(new com.threeam.auth.oauth.OAuthProfile(
                        com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1", null));
        given(userRepository.findByProviderAndProviderId(
                com.threeam.user.entity.AuthProvider.KAKAO, "kakao-1")).willReturn(Optional.of(user));

        assertThatThrownBy(() -> authService.oauthLogin(
                com.threeam.user.entity.AuthProvider.KAKAO, oauthRequest("code1", null, "http://r"), null))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.OAUTH_WITHDRAWN_ACCOUNT);
    }

    private void stubTokenIssue(Long userId) {
        given(jwtTokenProvider.generateAccessToken(userId, Role.USER)).willReturn("access");
        given(jwtTokenProvider.generateRefreshToken(userId)).willReturn("refresh");
        given(refreshTokenRepository.findByUserId(userId)).willReturn(Optional.empty());
    }

    private User socialUser(Long id, String email) {
        User user = User.builder()
                .email(email)
                .role(Role.USER)
                .provider(com.threeam.user.entity.AuthProvider.KAKAO)
                .providerId("kakao-1")
                .build();
        ReflectionTestUtils.setField(user, "id", id);
        return user;
    }

    private com.threeam.auth.dto.OAuthLoginRequest oauthRequest(String code, String state, String redirectUri) {
        com.threeam.auth.dto.OAuthLoginRequest request = new com.threeam.auth.dto.OAuthLoginRequest();
        ReflectionTestUtils.setField(request, "code", code);
        ReflectionTestUtils.setField(request, "state", state);
        ReflectionTestUtils.setField(request, "redirectUri", redirectUri);
        return request;
    }

    @Test
    @DisplayName("로그인 성공 - 토큰을 발급하고 RefreshToken을 저장한다")
    void login_success() {
        User user = userWithId(1L, "a@a.com", "encodedPw");
        given(userRepository.findByEmailAndDeletedAtIsNull("a@a.com")).willReturn(Optional.of(user));
        given(passwordEncoder.matches("rawPw", "encodedPw")).willReturn(true);
        given(jwtTokenProvider.generateAccessToken(1L, Role.USER)).willReturn("access");
        given(jwtTokenProvider.generateRefreshToken(1L)).willReturn("refresh");
        given(jwtProperties.getRefreshTokenValiditySeconds()).willReturn(1209600L);
        given(refreshTokenRepository.findByUserId(1L)).willReturn(Optional.empty());

        TokenResponse response = authService.login(loginRequest("a@a.com", "rawPw"), "1.1.1.1");

        assertThat(response.getAccessToken()).isEqualTo("access");
        assertThat(response.getRefreshToken()).isEqualTo("refresh");
        verify(refreshTokenRepository).save(any(RefreshToken.class));
        verify(loginAttemptGuard).recordSuccess("a@a.com", "1.1.1.1");
    }

    @Test
    @DisplayName("로그인 실패 - 존재하지 않는 이메일도 LOGIN_FAILED로 통일(계정 존재 여부 비노출) + 실패 기록")
    void login_userNotFound() {
        given(userRepository.findByEmailAndDeletedAtIsNull("x@a.com")).willReturn(Optional.empty());

        assertThatThrownBy(() -> authService.login(loginRequest("x@a.com", "rawPw"), "1.1.1.1"))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.LOGIN_FAILED);
        verify(loginAttemptGuard).recordFailure("x@a.com", "1.1.1.1");
    }

    @Test
    @DisplayName("로그인 실패 - 비밀번호가 틀리면 동일한 LOGIN_FAILED + 실패 기록")
    void login_invalidPassword() {
        User user = userWithId(1L, "a@a.com", "encodedPw");
        given(userRepository.findByEmailAndDeletedAtIsNull("a@a.com")).willReturn(Optional.of(user));
        given(passwordEncoder.matches("wrong", "encodedPw")).willReturn(false);

        assertThatThrownBy(() -> authService.login(loginRequest("a@a.com", "wrong"), "1.1.1.1"))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.LOGIN_FAILED);
        verify(loginAttemptGuard).recordFailure("a@a.com", "1.1.1.1");
    }

    @Test
    @DisplayName("로그인 실패 - 잠금 상태면 검증 전에 LOGIN_LOCKED")
    void login_locked() {
        org.mockito.BDDMockito.willThrow(new BusinessException(ErrorCode.LOGIN_LOCKED))
                .given(loginAttemptGuard).assertNotLocked("a@a.com", "1.1.1.1");

        assertThatThrownBy(() -> authService.login(loginRequest("a@a.com", "rawPw"), "1.1.1.1"))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.LOGIN_LOCKED);
    }

    @Test
    @DisplayName("재발급 성공 - DB의 RefreshToken과 일치하면 새 토큰 발급 후 회전한다")
    void reissue_success() {
        String oldRefresh = "refresh";
        // DB엔 해시가 저장돼 있고, 제시된 원문을 해시해 대조한다.
        RefreshToken stored = RefreshToken.builder()
                .userId(1L).token(TokenHasher.sha256(oldRefresh))
                .expiresAt(LocalDateTime.now().plusDays(1)).build();
        User user = userWithId(1L, "a@a.com", "encodedPw");
        given(jwtTokenProvider.validateToken(oldRefresh)).willReturn(true);
        given(jwtTokenProvider.isRefreshToken(oldRefresh)).willReturn(true);
        given(jwtTokenProvider.getUserId(oldRefresh)).willReturn(1L);
        given(refreshTokenRepository.findByUserId(1L)).willReturn(Optional.of(stored));
        given(userRepository.findByIdAndDeletedAtIsNull(1L)).willReturn(Optional.of(user));
        given(jwtTokenProvider.generateAccessToken(1L, Role.USER)).willReturn("newAccess");
        given(jwtTokenProvider.generateRefreshToken(1L)).willReturn("newRefresh");
        given(jwtProperties.getRefreshTokenValiditySeconds()).willReturn(1209600L);

        TokenResponse response = authService.reissue(oldRefresh);

        assertThat(response.getAccessToken()).isEqualTo("newAccess");
        assertThat(response.getRefreshToken()).isEqualTo("newRefresh");
        // 회전 후 저장값도 새 원문의 해시여야 한다(원문 저장 금지).
        assertThat(stored.getToken()).isEqualTo(TokenHasher.sha256("newRefresh"));
    }

    @Test
    @DisplayName("재발급 실패 - refresh가 아닌 토큰(access)으로 재발급 시도하면 INVALID_TOKEN")
    void reissue_wrongTokenType() {
        given(jwtTokenProvider.validateToken("accessToken")).willReturn(true);
        given(jwtTokenProvider.isRefreshToken("accessToken")).willReturn(false);

        assertThatThrownBy(() -> authService.reissue("accessToken"))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.INVALID_TOKEN);
    }

    @Test
    @DisplayName("재발급 실패 - 토큰 서명/만료 검증 실패면 INVALID_TOKEN")
    void reissue_invalidToken() {
        given(jwtTokenProvider.validateToken("bad")).willReturn(false);

        assertThatThrownBy(() -> authService.reissue("bad"))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.INVALID_TOKEN);
    }

    @Test
    @DisplayName("재발급 실패 - DB에 저장된 토큰이 없으면 INVALID_TOKEN")
    void reissue_notStored() {
        given(jwtTokenProvider.validateToken("refresh")).willReturn(true);
        given(jwtTokenProvider.isRefreshToken("refresh")).willReturn(true);
        given(jwtTokenProvider.getUserId("refresh")).willReturn(1L);
        given(refreshTokenRepository.findByUserId(1L)).willReturn(Optional.empty());

        assertThatThrownBy(() -> authService.reissue("refresh"))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.INVALID_TOKEN);
    }

    @Test
    @DisplayName("재발급 실패 - DB 토큰과 불일치하면 INVALID_TOKEN")
    void reissue_mismatch() {
        RefreshToken stored = RefreshToken.builder()
                .userId(1L).token(TokenHasher.sha256("otherToken"))
                .expiresAt(LocalDateTime.now().plusDays(1)).build();
        given(jwtTokenProvider.validateToken("refresh")).willReturn(true);
        given(jwtTokenProvider.isRefreshToken("refresh")).willReturn(true);
        given(jwtTokenProvider.getUserId("refresh")).willReturn(1L);
        given(refreshTokenRepository.findByUserId(1L)).willReturn(Optional.of(stored));

        assertThatThrownBy(() -> authService.reissue("refresh"))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.INVALID_TOKEN);
    }

    @Test
    @DisplayName("로그아웃 - 유저의 RefreshToken을 삭제한다")
    void logout() {
        authService.logout(1L);

        verify(refreshTokenRepository).deleteByUserId(1L);
    }

    private User userWithId(Long id, String email, String password) {
        User user = User.builder()
                .email(email).password(password).role(Role.USER).build();
        ReflectionTestUtils.setField(user, "id", id);
        return user;
    }

    private LoginRequest loginRequest(String email, String password) {
        LoginRequest request = new LoginRequest();
        ReflectionTestUtils.setField(request, "email", email);
        ReflectionTestUtils.setField(request, "password", password);
        return request;
    }
}
