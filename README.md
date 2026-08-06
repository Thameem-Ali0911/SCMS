# SCMS — Smart Complaint Management System

**v2.1 — Cloud Deployed.** A full-stack grievance/complaint management
system: students file complaints, staff pick them up and resolve them,
admins oversee everything and run reports. Built with Spring Boot 3,
React 18, and PostgreSQL, deployed on Render (backend) + Vercel (frontend)
+ Supabase (database).

SCMS : [scms-app](https://scms-frontend-swart.vercel.app/login)

This version is a ground-up production-hardening pass over a prior student
project, since migrated from a local Docker/MySQL setup to a real
multi-provider cloud deployment. See [CHANGELOG.md](./CHANGELOG.md) for the
complete list of changes, and [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
/ [docs/SECURITY.md](./docs/SECURITY.md) for deeper technical detail.

**Live demo:** frontend at your Vercel deployment URL; backend API at your
Render deployment URL (see `docs/ARCHITECTURE.md` for how they're wired
together).

---

## What's in here

```
scms/
├── backend/      Spring Boot 3 REST API (Java 17, PostgreSQL, Flyway, JWT)
├── frontend/      React 18 + Vite SPA
├── docker-compose.yml    (local dev only — see below)
└── docs/          Architecture & security notes
```

- **Roles:** USER (student), STAFF (handles assigned complaints), ADMIN
  (full oversight: users, categories, reports, assignment).
- **Lifecycle:** SUBMITTED → IN_REVIEW → IN_PROGRESS → RESOLVED → CLOSED,
  with REJECTED reachable from any open state. See
  `common/ComplaintStatusPolicy.java` for the exact state machine.
- **Assignment workflow:** a STAFF (or ADMIN) member self-assigns from the
  unassigned queue (`/queue`), or an admin assigns a complaint to a specific
  staff member from the Assignments page (`/admin/assignments`).

---

## Quickest start — Docker Compose (local dev)

```bash
git clone <this-repo>
cd scms
cp .env.example .env
# edit .env — at minimum set JWT_SECRET and DB_PASS to real values
docker compose up --build
```

Visit **http://localhost:8080**. The backend, frontend, and a local
PostgreSQL container all start together, with healthchecks gating startup
order. Default demo accounts (non-production profile only — see below):

| Role  | Email              | Password    |
|-------|--------------------|-------------|
| Admin | admin@scms.com     | Admin@1234  |
| Staff | staff@scms.com     | Staff@1234  |
| User  | student@scms.com   | User@1234   |

> **Change these before any real deployment.** They only exist when
> `SPRING_PROFILES_ACTIVE` does **not** include `prod` — see
> `DataSeeder.java`. For a real first admin account, see "First production
> admin" below.

> **Note:** the bundled `docker-compose.yml` runs a local PostgreSQL
> container for convenience — it is not required for cloud deployment
> (see "Deploying" below), where a managed Postgres provider (Supabase,
> RDS, Neon, etc.) is the expected target instead.

---

## Local development (without Docker)

### Prerequisites

| Tool       | Version |
|------------|---------|
| Java       | 17+     |
| Maven      | 3.9+    |
| Node.js    | 18+     |
| PostgreSQL | 15+     |

### Backend

```bash
cd backend
# PostgreSQL must be running locally (or point DB_URL at any reachable instance)
export DB_USER=postgres DB_PASS=yourpassword JWT_SECRET=$(openssl rand -base64 48)
mvn spring-boot:run
```

Flyway runs the schema migrations automatically on startup
(`src/main/resources/db/migration/`). The API is at `http://localhost:8080`,
interactive docs at `http://localhost:8080/swagger-ui.html`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Vite's dev server proxies `/api/*` to `http://localhost:8080` (see
`vite.config.js`) — no CORS configuration needed for local dev, and no
`VITE_API_URL` needs to be set locally (it's only required for a deployed,
split-origin build — see "Split hosting" below).

### Running tests

```bash
cd backend
mvn test
```

Tests run against an in-memory H2 database (`application-test.properties`)
— no PostgreSQL or Docker required just to run the suite. See
`src/test/java/com/scms/` for what's covered: the status-transition state
machine, JWT issuance/validation/revocation, auth flows (registration,
login, lockout, IP throttling), the assignment workflow's access control,
and the soft-delete/aggregate-query behaviour of the repository layer.

> **Note on `@WebMvcTest` slices:** if you add a new controller test,
> remember that `@WebMvcTest` still constructs any registered security
> `Filter` bean (like `JwtAuthFilter`) even with
> `@AutoConfigureMockMvc(addFilters = false)` — that flag only skips
> *invoking* filters during the test, not *building* them. Any filter
> constructor dependency (e.g. `JwtUtil`) needs a `@MockBean` in the test
> class, or the Spring context will fail to load. See
> `AuthControllerTest.java` for a working example.

---

## Environment variables

All variables have safe local-dev defaults baked into
`application.properties` — nothing below is *required* for `mvn
spring-boot:run` against a local PostgreSQL with default credentials. For
any real deployment, set at minimum `JWT_SECRET`, `DB_URL`/`DB_PASS`,
`CORS_ORIGINS`, `COOKIE_SECURE=true`, and `HSTS_ENABLED=true`.

| Variable | Default | Purpose |
|---|---|---|
| `DB_URL`, `DB_USER`, `DB_PASS` | local PostgreSQL | Database connection — **use your provider's connection-pooler URL in production** (see `docs/ARCHITECTURE.md`), not a direct connection |
| `JWT_SECRET` | dev-only placeholder | **Must** be a long random string in any real deployment |
| `JWT_ACCESS_EXPIRY_MS` | 900000 (15 min) | Access token lifetime |
| `JWT_REFRESH_EXPIRY_MS` | 604800000 (7 days) | Refresh token lifetime |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated allowed frontend origins — supports wildcard patterns (e.g. `https://scms-frontend-*.vercel.app`) for platforms that generate per-deploy preview URLs |
| `COOKIE_SECURE` | true | Set `false` only for local plain-HTTP dev |
| `HSTS_ENABLED` | true | Set `false` only for local plain-HTTP dev |
| `TRUSTED_PROXIES` | empty | IPs of reverse proxies allowed to set `X-Forwarded-For` — see `docs/SECURITY.md` |
| `EMAIL_ENABLED` | false | Set `true` + `SMTP_*` to send real emails; otherwise notifications are logged, not sent |
| `SMTP_HOST/PORT/USER/PASS` | empty | SMTP credentials, only used when `EMAIL_ENABLED=true` |
| `SPRING_PROFILES_ACTIVE` | dev | Set to `prod` for real deployments — disables `DataSeeder`'s demo accounts |
| `VITE_API_URL` *(frontend build-time)* | none | **Required** for any split-host deployment (e.g. Vercel + Render) — full absolute URL to the backend, including the `/api` suffix, e.g. `https://scms-backend.onrender.com/api`. Not needed for local dev (Vite's dev proxy handles it) or same-origin Docker Compose deployments. |

---

## Integrating SCMS into another application

SCMS exposes a versionless-but-stable REST API under `/api/**`, documented
interactively at `/swagger-ui.html` (raw OpenAPI JSON at `/v3/api-docs`).
Any frontend — not just the bundled React app — can consume it:

1. **Set `CORS_ORIGINS`** to include the calling site's origin(s),
   comma-separated (wildcard patterns supported — see above).
2. **Authenticate**: `POST /api/auth/login` with `{email, password}`
   returns `{accessToken, expiresInSeconds, userId, firstName, lastName,
   email, roles}` and sets an HttpOnly refresh-token cookie scoped to
   `/api/auth`. Send the access token as `Authorization: Bearer <token>` on
   every subsequent request.
3. **Refresh transparently**: when a request gets `401`, call `POST
   /api/auth/refresh` (send credentials/cookies) to get a new access token
   without forcing the user to log in again — see
   `frontend/src/api/axios.js` for a complete reference implementation of
   this pattern (request queueing included) if you're integrating from
   another JS frontend.
4. **CSRF note**: the refresh/logout endpoints are the only ones that rely
   on a cookie; every other endpoint relies on the `Authorization` header,
   which a cross-site request cannot forge. See `docs/SECURITY.md` for the
   full threat-model writeup.

Example:

```bash
curl -X POST https://your-scms-host/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"student@scms.com","password":"User@1234"}'

curl https://your-scms-host/api/complaints \
  -H "Authorization: Bearer <accessToken from above>"
```

---

## Deploying

### Reference deployment: Render + Vercel + Supabase

This is the deployment topology this project currently runs on, and the
one these docs assume unless noted otherwise.

**1. Database (Supabase):**
- Create a Supabase project. Use the **connection pooler** URL
  (`Project Settings → Database → Connection Pooling`, port `6543`,
  transaction mode), not the direct connection (port `5432`) —
  most PaaS hosts (including Render) route outbound traffic over IPv4
  only, while Supabase's direct connection is IPv6-only by default. The
  pooler is IPv4-reachable.
- Append `?prepareThreshold=0` to the JDBC URL — PgBouncer in transaction
  mode doesn't support server-side prepared statement caching the way
  Hikari otherwise expects.
- Keep `spring.datasource.hikari.maximum-pool-size` conservative (5–10) —
  Supabase's pooler enforces its own per-project connection ceiling,
  especially on free-tier projects.

**2. Backend (Render):**
- Deploy `backend/Dockerfile` as a Web Service.
- Set all required environment variables (see table above) — at minimum
  `DB_URL` (pooler connection string), `DB_USER`, `DB_PASS`, `JWT_SECRET`,
  `CORS_ORIGINS`, `SPRING_PROFILES_ACTIVE=prod`.
- **Size the instance for a JVM + Hibernate workload.** The smallest
  free-tier instance can both (a) get OOM-killed (exit code 137) during
  Hibernate/JPA startup, and (b) suffer CPU-credit throttling severe
  enough to blow past Render's deploy-time port-scan timeout (observed:
  ~5 minute JVM startup on a starved instance). If you see either
  symptom, the fix is a larger instance, not a code change. Optionally
  cap the JVM heap explicitly (`-Xmx`) to avoid the JVM's own memory
  auto-sizing overestimating what's actually available.

**3. Frontend (Vercel):**
- Deploy `frontend/` as a Vite project (`npm run build`, output `dist/`).
- Set the build-time environment variable `VITE_API_URL` to your Render
  backend's public URL **plus `/api`**, e.g.
  `https://scms-backend.onrender.com/api`. This is compiled into the
  static bundle at build time — changing it in the dashboard requires a
  fresh deploy (not just a cache-busted redeploy) to take effect.
- Vercel issues a new preview URL on every non-production deploy — make
  sure your backend's `CORS_ORIGINS` uses a wildcard pattern that covers
  these (see "Environment variables" above), or every preview link will
  hit a CORS failure until manually added.

### Docker Compose (self-hosted, single VM)

The simplest path for a single VM/server, using the bundled local
PostgreSQL container: `docker compose up -d --build` with a real `.env`.
Put a TLS-terminating reverse proxy (Caddy, Nginx, Traefik, or your cloud
provider's load balancer) in front of port 8080 if you need HTTPS at this
layer — set `TRUSTED_PROXIES` to that proxy's IP and `COOKIE_SECURE=true`,
`HSTS_ENABLED=true`.

### Split hosting, generally (any static host + any container host)

The pattern above (Vercel + Render) generalizes: the frontend's `dist/`
build output is a static bundle deployable to any static host (Vercel,
Netlify, S3+CloudFront, GitHub Pages), and the backend is a standard
Docker image deployable to any container host (Railway, Fly.io, ECS, a
VM). The two things that matter regardless of which providers you pick:

1. `VITE_API_URL` must be an absolute URL (including `/api`) pointing at
   wherever the backend actually lives — a relative `/api` path only
   works when frontend and backend share an origin.
2. The backend's `CORS_ORIGINS` must include the frontend's actual
   origin(s).

### First production admin

`DataSeeder` is disabled when `SPRING_PROFILES_ACTIVE` includes `prod` — no
demo accounts with known passwords are created. Create your first real
admin by registering normally (`/register` — creates a USER) and then
promoting that account directly in the database. Against Postgres/Supabase
(via the SQL Editor, or `psql`):

```sql
UPDATE users
SET role = 'ADMIN'
WHERE email = 'your-real-admin-email@example.com';
```

> Adjust the column/table name above to match your actual schema if
> you're using a separate `roles` / `user_roles` join table rather than a
> single `role` column on `users` — check
> `db/migration/V1__baseline_schema.sql` to confirm which shape your
> schema uses. Log out and back in afterward so a fresh JWT is issued with
> the updated role — an already-issued token still carries the old role
> claim until it's refreshed or expires.

---

## Configuring email notifications

Disabled by default (`EMAIL_ENABLED=false`) — complaint-created,
status-changed, and assignment notifications are logged instead of sent, so
the app runs correctly with zero SMTP credentials configured. To enable
real delivery, set `EMAIL_ENABLED=true` and the `SMTP_HOST` / `SMTP_PORT` /
`SMTP_USER` / `SMTP_PASS` variables for any standard SMTP provider (Gmail
with an app password, SendGrid, Mailgun, AWS SES, etc.). See
`notification/SmtpEmailSender.java`.

---

## Known limitations / roadmap

In the interest of transparency (this project's own evaluation history is
literally a public, brutally honest audit — see `EVALUATION.md` if present
in your copy), here's what was deliberately deferred rather than rushed:

- **Rate limiting is database-backed, not Redis.** Correct and
  multi-instance-safe, but higher-latency than Redis at extreme login
  volume. Swap `LoginThrottleRepository`/`LoginAttemptService` for a
  Redis-backed implementation if you ever need that scale — the interface
  boundary is already there.
- **Free-text search is server-side for admins, page-local for
  students/staff.** Full server-side full-text search (Elasticsearch or
  Postgres full-text search) is a real upgrade path, not implemented here.
- **No TypeScript.** The frontend is well-organised JS with clear
  prop/response shapes documented in comments, but not statically typed.
- **No distributed tracing / APM.** Actuator + Prometheus metrics exist;
  OpenTelemetry/Jaeger integration does not.
- **No multi-tenancy, SLA engine, or full WCAG-AA automated testing.**
  These are genuine enterprise-scale features explicitly out of scope for
  this pass — see the original evaluation report's Phase 5 roadmap for the
  full list if you want to keep pushing further.
- **`AdminReportService.averageResolutionHours()`** loads all-time
  resolved/closed complaints into memory — documented in code as a
  scale limitation to revisit with a native aggregate query if your
  complaint volume reaches tens of thousands.
- **No live-data MySQL→PostgreSQL migration tooling.** The v2.1 database
  migration (see CHANGELOG) was performed against a fresh, empty
  database. If you're moving an existing production MySQL dataset onto
  this schema, plan a dedicated ETL step (`pgloader` or equivalent) — not
  covered here.

None of the above block running this in production at realistic
college-complaint-system scale (hundreds to low thousands of users); they're
honestly documented next steps, not hidden gaps.

---

## License

Use freely for educational and portfolio purposes.
