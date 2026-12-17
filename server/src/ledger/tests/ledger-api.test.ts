import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { AppHost, AppHostConfig, ProblemMapper, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ClientKind, CustomerCallAuthenticator } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { RealmTokenVerifier } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'
import { CancelSubscriptionRequest, CancelWhen, LedgerApiClient, LedgerApiError, LedgerApiLink, LedgerApiRoutes, LedgerErrorCode, RegisterClientRequest, RegisterTenantRequest, StartCheckoutRequest, SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { FakeOidcHttpClient, FakeOidcIdp } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc/testing'
import { EntitlementLimits } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { LedgerApiService } from '../ledger-api-service.js'
import { PendingAdminBindingVerifier } from '../pending-admin-binding-verifier.js'
import { LedgerFixtures, LedgerHarness } from '../../tests/support/ledger-harness.js'

class ApiFixture
{
    public static readonly Audience = 'pragmatic-cabinet'

    public Host!: AppHost
    public Client!: LedgerApiClient
    public Harness!: LedgerHarness
    public Idp!: FakeOidcIdp

    public async Start(): Promise<this>
    {
        this.Harness = await (await LedgerHarness.Create()).WithTeamPlan()
        await this.Harness.Service.UpsertPlan({ PlanId: 'internal', Name: 'Internal', Description: '', Limits: EntitlementLimits.Of({ tenants: 1000 }), PaddlePriceId: null, Offered: true })
        this.Idp = await FakeOidcIdp.Create('https://login.pragmatic-tech.ai/realms/central')
        const verifier = PendingAdminBindingVerifier.CustomerVerifier(new RealmTokenVerifier({ Issuer: this.Idp.Issuer, Audience: ApiFixture.Audience, RequireEmail: true, Http: new FakeOidcHttpClient(this.Idp) }), this.Harness.Service)
        const secret = randomBytes(32)
        const routes = new LedgerApiRoutes(new LedgerApiService(this.Harness.Service, this.Harness.Billing), new CustomerCallAuthenticator(LedgerApiLink.CredentialFromSecret(secret), verifier)).MountOn(new RouteTable())
        this.Host = new AppHost(new AppHostConfig(), { Routes: routes, Problems: new ProblemMapper(() => undefined) })
        await this.Host.Listen(0, '127.0.0.1')
        this.Client = new LedgerApiClient('http://127.0.0.1:' + this.Host.Address().port, LedgerApiLink.CredentialFromSecret(secret))
        return this
    }

    public Token(subject = 'u1', overrides: Record<string, unknown> = {}): Promise<string>
    {
        return this.Idp.MintIdToken({ sub: subject, aud: ApiFixture.Audience, email: subject + '@acme.com', ...overrides })
    }
}

class Expect
{
    public static async Code(work: Promise<unknown>, code: LedgerErrorCode): Promise<void>
    {
        await assert.rejects(work, (err: unknown) => err instanceof LedgerApiError && err.LedgerCode === code)
    }
}

describe('ledger internal API (cabinet -> ledger) end to end', () =>
{
    let f: ApiFixture

    beforeEach(async () =>
    {
        f = await new ApiFixture().Start()
    })

    afterEach(async () => await f.Host.Close())

    it('registers, answers my client, lists only offered plans', async () =>
    {
        const token = await f.Token()
        assert.equal(await f.Client.MyClient(token), null)
        const view = await f.Client.RegisterClient(token, new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        assert.equal(view.ClientId, 'acme')
        assert.equal(view.Admins[0]?.Subject, 'u1')
        assert.equal((await f.Client.MyClient(token))?.ClientId, 'acme')
        await Expect.Code(f.Client.RegisterClient(token, new RegisterClientRequest(ClientKind.Organisation, 'Acme')), LedgerErrorCode.AlreadyRegistered)
        assert.deepEqual((await f.Client.ListPlans()).map(p => p.PlanId), ['internal', 'team'])
    })

    it('registers a tenant under a client (no customer token), idempotently, and refuses an unknown client or taken tenant', async () =>
    {
        const token = await f.Token()
        await f.Client.RegisterClient(token, new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await Expect.Code(f.Client.RegisterTenant(new RegisterTenantRequest('ghost', 'ghost-main', 'Ghost')), LedgerErrorCode.UnknownClient)
        const created = await f.Client.RegisterTenant(new RegisterTenantRequest('acme', 'acme-main', 'Main'))
        assert.deepEqual(created.ToJson(), { TenantId: 'acme-main', ClientId: 'acme', Name: 'Main' })
        const again = await f.Client.RegisterTenant(new RegisterTenantRequest('acme', 'acme-main', 'Main renamed'))
        assert.deepEqual(again.ToJson(), created.ToJson())
        const other = await f.Token('u2')
        await f.Client.RegisterClient(other, new RegisterClientRequest(ClientKind.Organisation, 'Globex'))
        await Expect.Code(f.Client.RegisterTenant(new RegisterTenantRequest('globex', 'acme-main', 'Theirs')), LedgerErrorCode.TenantTaken)
    })

    it('refuses a bad link bearer and a bad or foreign customer token', async () =>
    {
        const stranger = new LedgerApiClient('http://127.0.0.1:' + f.Host.Address().port, LedgerApiLink.CredentialFromSecret(randomBytes(32)))
        await Expect.Code(stranger.ListPlans(), LedgerErrorCode.Unauthorized)
        await Expect.Code(f.Client.MyClient('not-a-token'), LedgerErrorCode.NotSignedIn)
        await Expect.Code(f.Client.MyClient(await f.Token('u1', { aud: 'someone-else' })), LedgerErrorCode.NotSignedIn)
        const other = await FakeOidcIdp.Create('https://login.pragmatic-tech.ai/realms/central')
        await Expect.Code(f.Client.MyClient(await other.MintIdToken({ sub: 'u1', aud: ApiFixture.Audience, email: 'u1@acme.com' })), LedgerErrorCode.NotSignedIn)
        await Expect.Code(f.Client.MyClient(await f.Token('u1', { email: undefined })), LedgerErrorCode.NotSignedIn)
    })

    it('starts a checkout (a Paddle transaction, no amounts), then refuses a second subscription', async () =>
    {
        const token = await f.Token()
        await Expect.Code(f.Client.StartCheckout(token, new StartCheckoutRequest('team')), LedgerErrorCode.NoClient)
        await f.Client.RegisterClient(token, new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await f.Harness.Service.RegisterTenant('acme', 'acme', 'Acme')
        await Expect.Code(f.Client.StartCheckout(token, new StartCheckoutRequest('gold')), LedgerErrorCode.UnknownPlan)
        await Expect.Code(f.Client.StartCheckout(token, new StartCheckoutRequest('internal')), LedgerErrorCode.PlanNotPurchasable)
        const reference = await f.Client.StartCheckout(token, new StartCheckoutRequest('team'))
        assert.equal(reference.TransactionId, LedgerFixtures.TransactionId)
        assert.equal(reference.CheckoutUrl, 'https://checkout.example/txn')
        assert.deepEqual(f.Harness.Billing.Checkouts, ['acme|acme|team|' + LedgerFixtures.PriceId + '|'])
        assert.equal((await f.Client.MyClient(token))?.Subscription?.State, SubscriptionState.Pending)
        await f.Harness.Service.ApplySubscription(LedgerFixtures.Update({ TransactionId: LedgerFixtures.TransactionId }))
        await Expect.Code(f.Client.StartCheckout(token, new StartCheckoutRequest('team')), LedgerErrorCode.AlreadySubscribed)
    })

    it('cancels at the period end by default, and immediately when asked', async () =>
    {
        const token = await f.Token()
        await f.Client.RegisterClient(token, new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await f.Harness.Service.RegisterTenant('acme', 'acme', 'Acme')
        await Expect.Code(f.Client.CancelSubscription(token), LedgerErrorCode.NoSubscription)
        await f.Harness.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        f.Harness.Clock.Advance(3_600_000)
        const scheduled = await f.Client.CancelSubscription(token)
        assert.equal(scheduled.State, SubscriptionState.Active)
        assert.equal(scheduled.CancelsAt?.toISOString(), '2026-12-20T10:00:00.000Z')
        f.Harness.Clock.Advance(3_600_000)
        const now = await f.Client.CancelSubscription(token, new CancelSubscriptionRequest(CancelWhen.Immediately))
        assert.equal(now.State, SubscriptionState.Cancelled)
        assert.deepEqual(f.Harness.Billing.Cancels.map(c => c[1]), [CancelWhen.PeriodEnd, CancelWhen.Immediately])
    })

    it('a provider failure is unavailable and changes nothing', async () =>
    {
        const token = await f.Token()
        await f.Client.RegisterClient(token, new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await f.Harness.Service.RegisterTenant('acme', 'acme', 'Acme')
        f.Harness.Billing.Fail = true
        await assert.rejects(f.Client.StartCheckout(token, new StartCheckoutRequest('team')), (err: unknown) => err instanceof LedgerApiError && err.Status === 503)
        assert.equal((await f.Client.MyClient(token))?.Subscription, null)
    })
    it('a pending admin is bound by their first call with the email verified, not before', async () =>
    {
        const ops = await f.Harness.Service.CreateClient(ClientKind.Organisation, 'Acme Ops')
        await f.Harness.Service.AddPendingAdmin(ops.ClientId, f.Idp.Issuer, 'u7@acme.com')
        assert.equal(await f.Client.MyClient(await f.Token('u7', { email_verified: false })), null)
        assert.equal((await f.Client.MyClient(await f.Token('u7', { email_verified: true })))?.ClientId, ops.ClientId)
        assert.deepEqual((await f.Harness.Service.Detail(ops.ClientId)).PendingAdmins, [])
    })
})
