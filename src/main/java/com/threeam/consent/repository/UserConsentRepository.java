package com.threeam.consent.repository;

import com.threeam.consent.entity.ConsentType;
import com.threeam.consent.entity.UserConsent;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserConsentRepository extends JpaRepository<UserConsent, Long> {

    boolean existsByUserIdAndType(Long userId, ConsentType type);
}
