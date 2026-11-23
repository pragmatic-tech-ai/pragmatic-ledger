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

Releases: push a `vX.Y.Z` tag matching `package.json`; GitHub Actions publishes
`ghcr.io/pragmatic-tech-ai/pragmatic-ledger` for linux/amd64 and linux/arm64.

Proprietary; not licensed for use outside Pragmatic.
