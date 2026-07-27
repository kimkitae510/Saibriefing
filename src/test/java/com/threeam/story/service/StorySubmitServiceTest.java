package com.threeam.story.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import com.threeam.global.exception.ErrorCode;
import com.threeam.global.exception.custom.BusinessException;
import com.threeam.story.dto.StorySubmitRequest;
import com.threeam.story.entity.Message;
import com.threeam.story.entity.MessageRole;
import com.threeam.story.entity.Story;
import com.threeam.story.repository.MessageRepository;
import com.threeam.story.repository.StoryRepository;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class StorySubmitServiceTest {

    private static final Long USER_ID = 1L;
    private static final Long STORY_ID = 10L;

    @Mock
    private StoryRepository storyRepository;

    @Mock
    private MessageRepository messageRepository;

    @InjectMocks
    private StorySubmitService storySubmitService;

    @Test
    @DisplayName("사연 글은 사연자 발화 하나로 저장하고, 답장은 만들지 않는다")
    void submit_savesStoryAsUserMessage() {
        givenOwnedStory();

        storySubmitService.submit(USER_ID, STORY_ID, new StorySubmitRequest("  헤어지자고 했어요  ", null, null, null));

        ArgumentCaptor<Message> captor = ArgumentCaptor.forClass(Message.class);
        verify(messageRepository).save(captor.capture());
        assertThat(captor.getValue().getRole()).isEqualTo(MessageRole.USER);
        assertThat(captor.getValue().getContent()).isEqualTo("헤어지자고 했어요");
    }

    @Test
    @DisplayName("붙여 넣은 그 사람의 말은 머리를 달아 따로 저장한다 — 사연자 서술과 섞이지 않게")
    void submit_savesPartnerWordsSeparately() {
        givenOwnedStory();

        storySubmitService.submit(USER_ID, STORY_ID, new StorySubmitRequest("사연", "그만하자 미안해", null, null));

        ArgumentCaptor<Message> captor = ArgumentCaptor.forClass(Message.class);
        verify(messageRepository, times(2)).save(captor.capture());
        List<Message> saved = captor.getAllValues();
        assertThat(saved.get(1).getContent())
                .startsWith(StorySubmitService.PARTNER_WORDS_HEAD)
                .endsWith("그만하자 미안해");
    }

    @Test
    @DisplayName("판정은 한 번이라 이미 낸 사연은 다시 받지 않는다(S004)")
    void submit_rejectsSecondSubmit() {
        givenOwnedStory();
        given(messageRepository.countByStoryIdAndRole(STORY_ID, MessageRole.USER)).willReturn(1);

        assertThatThrownBy(() -> storySubmitService.submit(USER_ID, STORY_ID, new StorySubmitRequest("또", null, null, null)))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.STORY_ALREADY_SUBMITTED);
        verify(messageRepository, never()).save(any());
    }

    @Test
    @DisplayName("남의 사연이거나 지운 사연이면 S001")
    void submit_rejectsUnknownStory() {
        given(storyRepository.findByIdAndUserIdAndDeletedAtIsNull(STORY_ID, USER_ID)).willReturn(Optional.empty());

        assertThatThrownBy(() -> storySubmitService.submit(USER_ID, STORY_ID, new StorySubmitRequest("사연", null, null, null)))
                .isInstanceOf(BusinessException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.STORY_NOT_FOUND);
    }

    @Test
    @DisplayName("그 사람이 한 말은 물음(상담자)과 답(사연자)의 짝으로, 사연 글보다 앞에 저장한다")
    void submit_savesPartnerSaidAsQuestionAndAnswer() {
        givenOwnedStory();

        storySubmitService.submit(USER_ID, STORY_ID,
                new StorySubmitRequest("사연", null, " 헤어지자고 하면서 그 사람이 뭐라고 했어요? ", " 기억이 안 나요 "));

        ArgumentCaptor<Message> captor = ArgumentCaptor.forClass(Message.class);
        verify(messageRepository, times(3)).save(captor.capture());
        List<Message> saved = captor.getAllValues();
        assertThat(saved).extracting(Message::getRole)
                .containsExactly(MessageRole.ASSISTANT, MessageRole.USER, MessageRole.USER);
        assertThat(saved).extracting(Message::getContent)
                .containsExactly("헤어지자고 하면서 그 사람이 뭐라고 했어요?", "기억이 안 나요", "사연");
    }

    @Test
    @DisplayName("물음과 답은 함께 와야 한다 — 한쪽만 오면 검증에서 걸린다")
    void request_requiresAskAndAnswerTogether() {
        assertThat(new StorySubmitRequest("사연", null, null, null).isPartnerSaidPaired()).isTrue();
        assertThat(new StorySubmitRequest("사연", null, "물음", "답").isPartnerSaidPaired()).isTrue();
        assertThat(new StorySubmitRequest("사연", null, null, "답").isPartnerSaidPaired()).isFalse();
        assertThat(new StorySubmitRequest("사연", null, "물음", " ").isPartnerSaidPaired()).isFalse();
    }

    private void givenOwnedStory() {
        given(storyRepository.findByIdAndUserIdAndDeletedAtIsNull(STORY_ID, USER_ID))
                .willReturn(Optional.of(org.mockito.Mockito.mock(Story.class)));
    }
}
