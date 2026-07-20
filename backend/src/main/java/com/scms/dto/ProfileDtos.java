package com.scms.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.*;

import java.time.LocalDateTime;
import java.util.Set;

/**
 * ProfileDtos — data shapes for self-service "my account" operations.
 *
 * MENTOR NOTE — why this is a separate DTO set from AdminDtos.UserResponse:
 * AdminDtos is for an ADMIN acting on an arbitrary OTHER user (can change
 * role, can deactivate). UpdateProfileRequest below deliberately has NO
 * `role` or `active` field at all — a user updating their own profile has
 * no way to even ATTEMPT a privilege escalation, because the field doesn't
 * exist on the request type the endpoint accepts. This is a stronger
 * guarantee than "the service layer checks and rejects it" — there's
 * nothing to check because there's nothing to send.
 *
 * Password changes are intentionally a separate request/response pair
 * (ChangePasswordRequest / AuthDtos.AuthResponse, not ProfileResponse) —
 * see AuthService.changePassword() for why changing a credential reissues
 * tokens, while changing a name does not.
 */
public class ProfileDtos {

    @Data @NoArgsConstructor @AllArgsConstructor
    public static class UpdateProfileRequest {

        @NotBlank(message = "First name is required")
        @Size(min = 2, max = 50, message = "First name must be 2–50 characters")
        private String firstName;

        @NotBlank(message = "Last name is required")
        @Size(min = 2, max = 50, message = "Last name must be 2–50 characters")
        private String lastName;

        @Size(max = 20, message = "Phone number is too long")
        private String phone;
    }

    @Data @NoArgsConstructor @AllArgsConstructor
    public static class ChangePasswordRequest {

        @NotBlank(message = "Current password is required")
        private String currentPassword;

        @NotBlank(message = "New password is required")
        @Size(min = 8, message = "New password must be at least 8 characters")
        @Pattern(
            regexp = "^(?=.*[A-Za-z])(?=.*\\d).+$",
            message = "New password must contain at least one letter and one number"
        )
        private String newPassword;
    }

    @Data @Builder @NoArgsConstructor @AllArgsConstructor
    public static class ProfileResponse {
        private Long             id;
        private String           firstName;
        private String           lastName;
        private String           email;
        private String           phone;
        private Set<String>      roles;
        private LocalDateTime    createdAt;
    }
}
