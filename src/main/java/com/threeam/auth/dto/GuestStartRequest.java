package com.threeam.auth.dto;

import java.util.Set;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Getter
@NoArgsConstructor
public class GuestStartRequest {

    // 게스트는 사연을 쓰는 순간 생기므로 가입 동의를 여기서 받는다 — 이별 이야기는 받기 전에
    // 별도 동의가 필요하다. 선택 동의(CASE_USE)도 같은 목록으로 온다.
    private Set<String> consents;
}
