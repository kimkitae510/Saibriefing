package com.threeam.story.dto;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

// 채팅이 없어진 뒤의 사연 입력. 글 하나, 그 사람이 보낸 말을 그대로 붙여 넣은 칸(선택),
// 그리고 화면이 따로 묻는 "그 사람이 한 말"의 물음과 답.
// 상한은 판정 한 번에 실어 읽을 양이다 — 판정 원가는 출력이 대부분이라 입력을 넉넉히 둔다.
public record StorySubmitRequest(
        @NotBlank(message = "사연을 적어 주세요.")
        @Size(max = 4000, message = "사연은 4000자까지 적을 수 있습니다.")
        String text,

        @Size(max = 4000, message = "붙여 넣은 말은 4000자까지 받을 수 있습니다.")
        String partnerWords,

        // 화면에 띄운 물음 그대로. 문진 답에 따라 문구가 달라서 화면이 실어 보낸다
        @Size(max = 200, message = "물음은 200자까지 받을 수 있습니다.")
        String partnerSaidAsk,

        @Size(max = 2000, message = "그 사람이 한 말은 2000자까지 적을 수 있습니다.")
        String partnerSaid
) {

    // 답만 오면 무엇에 대한 답인지 모르고, 물음만 오면 빈 물음이 판정 입력에 남는다
    @AssertTrue(message = "물음과 답은 함께 보내야 합니다.")
    public boolean isPartnerSaidPaired() {
        return blank(partnerSaidAsk) == blank(partnerSaid);
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }
}
