import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PgSession } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { SqlTestSessions } from '@pragmatic-tech-ai/pragmatic-realm-adapters/testing'
import { FakeOidcHttpClient, FakeOidcIdp } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc/testing'
import { SessionTokenVault } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { OidcTokenSet } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'
import { LedgerSettings } from '../../config/ledger-settings.js'
import { LedgerApplication } from '../ledger-application.js'

class AppFixture
{
    public static readonly Dir = mkdtempSync(join(tmpdir(), 'ledger-app-'))
    public static readonly PublicUrl = 'http://127.0.0.1'
    public static readonly SignedOutUrl = 'http://127.0.0.1/signed-out'
    public static readonly EndSessionPath = '/protocol/openid-connect/logout'
    public static readonly ClientId = 'pragmatic-ledger'
    public static readonly Logout = '/api/logout'
    public static readonly TokenKey = randomBytes(32).toString('base64url')
    public static readonly CookiePrefix = 'ledger_session='

    public static Settings(realm: FakeOidcIdp, central: FakeOidcIdp): LedgerSettings
    {
        const F = AppFixture
        return LedgerSettings.FromEnvironment({
            PRAGMATIC_LEDGER_PUBLIC_URL: F.PublicUrl,
            PRAGMATIC_LEDGER_DATABASE_URL_FILE: F.File('db', 'postgres://unused'),
            PRAGMATIC_LEDGER_REALM_ISSUER: realm.Issuer,
            PRAGMATIC_LEDGER_REALM_CLIENT_ID: F.ClientId,
            PRAGMATIC_LEDGER_REALM_CLIENT_SECRET_FILE: F.File('client', 'realm-client-secret\n'),
            PRAGMATIC_LEDGER_SESSION_TOKEN_KEY_FILE: F.File('token-key', F.TokenKey),
            PRAGMATIC_LEDGER_CENTRAL_ISSUER: central.Issuer,
            PRAGMATIC_LEDGER_CENTRAL_AUDIENCE: 'pragmatic-cabinet',
            PRAGMATIC_LEDGER_API_SECRET_FILE: F.File('api', randomBytes(32)),
            PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE: F.File('paddle', 'pdl_sdbx_apikey_test\n'),
            PRAGMATIC_LEDGER_PADDLE_WEBHOOK_SECRET_FILE: F.File('hook', 'pdl_ntfset_secret\n'),
            PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL: 'http://127.0.0.1:9',
            PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE: F.File('ent', randomBytes(32)),
        })
    }

    public static async TokenRows(session: PgSession): Promise<number>
    {
        return (await session.Query(AppFixture.CountTokensSql, [])).length
    }

    private static readonly CountTokensSql = 'SELECT session_id FROM app_host_session_tokens'
    private static readonly SealedSql = 'SELECT sealed FROM app_host_session_tokens'

    /** The token sets sealed for the session `cookie` carries, opened with the ledger's key. */
    public static async SealedFor(session: PgSession, cookie: string): Promise<OidcTokenSet[]>
    {
        const vault = SessionTokenVault.FromSecret(AppFixture.TokenKey)
        const bearer = cookie.slice(AppFixture.CookiePrefix.length)
        const rows = await session.Query(AppFixture.SealedSql, []) as Array<{ sealed: string }>
        return rows.map(row => vault.Open(bearer, row.sealed)).filter((t): t is OidcTokenSet => t !== undefined)
    }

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
    let database: PgSession

    before(async () =>
    {
        realm = await FakeOidcIdp.Create('https://login.pragmatic-tech.ai/realms/pragmatic')
        realm.EndSessionEndpoint = realm.Issuer + '/protocol/openid-connect/logout'
        realmHttp = new FakeOidcHttpClient(realm)
        const central = await FakeOidcIdp.Create('https://login.pragmatic-tech.ai/realms/central')
        const bundle = join(AppFixture.Dir, 'ui')
        mkdirSync(bundle)
        writeFileSync(join(bundle, 'index.html'), '<!doctype html><title>Pragmatic Ledger</title>')
        const settings = AppFixture.Settings(realm, central)
        database = new PgSession(SqlTestSessions.MemPool())
        app = await LedgerApplication.Compose(settings, { Session: database, RealmHttp: realmHttp, CentralHttp: new FakeOidcHttpClient(central), BundleRoot: bundle })
        await app.Main.Listen(0, '127.0.0.1')
        await app.Webhooks.Listen(0, '127.0.0.1')
        main = 'http://127.0.0.1:' + app.Main.Address().port
        hooks = 'http://127.0.0.1:' + app.Webhooks.Address().port
    })

    after(async () => await app.Stop())

    it('a realm whose discovery fails still signs the ledger out: logout answers the absolute signed-out page', async () =>
    {
        const failing = await FakeOidcIdp.Create('https://login.pragmatic-tech.ai/realms/unreachable')
        const http = new FakeOidcHttpClient(failing)
        const unreachable = { GetJson: async (): Promise<unknown> => { throw new Error('realm unreachable') }, PostForm: (url: string, fields: ReadonlyMap<string, string>) => http.PostForm(url, fields) }
        const bundle = join(AppFixture.Dir, 'ui')
        const offline = await LedgerApplication.Compose(AppFixture.Settings(failing, failing), { Session: new PgSession(SqlTestSessions.MemPool()), RealmHttp: unreachable, CentralHttp: unreachable, BundleRoot: bundle })
        await offline.Main.Listen(0, '127.0.0.1')
        try
        {
            const logout = await fetch('http://127.0.0.1:' + offline.Main.Address().port + AppFixture.Logout, { method: 'POST', headers: { cookie: 'ledger_session=stale' } })
            assert.equal(logout.status, 200)
            assert.equal((await logout.json() as { redirect: string }).redirect, AppFixture.SignedOutUrl)
        }
        finally
        {
            await offline.Main.Close()
        }
    })

    it('serves health and the UI bundle; seeds the pragmatic client', async () =>
    {
        assert.equal((await fetch(main + '/healthz')).status, 200)
        assert.equal((await fetch(hooks + '/healthz')).status, 200)
        assert.ok((await (await fetch(main + '/')).text()).includes('Pragmatic Ledger'))
        assert.equal((await app.Ledger.Detail('pragmatic')).Tenants[0]?.Grant?.PlanId, 'internal')
    })

    // Signs in through the realm with the given claims; answers the session cookie and the ID token the realm issued.
    const SignIn = async (roles: Record<string, unknown>): Promise<{ Cookie: string; IdToken: string }> =>
    {
        const begin = await fetch(main + '/auth/oidc/begin', { redirect: 'manual' })
        assert.equal(begin.status, 302)
        const authorize = new URL(begin.headers.get('location') ?? '')
        assert.equal(authorize.searchParams.get('redirect_uri'), 'http://127.0.0.1/auth/oidc/callback')
        // Data-minimal: no offline_access, so the realm issues no refresh token that outlives the session.
        assert.equal(authorize.searchParams.get('scope'), LedgerApplication.SignInScopes.join(' '))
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

    // Signs in from a begin carrying `return`; answers where the callback lands.
    const SignInReturning = async (returnTo: string): Promise<string | null> =>
    {
        const begin = await fetch(main + '/auth/oidc/begin?return=' + encodeURIComponent(returnTo), { redirect: 'manual' })
        assert.equal(begin.status, 302)
        const authorize = new URL(begin.headers.get('location') ?? '')
        assert.ok(!authorize.search.includes('approval'), 'the return path is never in the authorize URL')
        assert.equal(authorize.searchParams.get('return'), null)
        const idToken = await realm.MintIdToken({ sub: 'staff-1', aud: 'pragmatic-ledger', nonce: authorize.searchParams.get('nonce'), email: 'ann@pragmatic-tech.ai', ...StaffClaims })
        realmHttp.NextTokenResponse = realm.TokenResponse(idToken)
        const callback = await fetch(main + '/auth/oidc/callback?code=c&state=' + encodeURIComponent(authorize.searchParams.get('state') ?? ''), { redirect: 'manual' })
        assert.equal(callback.status, 302)
        return callback.headers.get('location')
    }

    it('the approval link survives sign-in: a begin with return=/?approval=x lands the callback on /?approval=x', async () =>
    {
        assert.equal(await SignInReturning('/?approval=x'), '/?approval=x')
        assert.equal(await SignInReturning('/?approval=h3xoijzkYI_uCaJ2EEkiuA'), '/?approval=h3xoijzkYI_uCaJ2EEkiuA')
    })

    it('a return the policy refuses (another origin, a scheme, a backslash) falls back to the default /', async () =>
    {
        for (const hostile of ['//evil.com', 'https://evil.com/?approval=x', '/\\evil.com', '/%2f%2fevil.com'])
        {
            assert.equal(await SignInReturning(hostile), '/', hostile)
        }
    })

    it('the approval link, signed out: GET /?approval=<id> serves the staff UI (whose shell begins sign-in with the return)', async () =>
    {
        const page = await fetch(main + '/?approval=x', { redirect: 'manual' })
        assert.equal(page.status, 200)
        assert.ok((await page.text()).includes('Pragmatic Ledger'))
    })

    it('signs out of the realm too: logout answers its end-session endpoint with the ID token as hint, the client and the signed-out page', async () =>
    {
        const staff = await SignIn(StaffClaims)
        const before = await AppFixture.TokenRows(database)
        assert.ok(before > 0, 'the sign-in sealed its tokens beside the session')
        const logout = await fetch(main + AppFixture.Logout, { method: 'POST', headers: { cookie: staff.Cookie } })
        assert.equal(logout.status, 200)
        assert.equal(await AppFixture.TokenRows(database), before - 1, 'logout deletes the sealed tokens')
        assert.match(logout.headers.get('set-cookie') ?? '', /^ledger_session=;/)
        assert.match(logout.headers.get('cache-control') ?? '', /no-store/)
        const redirect = new URL((await logout.json() as { redirect: string }).redirect)
        assert.equal(redirect.origin + redirect.pathname, realm.Issuer + AppFixture.EndSessionPath)
        assert.equal(redirect.searchParams.get('id_token_hint'), staff.IdToken)
        assert.equal(redirect.searchParams.get('client_id'), AppFixture.ClientId)
        assert.equal(redirect.searchParams.get('post_logout_redirect_uri'), AppFixture.SignedOutUrl)
        // The ledger session is gone: the next page load signs in again (the realm then asks, its SSO session ended).
        assert.equal((await fetch(main + '/api/session', { headers: { cookie: staff.Cookie } })).status, 401)
        assert.equal((await fetch(main + '/api/ledger/clients', { headers: { cookie: staff.Cookie } })).status, 401)
    })

    it('keeps the ID token alone for the logout hint: no access or refresh token is sealed', async () =>
    {
        const staff = await SignIn(StaffClaims)
        assert.ok(staff.Cookie.startsWith(AppFixture.CookiePrefix))
        const sealed = await AppFixture.SealedFor(database, staff.Cookie)
        assert.equal(sealed.length, 1, 'the sealed set of the session opens with its bearer')
        assert.deepEqual([sealed[0].IdToken, sealed[0].AccessToken, sealed[0].AccessTokenExpiresAt, sealed[0].RefreshToken], [staff.IdToken, null, null, null])
        const logout = await fetch(main + AppFixture.Logout, { method: 'POST', headers: { cookie: staff.Cookie } })
        const redirect = new URL((await logout.json() as { redirect: string }).redirect)
        assert.equal(redirect.searchParams.get('id_token_hint'), staff.IdToken, 'the logout still sends the hint')
    })

    it('a stale cookie still signs out of the realm, without a hint (the realm asks to confirm)', async () =>
    {
        const logout = await fetch(main + AppFixture.Logout, { method: 'POST', headers: { cookie: 'ledger_session=stale' } })
        assert.equal(logout.status, 200)
        const redirect = new URL((await logout.json() as { redirect: string }).redirect)
        assert.equal(redirect.searchParams.get('id_token_hint'), null)
        assert.equal(redirect.searchParams.get('client_id'), AppFixture.ClientId)
        assert.equal(redirect.searchParams.get('post_logout_redirect_uri'), AppFixture.SignedOutUrl)
    })

    it('a signed-out browser at the signed-out page gets the staff UI there: no session needed, no redirect to the realm', async () =>
    {
        const page = await fetch(main + LedgerApplication.SignedOutPath, { redirect: 'manual' })
        assert.equal(page.status, 200)
        assert.equal(page.headers.get('location'), null)
        assert.match(page.headers.get('content-type') ?? '', /text\/html/)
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
