package com.threeam.auth.service;

import io.micrometer.core.instrument.Metrics;
import com.threeam.auth.dto.LoginRequest;
import com.threeam.auth.dto.OAuthLoginRequest;
import com.threeam.auth.dto.OAuthLoginResponse;
import com.threeam.auth.dto.TokenResponse;
import com.threeam.auth.entity.RefreshToken;
import com.threeam.auth.oauth.OAuthClient;
import com.threeam.auth.oauth.OAuthProfile;
import com.threeam.auth.repository.RefreshTokenRepository;
import com.threeam.consent.service.ConsentService;
import com.threeam.global.config.JwtProperties;
import com.threeam.global.exception.ErrorCode;
import com.threeam.global.exception.custom.BusinessException;
import com.threeam.global.util.TokenHasher;
import com.threeam.security.jwt.JwtTokenProvider;
import com.threeam.security.jwt.TokenInvalidationRegistry;
import com.threeam.usage.WelcomeGiftService;
import com.threeam.user.entity.AuthProvider;
import com.threeam.user.entity.Role;
import com.threeam.user.entity.User;
import com.threeam.user.repository.UserRepository;
import com.threeam.user.service.SignupRateLimiter;
import java.time.LocalDateTime;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class AuthService {

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtTokenProvider;
    private final JwtProperties jwtProperties;
    private final LoginAttemptGuard loginAttemptGuard;
    private final TokenInvalidationRegistry tokenInvalidationRegistry;
    private final OAuthClient oAuthClient;
    private final WelcomeGiftService welcomeGiftService;
    private final ConsentService consentService;
    private final SignupRateLimiter signupRateLimiter;

    @Transactional
    public TokenResponse login(LoginRequest request, String clientIp) {
        String email = request.getEmail();
        loginAttemptGuard.assertNotLocked(email, clientIp);

        // 이메일 존재 여부로 응답이 갈리면 계정 수집에 쓰인다. "없는 이메일"과 "틀린 비번"을 같은 실패로 합친다.
        // 탈퇴 계정도 조회 대상에서 빠지므로 같은 LOGIN_FAILED로 떨어진다.
        User user = userRepository.findByEmailAndDeletedAtIsNull(email).orElse(null);
        if (user == null || !passwordEncoder.matches(request.getPassword(), user.getPassword())) {
            loginAttemptGuard.recordFailure(email, clientIp);
            // 실패는 4xx라 서버 오류 지표에 안 잡힌다 — 급증(브루트포스, 프론트 고장)은 여기서만 보인다.
            Metrics.counter("auth.login", "result", "fail").increment();
            throw new BusinessException(ErrorCode.LOGIN_FAILED);
        }

        loginAttemptGuard.recordSuccess(email, clientIp);
        Metrics.counter("auth.login", "result", "success").increment();
        return issueTokens(user);
    }

    // 로그인 없이 시작하는 게스트 — 사연을 내는 순간 계정을 만들어 토큰을 준다(판정 뒤 보관하려면
    // 이 행을 카카오에 연결한다). 판정까지 로그인이 없으므로 동의는 여기서 받는다 — 이별 이야기는
    // 받기 전에 동의가 있어야 한다. 체험분은 판정 1회다.
    // 계정 생성이므로 가입과 같은 IP 상한을 공유한다(게스트 재발급으로 판정을 무한히 새로
    // 받는 어뷰징 완화).
    @Transactional
    public TokenResponse guestStart(java.util.Set<String> consents, String clientIp) {
        consentService.requireSignupConsents(consents);
        signupRateLimiter.check(clientIp, ErrorCode.GUEST_START_LIMITED);
        User saved = userRepository.save(User.builder()
                .role(Role.USER)
                .provider(AuthProvider.GUEST)
                .providerId(UUID.randomUUID().toString())
                .build());
        consentService.recordSignupConsents(saved.getId());
        consentService.recordOptionalConsents(saved.getId(), consents);
        welcomeGiftService.grantGuestTrial(saved.getId());
        return issueTokens(saved);
    }

    // 소셜 로그인 겸 가입 — (provider, providerId)로 찾고 없으면 그 자리에서 만든다.
    // 로그인 잠금(LoginAttemptGuard)은 비밀번호 추측 방어라 소셜 경로엔 해당 없음.
    // currentUserId: 게스트가 로그인 상태로 소셜을 연결하면(토큰 지참) 새 계정 대신 그 행을 승격한다.
    @Transactional
    public OAuthLoginResponse oauthLogin(AuthProvider provider, OAuthLoginRequest request, Long currentUserId) {
        OAuthProfile profile;
        try {
            profile = oAuthClient.fetchProfile(
                    provider, request.getCode(), request.getState(), request.getRedirectUri());
        } catch (RuntimeException e) {
            // 키 만료, 콘솔 설정 변경 같은 소셜 쪽 고장은 5xx가 아니라 이 경로로만 드러난다.
            Metrics.counter("auth.oauth", "provider", provider.name(), "result", "fail").increment();
            throw e;
        }
        Metrics.counter("auth.oauth", "provider", provider.name(), "result", "success").increment();

        User user = userRepository.findByProviderAndProviderId(provider, profile.providerId())
                .orElse(null);
        User guest = currentUserId == null
                ? null
                : userRepository.findByIdAndDeletedAtIsNull(currentUserId)
                        .filter(User::isGuest).orElse(null);
        if (user == null) {
            user = guest != null
                    ? upgradeGuest(guest, profile, request.getConsents())
                    : registerSocialUser(profile, request.getConsents());
        } else if (user.isWithdrawn()) {
            // 이메일 가입과 같은 정책: 탈퇴 계정은 재사용 불가. 본인이 카카오/네이버 인증을
            // 마친 상태라 사유를 그대로 알려줘도 계정 열거 문제가 없다.
            throw new BusinessException(ErrorCode.OAUTH_WITHDRAWN_ACCOUNT);
        } else if (guest != null) {
            // 게스트가 이미 가입된 소셜 계정으로 로그인 — 여기서 바로 전환하면 게스트 사연이
            // 소리 없이 버려진다(병합 없음 정책). 토큰 대신 전환 티켓을 내려 프론트가 경고를
            // 거쳐 confirm-switch로 확정하게 한다.
            return OAuthLoginResponse.switchRequired(
                    jwtTokenProvider.generateOAuthSwitchTicket(provider.name(), profile.providerId()));
        }
        // 이미 그 소셜로 가입된 계정이 있으면(게스트 아님) 그 계정으로 로그인된다.
        return OAuthLoginResponse.loggedIn(issueTokens(user));
    }

    // 게스트 사연을 포기하고 기존 소셜 계정으로 전환 — oauthLogin이 내린 티켓으로만 진입한다.
    // 병합은 하지 않는다(계정 탈취 여지와 복잡도 때문에 초기 정책으로 보류).
    @Transactional
    public TokenResponse confirmOAuthSwitch(String switchTicket) {
        if (!jwtTokenProvider.validateToken(switchTicket) || !jwtTokenProvider.isOAuthSwitchTicket(switchTicket)) {
            throw new BusinessException(ErrorCode.INVALID_TOKEN);
        }
        AuthProvider provider = AuthProvider.valueOf(jwtTokenProvider.getStringClaim(switchTicket, "provider"));
        User user = userRepository
                .findByProviderAndProviderId(provider, jwtTokenProvider.getStringClaim(switchTicket, "providerId"))
                .orElseThrow(() -> new BusinessException(ErrorCode.INVALID_TOKEN));
        if (user.isWithdrawn()) {
            throw new BusinessException(ErrorCode.OAUTH_WITHDRAWN_ACCOUNT);
        }
        return issueTokens(user);
    }

    private User registerSocialUser(OAuthProfile profile, java.util.Set<String> consents) {
        // 첫 로그인이 곧 가입 — 이메일 가입과 같은 필수 동의 세트를 계정 생성 전에 요구한다.
        consentService.requireSignupConsents(consents);
        assertSocialEmailAvailable(profile);
        User saved = userRepository.save(User.builder()
                .email(profile.email())
                .role(Role.USER)
                .provider(profile.provider())
                .providerId(profile.providerId())
                .build());
        consentService.recordSignupConsents(saved.getId());
        // 이메일 가입과 동일한 가입 선물 — 첫 로그인이 곧 가입인 소셜 경로도 빠뜨리지 않는다.
        welcomeGiftService.grantSignupGift(saved.getId());
        return saved;
    }

    // 게스트 행을 소셜 계정으로 승격 — 새 계정을 만들지 않아 사연과 사용량 기록이 그대로 이어진다.
    // 사연을 내며 이미 동의한 게스트에게 같은 동의를 또 묻지 않는다(판정 뒤 보관 시점에 동의
    // 화면이 두 번째로 뜨면 "또?"가 된다). 동의 없이 만들어진 옛 게스트만 여기서 받는다.
    private User upgradeGuest(User guest, OAuthProfile profile, java.util.Set<String> consents) {
        boolean consented = consentService.hasSignupConsents(guest.getId());
        if (!consented) {
            consentService.requireSignupConsents(consents);
        }
        assertSocialEmailAvailable(profile);
        guest.linkSocial(profile.provider(), profile.providerId(), profile.email());
        if (!consented) {
            consentService.recordSignupConsents(guest.getId());
        }
        welcomeGiftService.grantGuestUpgradeGift(guest.getId());
        return guest;
    }

    // 소셜 이메일이 기존 계정(이메일 가입 또는 다른 소셜)과 겹치면 통합하지 않고 거부한다
    // (사용자 확정 정책 — 소셜 제공자의 이메일 검증 수준을 신뢰 조건에서 뺀다).
    private void assertSocialEmailAvailable(OAuthProfile profile) {
        if (profile.email() != null && userRepository.existsByEmail(profile.email())) {
            throw new BusinessException(ErrorCode.OAUTH_EMAIL_CONFLICT);
        }
    }

    @Transactional
    public TokenResponse reissue(String refreshToken) {
        // 서명, 만료뿐 아니라 타입도 검사 — access 토큰으로 재발급을 시도하는 경로를 막는다.
        if (!jwtTokenProvider.validateToken(refreshToken) || !jwtTokenProvider.isRefreshToken(refreshToken)) {
            throw new BusinessException(ErrorCode.INVALID_TOKEN);
        }

        Long userId = jwtTokenProvider.getUserId(refreshToken);
        RefreshToken stored = refreshTokenRepository.findByUserId(userId)
                .orElseThrow(() -> new BusinessException(ErrorCode.INVALID_TOKEN));

        // DB엔 해시만 저장한다 — 제시된 원문을 해시해 대조(DB 유출 시 토큰 재사용 차단).
        if (stored.isExpired() || !stored.matches(TokenHasher.sha256(refreshToken))) {
            throw new BusinessException(ErrorCode.INVALID_TOKEN);
        }

        User user = userRepository.findByIdAndDeletedAtIsNull(userId)
                .orElseThrow(() -> new BusinessException(ErrorCode.INVALID_TOKEN));

        return issueTokens(user);
    }

    @Transactional
    public void logout(Long userId) {
        refreshTokenRepository.deleteByUserId(userId);
        tokenInvalidationRegistry.invalidateAll(userId);
    }

    private TokenResponse issueTokens(User user) {
        String accessToken = jwtTokenProvider.generateAccessToken(user.getId(), user.getRole());
        String refreshToken = jwtTokenProvider.generateRefreshToken(user.getId());
        saveOrRotate(user.getId(), refreshToken);
        return new TokenResponse(accessToken, refreshToken);
    }

    private void saveOrRotate(Long userId, String refreshToken) {
        LocalDateTime expiresAt = LocalDateTime.now()
                .plusSeconds(jwtProperties.getRefreshTokenValiditySeconds());
        // 원문이 아니라 해시를 저장한다. 원문은 유저만 갖고, 서버는 대조용 지문만 보관한다.
        String tokenHash = TokenHasher.sha256(refreshToken);

        refreshTokenRepository.findByUserId(userId)
                .ifPresentOrElse(
                        stored -> stored.rotate(tokenHash, expiresAt),
                        () -> refreshTokenRepository.save(RefreshToken.builder()
                                .userId(userId)
                                .token(tokenHash)
                                .expiresAt(expiresAt)
                                .build()));
    }
}
