package com.threeam.story.entity;

// 상대에게 새 사람이 있는가. 재회를 막는 가장 무거운 조건이라 "없음"과 "모름"을 반드시 가른다 —
// 확인 안 된 것을 없음으로 저장하면 프로필이 유리한 쪽으로 조용히 기운다. 기본값은 UNKNOWN.
public enum PartnerNewRelation {
    CONFIRMED("있는 것을 확인함"),
    // 확인은 못 했지만 정황이 있는 판. 모름과 묶으면 정황을 본 사연자의 정보가 사라지고,
    // 확인과 묶으면 짐작이 사실이 된다(사연 조사에서 새 사람은 대개 확인이 아니라 정황이었다).
    SUSPECTED("확인은 못 했지만 정황이 있음"),
    // 사귀는 사이는 아니어도 곁에 드나드는 사람. 판정은 이름이 붙지 않은 사이도 곁의 사람으로 치는데,
    // 새 연인이 있느냐고만 물으면 이런 경우가 "없음"으로 들어온다.
    CLOSE("사귀지는 않지만 가까이 지내는 사람이 있음"),
    DENIED("없는 것을 확인함"),
    UNKNOWN("유저가 모름"),
    OTHER("기타");

    private final String label;

    PartnerNewRelation(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }

    // 프로필은 boolean 한 칸이라 모름은 값을 안 싣는다(null이 곧 미상).
    public Boolean toFlag() {
        return switch (this) {
            case CONFIRMED -> Boolean.TRUE;
            case DENIED -> Boolean.FALSE;
            case SUSPECTED, CLOSE, UNKNOWN, OTHER -> null;
        };
    }
}
