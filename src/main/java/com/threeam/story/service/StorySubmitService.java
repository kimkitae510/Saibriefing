package com.threeam.story.service;

import com.threeam.global.exception.ErrorCode;
import com.threeam.global.exception.custom.BusinessException;
import com.threeam.story.dto.StorySubmitRequest;
import com.threeam.story.entity.Message;
import com.threeam.story.entity.MessageRole;
import com.threeam.story.entity.Story;
import com.threeam.story.repository.MessageRepository;
import com.threeam.story.repository.StoryRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class StorySubmitService {

    // 판정이 이 머리를 보고 사연자가 쓴 글과 상대가 보낸 말을 가른다. 붙여 넣은 말은 원문 그대로라
    // 사연자의 서술과 섞이면 누가 한 말인지가 흐려진다.
    static final String PARTNER_WORDS_HEAD = "그 사람이 보낸 말(사연자가 그대로 붙여 넣음)";

    private final StoryRepository storyRepository;
    private final MessageRepository messageRepository;

    // 글은 대화 원문이 있던 자리(messages)에 사연자 발화로 둔다 — 판정이 읽는 입력
    // (AssessmentTxService.loadConversation)을 그대로 쓰려는 것이다. 답장은 만들지 않는다.
    @Transactional
    public void submit(Long userId, Long storyId, StorySubmitRequest request) {
        Story story = storyRepository.findByIdAndUserIdAndDeletedAtIsNull(storyId, userId)
                .orElseThrow(() -> new BusinessException(ErrorCode.STORY_NOT_FOUND));
        if (messageRepository.countByStoryIdAndRole(storyId, MessageRole.USER) > 0) {
            throw new BusinessException(ErrorCode.STORY_ALREADY_SUBMITTED);
        }
        // 화면이 따로 물은 "그 사람이 한 말". 물음은 상담자 발화 자리에 둔다 — 판정 입력이 이미
        // (상담자) 물음과 (사연자) 답의 짝을 읽으므로 "기억이 안 나요" 같은 답도 무엇에 대한 답인지 남는다.
        // 화면에서 먼저 묻는 것이라 사연 글보다 앞에 저장한다.
        String partnerSaid = request.partnerSaid();
        if (partnerSaid != null && !partnerSaid.isBlank()) {
            messageRepository.save(Message.assistant(story, request.partnerSaidAsk().strip()));
            messageRepository.save(Message.user(story, partnerSaid.strip()));
        }
        messageRepository.save(Message.user(story, request.text().strip()));
        String partnerWords = request.partnerWords();
        if (partnerWords != null && !partnerWords.isBlank()) {
            messageRepository.save(Message.user(story, PARTNER_WORDS_HEAD + "\n" + partnerWords.strip()));
        }
    }
}
