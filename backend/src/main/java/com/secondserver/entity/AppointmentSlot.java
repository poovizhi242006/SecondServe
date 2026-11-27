package com.secondserver.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "appointment_slots")
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class AppointmentSlot {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long businessId;
    private String serviceName;
    private Double price;
    private LocalDateTime slotTime;

    @Enumerated(EnumType.STRING)
    private SlotStatus status;

    private Long bookedCustomerId;
    private String bookedCustomerName;
    private Long offeredCustomerId;
    private LocalDateTime offerExpiresAt;

    @Version
    private Long version;
}