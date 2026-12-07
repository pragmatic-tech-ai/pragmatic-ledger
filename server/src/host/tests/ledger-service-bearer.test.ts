import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { IncomingMessage } from 'node:http'
import { AutomationPrincipal } from '@pragmatic-tech-ai/pragmatic-app-host'
import { RealmRoleClaims } from '@pragmatic-tech-ai/pragmatic-identity'
import type { IHttpClient } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'
import { FakeOidcHttpClient, FakeOidcIdp } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc/testing'
import { LedgerServiceBearer, LedgerServiceBearerSettings } from '../ledger-service-bearer.js'

/**
 * The ledger's service-token authenticator over a fake staff realm (B2's test-key pattern): a correctly shaped
 * `at+jwt` for the ledger resource becomes an automation session (Subject agent:<id>, service-marked, the staff
 * app_roles, no email); every other token is refused so the gate falls through to its cookie path.
 */
class Fixture
{
    public static readonly Issuer = 'https://login.pragmatic-tech.ai/realms/pragmatic'
    public static readonly OtherIssuer = 'https://login.pragmatic-tech.ai/realms/other'
    public static readonly Resource = 'pragmatic-ledger'
    public static readonly OtherResource = 'pragmatic-platform-admin'
    public static readonly ClientId = 'coordinator'
    public static readonly StaffRole = 'staff'
    public static readonly Agent = 'agent:coordinator'
    public static readonly EmailClaim = 'email'
    public static readonly BearerPrefix = 'Bearer '
    public static readonly TokenType = 'at+jwt'

    public static Request(authorization: string | undefined): IncomingMessage
    {
        return { headers: authorization === undefined ? {} : { authorization } } as unknown as IncomingMessage
    }

    public static Bearer(idp: FakeOidcIdp): LedgerServiceBearer
    {
        const settings = new LedgerServiceBearerSettings(idp.Issuer, idp.DiscoveryUrl, Fixture.Resource, undefined, new FakeOidcHttpClient(idp))
        return new LedgerServiceBearer(settings)
    }

    public static ServiceClaims(audience: string = Fixture.Resource): Record<string, unknown>
    {
        return {
            sub: 'service:' + Fixture.ClientId,
            aud: audience,
            azp: Fixture.ClientId,
            pragmatic_principal: 'service',
            app_roles: { [Fixture.Resource]: [Fixture.StaffRole] },
        }
    }
}

/** A staff realm that cannot be reached: every call fails and is counted. */
class UnreachableRealm implements IHttpClient
{
    private static readonly Down = 'connect ECONNREFUSED (the staff realm is down)'
    public Calls = 0

    public GetJson(): Promise<unknown>
    {
        this.Calls++
        return Promise.reject(new Error(UnreachableRealm.Down))
    }

    public PostForm(): Promise<unknown>
    {
        this.Calls++
        return Promise.reject(new Error(UnreachableRealm.Down))
    }
}

describe('LedgerServiceBearer', () =>
{
    it('turns a valid service token into an automation session: agent:<id>, service-marked, the staff app_roles, no email', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = Fixture.Bearer(idp)
        const token = await idp.MintIdToken(Fixture.ServiceClaims(), { typ: Fixture.TokenType })
        const session = await bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + token))
        assert.notEqual(session, null)
        assert.equal(session?.Subject, Fixture.Agent)
        assert.equal(AutomationPrincipal.IsService(session), true)
        assert.deepEqual(session?.Claims.Values(RealmRoleClaims.AppRolesClaim), [Fixture.StaffRole])
        assert.equal(session?.Claims.First(Fixture.EmailClaim), undefined)
    })

    it('returns null when there is no Authorization header, or it is not a Bearer', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = Fixture.Bearer(idp)
        assert.equal(await bearer.Authenticate(Fixture.Request(undefined)), null)
        assert.equal(await bearer.Authenticate(Fixture.Request('Basic abc')), null)
    })

    it('returns null for a token minted for another console resource (wrong aud)', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = Fixture.Bearer(idp)
        const token = await idp.MintIdToken(Fixture.ServiceClaims(Fixture.OtherResource), { typ: Fixture.TokenType })
        assert.equal(await bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + token)), null)
    })

    it('returns null for a token whose typ is not at+jwt (an id token is never taken for an access token)', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = Fixture.Bearer(idp)
        const token = await idp.MintIdToken(Fixture.ServiceClaims())
        assert.equal(await bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + token)), null)
    })

    it('returns null for an expired service token', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = Fixture.Bearer(idp)
        const token = await idp.MintIdToken(Fixture.ServiceClaims(), { typ: Fixture.TokenType, expSecondsFromNow: -3600 })
        assert.equal(await bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + token)), null)
    })

    it('returns null for a token from another issuer (the staff realm issuer is checked exactly)', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const other = await FakeOidcIdp.Create(Fixture.OtherIssuer)
        const bearer = Fixture.Bearer(idp)
        const token = await other.MintIdToken(Fixture.ServiceClaims(), { typ: Fixture.TokenType })
        assert.equal(await bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + token)), null)
    })

    it('returns null for a token whose pragmatic_principal is absent or not service', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = Fixture.Bearer(idp)
        const noPrincipal = { ...Fixture.ServiceClaims() }
        delete noPrincipal.pragmatic_principal
        const person = { ...Fixture.ServiceClaims(), pragmatic_principal: 'person' }
        assert.equal(await bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + await idp.MintIdToken(noPrincipal, { typ: Fixture.TokenType }))), null)
        assert.equal(await bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + await idp.MintIdToken(person, { typ: Fixture.TokenType }))), null)
    })

    it('never asks an unreachable realm about the cabinet link secret or a customer id token: both fall through as null', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const realm = new UnreachableRealm()
        const bearer = new LedgerServiceBearer(new LedgerServiceBearerSettings(idp.Issuer, idp.DiscoveryUrl, Fixture.Resource, undefined, realm))
        const linkSecret = 'ql5Yb3sVJx0m9q2r8T1uVwXyZaBcDeFgHiJkLmNoPq'
        const idToken = await idp.MintIdToken(Fixture.ServiceClaims())
        assert.equal(await bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + linkSecret)), null)
        assert.equal(await bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + idToken)), null)
        assert.equal(await bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + 'a.b.c')), null)
        assert.equal(realm.Calls, 0)
    })

    it('still surfaces an unreachable realm for a genuine at+jwt service token (an outage is not an anonymous request)', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const realm = new UnreachableRealm()
        const bearer = new LedgerServiceBearer(new LedgerServiceBearerSettings(idp.Issuer, idp.DiscoveryUrl, Fixture.Resource, undefined, realm))
        const token = await idp.MintIdToken(Fixture.ServiceClaims(), { typ: Fixture.TokenType })
        await assert.rejects(bearer.Authenticate(Fixture.Request(Fixture.BearerPrefix + token)))
        assert.ok(realm.Calls > 0)
    })

    it('takes typ at+jwt and application/at+jwt in any case as a candidate, and nothing else', () =>
    {
        const header = (h: object): string => Buffer.from(JSON.stringify(h)).toString('base64url') + '.e30.sig'
        assert.equal(LedgerServiceBearer.IsServiceTokenCandidate(header({ typ: 'at+jwt' })), true)
        assert.equal(LedgerServiceBearer.IsServiceTokenCandidate(header({ typ: 'application/AT+JWT' })), true)
        assert.equal(LedgerServiceBearer.IsServiceTokenCandidate(header({ typ: 'JWT' })), false)
        assert.equal(LedgerServiceBearer.IsServiceTokenCandidate(header({})), false)
        assert.equal(LedgerServiceBearer.IsServiceTokenCandidate('opaque-secret'), false)
    })
})
