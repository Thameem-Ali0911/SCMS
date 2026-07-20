package com.scms.service;

import com.scms.common.AuditActions;
import com.scms.common.EntityTypes;
import com.scms.common.HttpRequestUtils;
import com.scms.dto.ProfileDtos.ProfileResponse;
import com.scms.dto.ProfileDtos.UpdateProfileRequest;
import com.scms.model.AuditLog;
import com.scms.model.Role;
import com.scms.model.User;
import com.scms.repository.AuditLogRepository;
import com.scms.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.stream.Collectors;

/**
 * ProfileService — self-service "my account" operations that do NOT touch
 * credentials or tokens (see AuthService.changePassword() for the one that
 * does).
 *
 * MENTOR NOTE — why this is a separate service from AdminUserService:
 * AdminUserService acts on an arbitrary OTHER user, with ADMIN privilege,
 * and can change things a user could never change about themselves (role,
 * active status). ProfileService only ever acts on the currently
 * authenticated `actor` passed in by the controller via
 * @AuthenticationPrincipal — there is no userId parameter anywhere in this
 * class, which means there is no code path here that could be tricked into
 * modifying someone else's account. Compare this to a design where a single
 * "updateUser(id, request)" method tries to branch on "is this me or am I
 * an admin" — that branch is exactly the kind of mistake that leads to
 * privilege-escalation bugs. Two narrow methods are safer than one clever one.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class ProfileService {

    private final UserRepository     userRepository;
    private final AuditLogRepository auditLogRepository;

    public ProfileResponse getProfile(User actor) {
        return toResponse(actor);
    }

    @Transactional
    public ProfileResponse updateProfile(User actor, UpdateProfileRequest req) {
        actor.setFirstName(req.getFirstName().trim());
        actor.setLastName(req.getLastName().trim());
        actor.setPhone(req.getPhone() != null ? req.getPhone().trim() : null);
        userRepository.save(actor);

        auditLogRepository.save(AuditLog.builder()
                .entityType(EntityTypes.USER)
                .entityId(actor.getId())
                .action(AuditActions.PROFILE_UPDATE)
                .performedBy(actor.getId())
                .ipAddress(HttpRequestUtils.currentIp())
                .userAgent(HttpRequestUtils.currentUserAgent())
                .build());

        log.info("User {} updated their own profile", actor.getEmail());
        return toResponse(actor);
    }

    private ProfileResponse toResponse(User u) {
        return ProfileResponse.builder()
                .id(u.getId())
                .firstName(u.getFirstName())
                .lastName(u.getLastName())
                .email(u.getEmail())
                .phone(u.getPhone())
                .roles(u.getRoles().stream().map(Role::getName).collect(Collectors.toSet()))
                .createdAt(u.getCreatedAt())
                .build();
    }
}
