package com.scms.controller;

import com.scms.dto.ProfileDtos.ProfileResponse;
import com.scms.dto.ProfileDtos.UpdateProfileRequest;
import com.scms.model.User;
import com.scms.service.ProfileService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/**
 * UserController — "my account" self-service endpoints, available to any
 * authenticated user regardless of role.
 *
 * Password changes live in AuthController (POST /api/auth/change-password)
 * instead of here — see AuthService.changePassword()'s javadoc for why a
 * credential change is treated differently (token reissue) from a profile
 * field change.
 */
@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
public class UserController {

    private final ProfileService profileService;

    @GetMapping("/me")
    public ResponseEntity<ProfileResponse> getMyProfile(@AuthenticationPrincipal User actor) {
        return ResponseEntity.ok(profileService.getProfile(actor));
    }

    @PatchMapping("/me")
    public ResponseEntity<ProfileResponse> updateMyProfile(
            @Valid @RequestBody UpdateProfileRequest req,
            @AuthenticationPrincipal User actor) {
        return ResponseEntity.ok(profileService.updateProfile(actor, req));
    }
}
