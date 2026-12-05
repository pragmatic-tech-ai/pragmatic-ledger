# pragmatic-ledger

The clients ledger (roadmap 4.3): the commercial record of the platform — clients (organisation or person, one model),
their customer admins (central-login subjects, or an email bound to its subject at the person's first sign-in) and people, plans (limits and an optional Paddle price; no amounts),
entitlements, campaigns and invitation codes, Paddle payment references — Paddle billing (sandbox by default), and the
entitlement statements it sends to the platform admin console. Staff sign in through the Pragmatic tenant's realm and
need the application role `staff` (`pragmatic-ledger:staff` in the realm's claims).

Design: `dev-kit/docs/superpowers/specs/2026-11-20-public-edge-applications-design.md`, the D2 contracts design, and
the plan `dev-kit/docs/superpowers/plans/2026-11-20-d3-clients-ledger.md` (with its rulings).

## Layout

| Workspace | What |
|---|---|
| `packages/pragmatic-commerce-paddle` | Paddle Billing client, webhook signature check, event parsing, sandbox smoke CLI |
| `server` | domain, Postgres store, staff API, ledger internal API, Paddle webhook, entitlement outbox, composition, component descriptor |
| `ui` | staff UI (TypeScript Mural on `pragmatic-app-shell`) |

## Build and test

Packages come from GitHub Packages (`~/.npmrc` needs a `read:packages` token).

```
npm ci
npm run build
npm test                      # pg-mem always; a live Postgres too when PRAGMATIC_TEST_PG_URL is set
sh docker/build-image.sh      # pragmatic-ledger:local, labelled with its component digest
bash docker/smoke-image.sh    # refuses to start without secrets, starts read-only, /healthz, webhook isolation
```

The container listens on 8080 (mesh: staff UI, staff API, ledger internal API) and 8081 (public: the Paddle webhook
only). Its settings are the component descriptor's (`node server/dist/bin/pragmatic-ledger-component.js emit --out
<file>`; in the image at `/pragmatic/component.json`); secrets are mounted files.

Staff sign-out ends the realm's single sign-on session too (RP-initiated logout): the sign-in's tokens are sealed
beside the session under the session token key (`PRAGMATIC_LEDGER_SESSION_TOKEN_KEY_FILE`, at least 32 bytes), and
`/api/logout` sends the browser to the realm's end-session endpoint with the ID token as `id_token_hint`, the client id
and `<public URL>/signed-out` as `post_logout_redirect_uri`, which must be registered for the ledger's client at the
realm. `/signed-out` shows the sign-in page instead of signing straight back in. Sign-in asks for `openid email
profile` only (never `offline_access`), so no offline refresh token is kept; the sealed set is deleted at logout.

## Automation (agentic identities)

The coordinator's realm service account acts in the ledger as itself (`agent:<id>` in the audit), never borrowing a
staff password. The automation gate is **always wired** in `LedgerApplication.Compose` and governs only service-token
requests; a staff human (cookie session) is never touched.

- **Bearer** — `LedgerServiceBearer` verifies an `authorization: Bearer <jwt>` as a realm service access token (RFC 9068
  `at+jwt`) on the staff realm's keys: issuer `PRAGMATIC_LEDGER_REALM_ISSUER` (the same realm that signs staff in),
  audience `PRAGMATIC_LEDGER_SERVICE_AUDIENCE` (default the component name `pragmatic-ledger`), `pragmatic_principal`
  must be `service`, no `sid`/`azp` requirement. It yields a transient session with subject `agent:<id>`, the ledger
  `app_roles` the token grants, and **no email** — so the audit actor is `agent:<id>`, never the owner. Any other token
  yields no service session and the request falls through to the cookie path (401 without a staff cookie).
- **Gate + stores** — C1's `AutomationGate` over `SqlAutomationPolicyRepository` + `SqlApprovalRepository` (the ledger's
  own Postgres). It resolves each catalogued action, then the effective level (ceiling ∧ setting ∧ kill switch), then:
  run (`Autonomous`), queue a 202 approval (`Supervised`), or refuse-and-point (`None`). A `Supervised` action queues an
  approval a staff member resolves; the agent re-sends the identical request with `Pragmatic-Approval: <id>` and it runs
  exactly once.
- **Endpoint** — C1's `AutomationEndpoint` at `/api/automation` (console `ledger`, resolver app-role `staff`): the action
  catalogue with each caller's effective level, the policy (`GET`/`PUT`), and the approval queue (list, approve, refuse).
  Editing the policy and resolving approvals are **Bucket 2 — ceiling `None`** (`ledger.automation.policy-set`,
  `approval-approve`, `approval-refuse`), so no service principal can loosen its own leash regardless of its roles.
- **UI** — two staff sections: **Approvals** (the Supervised queue; approve/refuse with a reason; the only polling page)
  and **Automation** (the kill switch, which persists immediately; per-action `*` settings and per-principal overrides,
  never above the ceiling; the ticket/pending lifetimes). Every ledger UI user is staff, so there is no role gate.
- **`ledger.admin.add` split** (design §5.2) — the add-admin route is payload-discriminated: `ledger.admin.invite` (no
  `Subject` — create-and-invite, the invitee proves their own email at the central login) is `Supervised`;
  `ledger.admin.bind-subject` (a `Subject` is present — binding a raw subject hands over customer-admin power directly)
  is `None`. A malformed or missing body falls back to the route's own `None`.

The completeness invariant holds over the whole mesh table: every staff mutation carries a catalogue id and ceiling,
`POST /api/logout` is catalogued `ledger.session.logout` (`Autonomous`), and the internal ledger API (m2m, HMAC /
central-login, never a service session) stays outside the catalogue. The Paddle webhook is on its own public listener.

Releases: push a `vX.Y.Z` tag matching `package.json`; GitHub Actions publishes
`ghcr.io/pragmatic-tech-ai/pragmatic-ledger` for linux/amd64 and linux/arm64.

Proprietary; not licensed for use outside Pragmatic.
