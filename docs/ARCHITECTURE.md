# Architecture

## Overview — reference cloud deployment

```
                    ┌───────────────────────┐
   Browser  ───────▶│  Vercel (frontend)    │── static React/Vite build
                    └───────────┬───────────┘
                                │ HTTPS, cross-origin
                                │ (VITE_API_URL, absolute + "/api")
                    ┌───────────▼───────────┐
                    │  Render (backend)     │── Spring Boot, stateless,
                    │  Spring Boot API      │   JWT-authenticated, CORS-gated
                    └───────────┬───────────┘
                                │ JDBC, via connection pooler
                                │ (Supavisor, port 6543, IPv4)
                    ┌───────────▼───────────┐
                    │  Supabase (PostgreSQL)│
                    └────────────────────────┘
```

Frontend and backend are on **separate origins/domains** in this topology
(unlike the local Docker Compose setup, where Nginx proxies `/api/*` to
the backend on a shared origin). This has two consequences that show up
repeatedly in configuration:

1. The frontend must be given an **absolute** backend URL
   (`VITE_API_URL`, baked in at Vite build time), not a relative `/api`
   path.
2. The backend must **explicitly allow the frontend's origin(s) via
   CORS** — including handling the fact that Vercel issues a new, unique
   URL for every non-production preview deployment (see "CORS and
   multi-origin frontends" below).

Layering inside the backend itself is unchanged from the original design,
strictly one-directional:

```
Controller → Service → Repository → Database
```

Controllers never touch repositories directly. DTOs (`dto/`) are the only
shape that crosses the HTTP boundary — entities (`model/`) never leak into
a JSON response or request body.

## Module map

| Package | Responsibility |
|---|---|
| `controller` | HTTP request/response mapping, validation triggers, role gating |
| `service` | Business logic, transactions, access-control rules |
| `repository` | Spring Data JPA interfaces — the only place SQL/JPQL lives |
| `model` | JPA entities |
| `dto` | API request/response shapes |
| `security` | JWT issuance/validation, the auth filter, request-ID correlation |
| `common` | Cross-cutting, dependency-free utilities (constants, the status state machine, IP extraction) |
| `event` / `notification` | Decoupled, asynchronous side effects (email) |
| `config` | Spring `@Configuration` classes (security, CORS, async, exception handling, demo data) |

## Why services were split (AdminService → 4 services)

The original `AdminService` did user management, reporting, analytics, and
timeline generation in one ~16KB class — four responsibilities, hard to
test in isolation, hard to navigate. It's now:

- `AdminUserService` — user CRUD, role/status changes
- `AdminReportService` — all reporting/analytics aggregate queries
- `AdminAssignmentService` — staff workload visibility for the assignment UI
- `CategoryService` — category reference-table CRUD

Each is independently testable and has one reason to change.

## The N+1 fix, structurally

`ComplaintStatsAggregator` exists because TWO different call sites
(`AdminUserService.listAllUsers()` and `AdminReportService.getTopComplainants()`)
needed the exact same shape of data: "per-user complaint counts, broken
down by open/resolved/total." Rather than fix the N+1 pattern twice (and
risk re-introducing it in one place while fixing the other), one component
computes it once via a single `GROUP BY` query
(`ComplaintRepository.countPerUserGroupedByStatus()`), and both services
share it.

## Status lifecycle

```
SUBMITTED ──► IN_REVIEW ──► IN_PROGRESS ──► RESOLVED ──► CLOSED
    │              │              │
    └──────────────┴──────────────┴────────► REJECTED ──► CLOSED
```

Enforced by `common/ComplaintStatusPolicy.java`. STAFF must follow the
graph; ADMIN may override any transition except leaving `CLOSED` (which is
permanently terminal, protecting historical integrity even from admin
mistakes).

## Assignment workflow

```
Complaint created (SUBMITTED, unassigned)
        │
        ├─ STAFF self-assigns from /queue/unassigned ──► assignedTo=staff, status→IN_REVIEW
        │
        └─ ADMIN assigns from /admin/assignments ──► assignedTo=chosen staff, status→IN_REVIEW

Once assigned: only that assignee (or any ADMIN) can change status further.
```

## Why audit/version writes are synchronous but email is async

`ComplaintVersion` and `AuditLog` writes happen inside the SAME
`@Transactional` boundary as the complaint mutation itself — a grievance
system's audit trail needs to be exactly as durable as the record it
describes; if the audit write fails, the whole operation should roll back.

Email notifications are published as Spring application events
(`event/`) and handled by `NotificationListener` via
`@TransactionalEventListener(phase = AFTER_COMMIT)` + `@Async` — they only
fire after the transaction has definitely committed, and a slow/unreachable
SMTP server can never add latency to the original HTTP request or roll
back a complaint creation.

## Data model

See `backend/src/main/resources/db/migration/` for the authoritative
schema (Flyway-versioned, not Hibernate-generated), written for
PostgreSQL syntax. Key relationships:

- `complaints.category_id → categories.id` (was free-text in the prior
  version)
- `complaints.submitted_by`, `complaints.assigned_to → users.id`
- `complaint_versions.complaint_id → complaints.id` (FK — was an
  unconstrained bare `Long` previously, allowing orphan rows)
- `user_roles` join table — roles are data (a table), not a hardcoded Java
  enum, so adding a new role is a migration, not a code change
- Enum-like value restrictions (`complaints.priority`,
  `complaint_versions.change_type`) are enforced with PostgreSQL `CHECK`
  constraints rather than a native `ENUM` type — this maps cleanly to
  Hibernate's `EnumType.STRING` and avoids the schema-migration pain of
  PostgreSQL's native enum type (which requires `ALTER TYPE ... ADD
  VALUE` outside a transaction to extend). Migrations that add these
  constraints use `DROP CONSTRAINT IF EXISTS` immediately before the `ADD
  CONSTRAINT`, making them safe to re-run if a prior deploy applied them
  partially.

## Deployment topology

### Database: Supabase (managed PostgreSQL) via connection pooler

Two connection paths exist for any Supabase Postgres instance:

- **Direct connection** (port `5432`) — IPv6 by default.
- **Connection pooler / Supavisor** (port `6543`, transaction mode) —
  IPv4-reachable, and the correct choice when your application host's
  outbound networking is IPv4-only (true of Render, and many other PaaS
  providers).

This project connects via the **pooler**. Two follow-on consequences:

1. **`?prepareThreshold=0`** is appended to the JDBC URL — PgBouncer in
   transaction-pooling mode doesn't support the server-side prepared
   statement caching Hikari/the PostgreSQL JDBC driver otherwise assumes
   is available.
2. **HikariCP's `maximum-pool-size` is kept conservative** (5–10). The
   pooler enforces its own connection ceiling per Supabase project,
   independent of whatever Hikari is configured to request — sizing
   Hikari too aggressively just means connection requests queue or fail
   at the pooler layer instead of being a useful safety margin.

### Backend: Render (containerized Spring Boot)

Deployed from `backend/Dockerfile` as a Render Web Service. Two
resource-related failure modes were observed and are documented here
because they look like application bugs but aren't:

- **OOM kill (process exit code 137).** Spring Boot + Hibernate + a
  typical dependency set (JAXB, byte-buddy, Jackson, etc., all visible in
  build/startup logs) has a real baseline memory footprint. The smallest
  Render instance sizes can OOM-kill the JVM before or shortly after
  startup completes. Fix: size the instance appropriately for the
  workload, and optionally cap the JVM heap explicitly (`-Xmx`) so the
  JVM's own container-aware auto-sizing doesn't overcommit.
- **Deploy-time port-scan timeout from CPU throttling.** Render (and
  similar platforms) scan for an open port for a bounded window during
  deploy. On CPU-credit-throttled instances, JVM startup — Hibernate
  bootstrap, `EntityManagerFactory` initialization, Tomcat startup — can
  stretch to several minutes, long enough to exceed that window even
  though the app eventually starts successfully (observable in logs as
  "Started ScmsApplication" arriving well after Render already logged
  "Port scan timeout reached"). Fix: same as above — this is a resourcing
  problem, not a code defect.

### Frontend: Vercel (static Vite build)

Deployed from `frontend/`, built with `npm run build` (output `dist/`).
Two things specific to this host:

- **`VITE_API_URL` is a build-time variable**, compiled into the static
  JS bundle — not read at runtime. Changing it in Vercel's dashboard has
  no effect on an already-built deployment; a fresh build/deploy is
  required.
- **Every non-production deployment gets a unique, unpredictable URL**
  (e.g. `scms-frontend-<hash>-<account>.vercel.app`), separate from the
  stable production domain. The backend's CORS configuration accounts
  for this with a wildcard origin pattern (see "CORS and multi-origin
  frontends" below) rather than requiring the allow-list to be updated
  for every preview link.

## CORS and multi-origin frontends

`SecurityConfig.corsConfigurationSource()` uses
`setAllowedOriginPatterns()` (which supports wildcards) rather than
`setAllowedOrigins()` (exact-match only), specifically to accommodate
Vercel's per-deployment preview URLs without needing a redeploy of the
*backend* every time the *frontend* creates a new preview link:

```
cors.allowed-origins=https://scms-frontend-swart.vercel.app,https://scms-frontend-*.vercel.app
```

`setAllowCredentials(true)` (required for the refresh-token cookie to be
sent cross-origin) is compatible with `setAllowedOriginPatterns()` but
**not** with a bare wildcard `"*"` passed to `setAllowedOrigins()` — this
is a Spring/browser-spec restriction, not a project-specific choice, and
is worth remembering if this config is ever refactored.
