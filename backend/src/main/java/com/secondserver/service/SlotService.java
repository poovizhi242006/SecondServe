package com.secondserver.service;

import com.secondserver.dto.SlotRequest;
import com.secondserver.entity.AppointmentSlot;
import com.secondserver.entity.SlotStatus;
import com.secondserver.entity.User;
import com.secondserver.repository.AppointmentSlotRepository;
import com.secondserver.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
@RequiredArgsConstructor
public class SlotService {

    private final AppointmentSlotRepository slotRepository;
    private final UserRepository userRepository;

    public AppointmentSlot createSlot(String businessEmail, SlotRequest request) {
        User business = userRepository.findByEmail(businessEmail)
                .orElseThrow(() -> new RuntimeException("Business account not found"));

        AppointmentSlot slot = AppointmentSlot.builder()
                .businessId(business.getId())
                .serviceName(request.getServiceName())
                .price(request.getPrice())
                .slotTime(request.getSlotTime())
                .status(SlotStatus.AVAILABLE)
                .build();

        return slotRepository.save(slot);
    }

    public List<AppointmentSlot> getAvailableSlots() {
        return slotRepository.findAll().stream()
                .filter(slot -> slot.getStatus() == SlotStatus.AVAILABLE)
                .toList();
    }

    public List<AppointmentSlot> getSlotsByBusiness(Long businessId) {
        return slotRepository.findByBusinessIdOrderBySlotTimeAsc(businessId);
    }

    public AppointmentSlot claimSlot(Long slotId, String customerEmail) {
        AppointmentSlot slot = slotRepository.findById(slotId)
                .orElseThrow(() -> new RuntimeException("Slot not found"));

        if (slot.getStatus() != SlotStatus.AVAILABLE) {
            throw new RuntimeException("Slot is no longer available");
        }

        User customer = userRepository.findByEmail(customerEmail)
                .orElseThrow(() -> new RuntimeException("Customer account not found"));

        slot.setBookedCustomerId(customer.getId());
        slot.setBookedCustomerName(customer.getFullName());
        slot.setStatus(SlotStatus.BOOKED);
        return slotRepository.save(slot);
    }

    public AppointmentSlot cancelSlot(Long slotId) {
        AppointmentSlot slot = slotRepository.findById(slotId)
                .orElseThrow(() -> new RuntimeException("Slot not found"));

        slot.setBookedCustomerId(null);
        slot.setBookedCustomerName(null);
        slot.setOfferedCustomerId(null);
        slot.setOfferExpiresAt(null);
        slot.setStatus(SlotStatus.AVAILABLE);
        return slotRepository.save(slot);
    }
}