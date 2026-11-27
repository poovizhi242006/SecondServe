package com.secondserver.service;

import com.secondserver.entity.User;
import com.secondserver.entity.WaitlistEntry;
import com.secondserver.repository.UserRepository;
import com.secondserver.repository.WaitlistRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;

@Service
@RequiredArgsConstructor
public class WaitlistService {

    private final WaitlistRepository waitlistRepository;
    private final UserRepository userRepository;

    public WaitlistEntry joinWaitlist(String customerEmail, Long businessId, String desiredService) {
        User customer = userRepository.findByEmail(customerEmail)
                .orElseThrow(() -> new RuntimeException("Customer not found"));
        User business = userRepository.findById(businessId)
                .orElseThrow(() -> new RuntimeException("Business not found"));

        WaitlistEntry entry = WaitlistEntry.builder()
                .businessId(business.getId())
                .customerId(customer.getId())
                .customerName(customer.getFullName())
                .desiredService(desiredService)
                .priorityScore(10)
                .active(true)
                .joinedAt(LocalDateTime.now())
                .build();

        return waitlistRepository.save(entry);
    }

    public List<WaitlistEntry> getBusinessWaitlist(Long businessId) {
        return waitlistRepository.findByBusinessIdAndActiveTrueOrderByPriorityScoreDescJoinedAtAsc(businessId);
    }

    public List<WaitlistEntry> getCustomerWaitlists(String customerEmail) {
        User customer = userRepository.findByEmail(customerEmail)
                .orElseThrow(() -> new RuntimeException("Customer not found"));
        return waitlistRepository.findAll().stream()
                .filter(entry -> entry.isActive() && customer.getId().equals(entry.getCustomerId()))
                .toList();
    }
}