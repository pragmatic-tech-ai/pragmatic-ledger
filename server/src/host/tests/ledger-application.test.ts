import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PgSession } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { SqlTestSessions } from '@pragmatic-tech-ai/pragmatic-realm-adapters/testing'
import { FakeOidcHttpClient, FakeOidcIdp } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc/testing'
import { LedgerSettings } from '../../config/ledger-settings.js'
import { LedgerApplication } from '../ledger-application.js'

class AppFixture
{
    public static readonly Dir = mkdtempSync(join(tmpdir(), 'ledger-app-'))

    public static File(name: string, content: string | Buffer): string
    {
        const path = join(AppFixture.Dir, name)
        writeFileSync(path, content)
        return path
    }
}

describe('LedgerApplication (composed, pg-mem, fake IdPs)', () =>
{
    let app: LedgerApplication
    let realm: FakeOidcIdp
    let realmHttp: FakeOidcHttpClient
    let main: string
    let hooks: string

    before(async () =>
    {
        realm = await FakeOidcIdp.Create('https://login.pragmatic-tech.ai/realms/pragmatic')
        realm.EndSessionEndpoint = realm.Issuer + '/protocol/openid-connect/logout'
        realmHttp = new FakeOidcHttpClient(realm)
        const central = await FakeOidcIdp.Create('https://login.pragmatic-tech.ai/realms/central')
        const bundle = join(AppFixture.Dir, 'ui')
        mkdirSync(bundle)
        writeFileSync(join(bundle, 'index.html'), '<!doctype html><title>Pragmatic Ledger</title>')
        const settings = LedgerSettings.FromEnvironment({
            PRAGMATIC_LEDGER_PUBLIC_URL: 'http://127.0.0.1',
            PRAGMATIC_LEDGER_DATABASE_URL_FILE: AppFixture.File('db', 'postgres://unused'),
            PRAGMATIC_LEDGER_REALM_ISSUER: realm.Issuer,
            PRAGMATIC_LEDGER_REALM_CLIENT_ID: 'pragmatic-ledger',
            PRAGMATIC_LEDGER_REALM_CLIENT_SECRET_FILE: AppFixture.File('client', 'realm-client-secret\n'),
            PRAGMATIC_LEDGER_SESSION_TOKEN_KEY_FILE: AppFixture.File('token-key', randomBytes(32).toString('base64url')),
            PRAGMATIC_LEDGER_CENTRAL_ISSUER: central.Issuer,
            PRAGMATIC_LEDGER_CENTRAL_AUDIENCE: 'pragmatic-cabinet',
            PRAGMATIC_LEDGER_API_SECRET_FILE: AppFixture.File('api', randomBytes(32)),
            PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE: AppFixture.File('paddle', 'pdl_sdbx_apikey_test\n'),
            PRAGMATIC_LEDGER_PADDLE_WEBHOOK_SECRET_FILE: AppFixture.File('hook', 'pdl_ntfset_secret\n'),
            PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL: 'http://127.0.0.1:9',
            PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE: AppFixture.File('ent', randomBytes(32)),
        })
        app = await LedgerApplication.Compose(settings, { Session: new PgSession(SqlTestSessions.MemPool()), RealmHttp: realmHttp, CentralHttp: new FakeOidcHttpClient(central), BundleRoot: bundle })
        await app.Main.Listen(0, '127.0.0.1')
        await app.Webhooks.Listen(0, '127.0.0.1')
        main = 'http://127.0.0.1:' + app.Main.Address().port
        hooks = 'http://127.0.0.1:' + app.Webhooks.Address().port
    })

    after(async () => await app.Stop())

    it('serves health and the UI bundle; seeds the pragmatic client', async () =>
    {
        assert.equal((await fetch(main + '/healthz')).status, 200)
        assert.equal((await fetch(hooks + '/healthz')).status, 200)
        assert.ok((await (await fetch(main + '/')).text()).includes('Pragmatic Ledger'))
        assert.equal((await app.Ledger.Detail('pragmatic')).Grant?.PlanId, 'internal')
    })

    // Signs in through the realm with the given claims; answers the session cookie and the ID token the realm issued.
    const SignIn = async (roles: Record<string, unknown>): Promise<{ Cookie: string; IdToken: string }> =>
    {
        const begin = await fetch(main + '/auth/oidc/begin', { redirect: 'manual' })
        assert.equal(begin.status, 302)
        const authorize = new URL(begin.headers.get('location') ?? '')
        assert.equal(authorize.searchParams.get('redirect_uri'), 'http://127.0.0.1/auth/oidc/callback')
        const idToken = await realm.MintIdToken({ sub: 'staff-1', aud: 'pragmatic-ledger', nonce: authorize.searchParams.get('nonce'), email: 'ann@pragmatic-tech.ai', ...roles })
        realmHttp.NextTokenResponse = realm.TokenResponse(idToken)
        const callback = await fetch(main + '/auth/oidc/callback?code=c&state=' + encodeURIComponent(authorize.searchParams.get('state') ?? ''), { redirect: 'manual' })
        assert.equal(callback.status, 302)
        // Lax: the callback is a cross-site redirect back from the realm's login page (app-host 0.12.0's OIDC default).
        assert.match(callback.headers.get('set-cookie') ?? '', /^ledger_session=[^;]+; HttpOnly; SameSite=Lax;/)
        return { Cookie: (callback.headers.get('set-cookie') ?? '').split(';')[0] as string, IdToken: idToken }
    }
    const StaffClaims = { roles: [], app_roles: { 'pragmatic-ledger': ['staff'], 'pragmatic-platform-admin': ['operator'] } }

    it('signs staff in through the realm; the staff application role opens the API, its absence does not', async () =>
    {
        const staff = (await SignIn(StaffClaims)).Cookie
        assert.equal((await fetch(main + '/api/ledger/clients', { headers: { cookie: staff } })).status, 200)
        const session = await (await fetch(main + '/api/session', { headers: { cookie: staff } })).json() as { claims: Record<string, string[]> }
        assert.deepEqual(session.claims.app_roles, ['staff'])
        const other = (await SignIn({ roles: ['admin'], app_roles: { 'pragmatic-platform-admin': ['operator'] } })).Cookie
        assert.equal((await fetch(main + '/api/ledger/clients', { headers: { cookie: other } })).status, 403)
        assert.equal((await fetch(main + '/api/ledger/clients')).status, 401)
    })

    it('signs out of the realm too: logout answers its end-session endpoint with the ID token as hint, the client and the signed-out page', async () =>
    {
        const staff = await SignIn(StaffClaims)
        const logout = await fetch(main + '/api/logout', { method: 'POST', headers: { cookie: staff.Cookie } })
        assert.equal(logout.status, 200)
        assert.match(logout.headers.get('set-cookie') ?? '', /^ledger_session=;/)
        assert.match(logout.headers.get('cache-control') ?? '', /no-store/)
        const redirect = new URL((await logout.json() as { redirect: string }).redirect)
        assert.equal(redirect.origin + redirect.pathname, realm.Issuer + '/protocol/openid-connect/logout')
        assert.equal(redirect.searchParams.get('id_token_hint'), staff.IdToken)
        assert.equal(redirect.searchParams.get('client_id'), 'pragmatic-ledger')
        assert.equal(redirect.searchParams.get('post_logout_redirect_uri'), 'http://127.0.0.1/signed-out')
        // The ledger session is gone: the next page load signs in again (the realm then asks, its SSO session ended).
        assert.equal((await fetch(main + '/api/session', { headers: { cookie: staff.Cookie } })).status, 401)
        assert.equal((await fetch(main + '/api/ledger/clients', { headers: { cookie: staff.Cookie } })).status, 401)
    })

    it('a stale cookie still signs out of the realm, without a hint (the realm asks to confirm)', async () =>
    {
        const logout = await fetch(main + '/api/logout', { method: 'POST', headers: { cookie: 'ledger_session=stale' } })
        assert.equal(logout.status, 200)
        const redirect = new URL((await logout.json() as { redirect: string }).redirect)
        assert.equal(redirect.searchParams.get('id_token_hint'), null)
        assert.equal(redirect.searchParams.get('client_id'), 'pragmatic-ledger')
        assert.equal(redirect.searchParams.get('post_logout_redirect_uri'), 'http://127.0.0.1/signed-out')
    })

    it('serves the signed-out page from the UI bundle', async () =>
    {
        const page = await fetch(main + '/signed-out')
        assert.equal(page.status, 200)
        assert.ok((await page.text()).includes('Pragmatic Ledger'))
    })

    it('keeps the webhook on its own listener and nothing else there', async () =>
    {
        const post = (base: string, path: string): Promise<Response> => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
        assert.equal((await post(hooks, '/webhooks/paddle')).status, 401)
        // The mesh listener has no webhook route: the path falls to the UI bundle, which takes GETs only.
        assert.equal((await post(main, '/webhooks/paddle')).status, 405)
        assert.equal((await fetch(hooks + '/api/ledger/clients')).status, 404)
        assert.equal((await post(hooks, '/internal/ledger/v1/list-plans')).status, 404)
        assert.equal((await post(main, '/internal/ledger/v1/list-plans')).status, 401)
    })
})
