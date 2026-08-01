# Security

This document explains the security posture and the reasoning behind it —
not just what's implemented, but why, so a future maintainer can extend it
correctly instead of accidentally weakening it.

## Authentication

- **Passwords**: BCrypt, cost factor 12 (~250ms/hash — high enough to
  resist offline brute force, low enough not to bottleneck login
  throughput).
- **Tokens**: short-lived access token (15 min default) + HttpOnly refresh
  cookie (7 days default), both JWT, HMAC-signed (JJWT auto-selects
  HS256/384/512 based on the strength of the key derived from
  `JWT_SECRET` — see `JwtUtil`). The secret is never hardcoded and never
  committed; the bundled dev-only fallback is exactly that — a fallback for
  local development, always overridden via the `JWT_SECRET` environment
  variable in any real deployment.
- **Revocation**: every token carries a `tv` (tokenVersion) claim. Logging
  out increments `User.tokenVersion` in the database; every previously
  issued token (access AND refresh) fails validation immediately, even
  though it hasn't expired. This is the mechanism behind "deactivating a
  user takes effect on their next request" and "logout actually logs out."
- **The refresh token never appears in a JSON response body or
  localStorage.** It's set directly as an HttpOnly cookie by
  `AuthController`, scoped to `Path=/api/auth`. JavaScript — including an
  XSS payload — cannot read it.
- **Cross-origin cookie delivery**: in the reference deployment, frontend
  (Vercel) and backend (Render) are on different domains, so the refresh
  cookie is sent cross-site. This requires `withCredentials: true` on the
  frontend's HTTP client (already set in `frontend/src/api/axios.js`),
  `Access-Control-Allow-Credentials: true` on the backend (set via
  `configuration.setAllowCredentials(true)` — see "CORS" below), and
  `COOKIE_SECURE=true` (the cookie must be `Secure` for a modern browser
  to send it cross-site at all over HTTPS).

## CORS

CORS is configured via `setAllowedOriginPatterns()` (not the exact-match-
only `setAllowedOrigins()`), specifically so that a single configured
pattern can cover every preview deployment URL a platform like Vercel
generates, e.g.:

```
cors.allowed-origins=https://scms-frontend-swart.vercel.app,https://scms-frontend-*.vercel.app
```

Two things worth knowing if you touch this config:

- `setAllowCredentials(true)` (required for the cross-origin refresh
  cookie above) is compatible with `setAllowedOriginPatterns()` but
  **cannot** be combined with a bare `"*"` passed to
  `setAllowedOrigins()` — the Fetch/CORS spec itself disallows
  credentialed requests with a wildcard origin, and Spring will throw at
  startup if you try.
- A misconfigured or missing origin entry surfaces in the browser as a
  generic "blocked by CORS policy... No 'Access-Control-Allow-Origin'
  header" console error — this is frequently the *visible* symptom of an
  unrelated underlying issue too (e.g. the request 404ing before CORS
  headers would even be attached, if the frontend is calling the wrong
  path). Check the actual request URL and backend logs, not just the
  CORS error text, when diagnosing.

## CSRF threat model

CSRF (Cross-Site Request Forgery) works by exploiting credentials a
browser attaches *automatically* — cookies. This API's primary credential
is a Bearer token in the `Authorization` header, which a cross-site form
or script **cannot** attach automatically; CSRF doesn't apply to any
endpoint authenticated that way (which is everything except two).

The two cookie-authenticated endpoints are `/api/auth/refresh` and
`/api/auth/logout`. Mitigations, layered:

1. The cookie is `SameSite=Strict` in same-site deployments, or
   `SameSite=None; Secure` when frontend and backend are on different
   domains (the reference Vercel+Render deployment) — cross-site
   delivery requires `SameSite=None`, which in turn requires `Secure`
   (HTTPS-only) as a browser-enforced precondition.
2. Even in the worst case (an attacker tricks a logged-in user's browser
   into calling `/api/auth/refresh`), the endpoint only **issues new
   tokens** — it cannot read or modify any application data. A forced
   refresh is, at worst, a no-op from the attacker's perspective.
3. `/api/auth/logout` being CSRF-forced would just log the user out — an
   annoyance, not a data-confidentiality or integrity issue.

Given that risk profile, a full CSRF token (double-submit cookie pattern)
was judged not worth the added complexity for this specific cookie's
blast radius. If you add any FUTURE cookie-authenticated endpoint that
mutates meaningful data, revisit this.

## X-Forwarded-For / IP spoofing

`HttpRequestUtils.extractClientIp()` only trusts the `X-Forwarded-For`
header when the request's actual TCP peer (`request.getRemoteAddr()`,
which cannot be spoofed at the network layer) is in the configured
`security.trusted-proxies` list. If your Spring Boot container is ever
reachable directly (not exclusively through your reverse proxy/PaaS
edge), an untrusted peer's claimed `X-Forwarded-For` is ignored entirely
and the real TCP-layer address is used instead.

**Configure `TRUSTED_PROXIES`** to your actual reverse proxy's IP (or your
PaaS provider's documented edge/ingress IP range, if deploying on a
platform like Render that sits in front of your container) — otherwise
IP-based rate limiting will (safely, not insecurely) attribute every
request to the proxy's own IP instead of the real client.

## Brute-force protection — two independent layers

1. **Account-level lockout** (`User.failedLoginAttempts` /
   `accountLockedUntil`): 5 failed attempts locks the specific account for
   15 minutes. Enforced by Spring Security's own
   `UserDetails.isAccountNonLocked()` contract — there is no code path that
   bypasses it, because the framework itself checks it on every
   authentication attempt.
2. **IP-level throttle** (`login_throttle` table): 20 attempts from one IP
   in 15 minutes (across any combination of email addresses — this is the
   defense against credential stuffing specifically) locks that IP for 15
   minutes. Database-backed, so it's correctly shared across every
   application instance behind a load balancer — a single in-memory map
   (the prior implementation) would let an attacker bypass the limit
   entirely just by hitting a different instance.

A scheduled job (`LoginThrottleCleanupJob`) removes stale, already-expired
throttle rows hourly — it can never clear an *active* lockout early, unlike
a "wipe everything once the cache hits N entries" strategy would.

## Headers

- `Content-Security-Policy: default-src 'self'; frame-ancestors 'none';
  object-src 'none'`
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Strict-Transport-Security` — enabled by default (`HSTS_ENABLED=true`);
  disable **only** for local plain-HTTP development. Render terminates
  TLS at its edge and forwards plain HTTP internally to the container —
  confirm `server.forward-headers-strategy=framework` (or equivalent) is
  set so Spring correctly recognizes the original request as HTTPS for
  HSTS/secure-cookie purposes, rather than seeing an internal HTTP
  connection and treating it as insecure.

## Authorization

- Role check at the URL level (`SecurityConfig` — `/api/admin/**` requires
  `ROLE_ADMIN`) AND at the method level (`@PreAuthorize` on
  STAFF/ADMIN-only methods) AND at the data level (service-layer ownership
  checks — e.g. a STAFF user can only change the status of a complaint
  actually assigned to them, checked in `ComplaintService.assertCanManage`,
  not just "any STAFF user").
- This is deliberate defense in depth: even if one layer has a bug, the
  others still hold.

## Secrets handling

- `JWT_SECRET`, `DB_PASS`, and any SMTP credentials are supplied via
  environment variables on the hosting platform (Render's Environment
  tab), never committed to source control. `.env` is git-ignored;
  `.env.example` documents variable names only, with no real values.
- **If a real secret is ever accidentally exposed** (committed, pasted
  into a chat/ticket, logged, etc.), rotate it immediately rather than
  relying on removing the exposure after the fact — treat any exposed
  `JWT_SECRET` as compromised (regenerate via `openssl rand -base64 64`
  and redeploy) and any exposed database password as compromised (change
  it in Supabase's dashboard and update the corresponding Render env var).

## Things explicitly out of scope for this pass

- No MFA / 2FA.
- No password-reset-via-email flow (an admin can reset a user's status but
  there's no self-service "forgot password" email flow yet).
- No dependency vulnerability scanning in CI (OWASP Dependency-Check, Snyk,
  Trivy) — straightforward to add to `.github/workflows/ci.yml` as a
  follow-up.
- No penetration test has been performed on this codebase.

Report security issues responsibly — this is a portfolio/educational
project, not a project with a formal security disclosure program, but
please don't publish a 0-day against a default demo-account setup that
others might still have running.
