import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CentralLoginSubject, ClientEntitlementStatement, ClientKind, EntitlementLimits, EntitlementState, EntitlementStatements, TenantEntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { LedgerApiError, LedgerErrorCode, RegisterClientRequest, SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { LedgerService } from '../ledger-service.js'
import { StaffErrorCode, StaffProblem } from '../staff-problem.js'
import { OutboxState } from '../../domain/statement-outbox-entry.js'
import { LedgerFixtures, LedgerHarness } from '../../tests/support/ledger-harness.js'

class Expect
{
    public static async LedgerCode(work: Promise<unknown>, code: LedgerErrorCode): Promise<void>
    {
        await assert.rejects(work, (err: unknown) => err instanceof LedgerApiError && err.LedgerCode === code)
    }

    public static async StaffCode(work: Promise<unknown>, code: StaffErrorCode): Promise<void>
    {
        await assert.rejects(work, (err: unknown) => err instanceof StaffProblem && err.StaffCode === code)
    }
}

describe('LedgerService: registration', () =>
{
    it('registers a client with the caller as its first admin, its id from its name', async () =>
    {
        const h = await LedgerHarness.Create()
        const client = await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme Ltd'))
        assert.equal(client.ClientId, 'acme-ltd')
        const view = await h.Service.ViewOf(client)
        assert.deepEqual(view.Admins.map(a => a.Subject), ['u1'])
        assert.equal(view.Subscription, null)
        assert.equal((await h.Service.ClientOf(LedgerFixtures.Customer()))?.ClientId, 'acme-ltd')
    })

    it('one client per admin; a second client of the same name gets a numbered id', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Person, 'Zoe'))
        await Expect.LedgerCode(h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Person, 'Zoe')), LedgerErrorCode.AlreadyRegistered)
        const second = await h.Service.RegisterClient(LedgerFixtures.Customer('u2', 'z@other.com'), new RegisterClientRequest(ClientKind.Person, 'Zoe'))
        assert.equal(second.ClientId, 'zoe-2')
    })

    it('a code must exist, have uses left and not be expired; the client keeps its campaign', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.CreateCampaign('launch', 'Launch')
        await h.Service.AddCode('launch', { Code: 'LAUNCH', MaxUses: 1, ExpiresAt: null })
        await h.Service.AddCode('launch', { Code: 'OLD', MaxUses: null, ExpiresAt: new Date('2026-11-01T00:00:00.000Z') })
        await Expect.LedgerCode(h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Person, 'Ann', 'NOPE')), LedgerErrorCode.InvalidCode)
        await Expect.LedgerCode(h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Person, 'Ann', 'OLD')), LedgerErrorCode.InvalidCode)
        const client = await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Person, 'Ann', 'LAUNCH'))
        assert.equal(client.CampaignId, 'launch')
        assert.equal(client.InvitationCode, 'LAUNCH')
        await Expect.LedgerCode(h.Service.RegisterClient(LedgerFixtures.Customer('u2'), new RegisterClientRequest(ClientKind.Person, 'Bob', 'LAUNCH')), LedgerErrorCode.InvalidCode)
        assert.equal((await h.Service.CodesOf('launch')).find(c => c.Code === 'LAUNCH')?.Uses, 1)
    })
})

describe('LedgerService: the Pragmatic seed', () =>
{
    it('creates the pragmatic client with one tenant on the internal plan granted and a client cap, once; statements wait for an admin', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.Seed()
        await h.Service.Seed()
        const detail = await h.Service.Detail(LedgerService.PragmaticClientId)
        assert.equal(detail.Client.Kind, ClientKind.Organisation)
        assert.equal(detail.Tenants.length, 1)
        const tenant = detail.Tenants[0]
        assert.equal(tenant?.Tenant.TenantId, LedgerService.PragmaticTenantId)
        assert.equal(tenant?.Grant?.PlanId, LedgerService.InternalPlanId)
        assert.equal(tenant?.Subscription, null)
        assert.equal(tenant?.Entitlement?.State, EntitlementState.Active)
        assert.equal(tenant?.Entitlement?.Version, 1)
        assert.deepEqual(tenant?.Statements, [])
        assert.equal(detail.Cap?.Tenants, 1000)
        assert.equal(detail.ClientEntitlement?.State, EntitlementState.Active)
        assert.equal(detail.ClientEntitlement?.Version, 1)
        assert.deepEqual(detail.ClientStatements, [])
        const internal = await h.Service.Plan(LedgerService.InternalPlanId)
        assert.equal(internal?.Purchasable, false)
        assert.equal(internal?.Offered, false)
        assert.equal(h.Notifier.Count, 0)

        await h.Service.AddAdmin(LedgerService.PragmaticClientId, LedgerFixtures.Customer('owner', 'owner@pragmatic-tech.ai'))
        const after = await h.Service.Detail(LedgerService.PragmaticClientId)
        assert.equal(after.Tenants[0]?.Statements.length, 1)
        const tenantStatement = TenantEntitlementStatement.Parse(JSON.parse(after.Tenants[0]?.Statements[0]?.StatementJson ?? '{}'))
        assert.equal(tenantStatement.ClientId, 'pragmatic')
        assert.equal(tenantStatement.TenantId, 'pragmatic')
        assert.equal(tenantStatement.Version, 2)
        assert.equal(tenantStatement.PlanId, 'internal')
        assert.equal(tenantStatement.Limits.Get('hives'), 1000)
        assert.equal(after.ClientStatements.length, 1)
        const clientStatement = ClientEntitlementStatement.Parse(JSON.parse(after.ClientStatements[0]?.StatementJson ?? '{}'))
        assert.equal(clientStatement.Version, 2)
        assert.equal(clientStatement.Limits.Get('tenants'), 1000)
        assert.equal(clientStatement.State, EntitlementState.Active)
        assert.equal(h.Notifier.Count, 1)
    })
})

describe('LedgerService: subscriptions from Paddle (billed to the tenant)', () =>
{
    const WithAcmeTenant = async (): Promise<LedgerHarness> =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.RegisterTenant('acme', 'acme', 'Acme')
        return h
    }

    it('a pending checkout entitles to nothing; the subscription event entitles the tenant and queues a statement', async () =>
    {
        const h = await WithAcmeTenant()
        await h.Service.RecordCheckout('acme', 'acme', 'team', { TransactionId: LedgerFixtures.TransactionId, CheckoutUrl: null, PaddleCustomerId: null })
        let detail = await h.Service.Detail('acme')
        assert.equal(detail.Tenants[0]?.Subscription?.State, SubscriptionState.Pending)
        assert.equal(detail.Tenants[0]?.Entitlement, null)

        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ TransactionId: LedgerFixtures.TransactionId })), 'acme')
        detail = await h.Service.Detail('acme')
        assert.equal(detail.Tenants[0]?.Subscription?.State, SubscriptionState.Active)
        assert.equal(detail.Tenants[0]?.Subscription?.PaddleSubscriptionId, LedgerFixtures.SubscriptionId)
        assert.equal(detail.Tenants[0]?.Entitlement?.State, EntitlementState.Active)
        assert.deepEqual(detail.Tenants[0]?.Entitlement?.Limits.ToJson(), { hives: 3, tenants: 1, 'verified-domains': 5 })
        assert.equal(detail.Tenants[0]?.Statements[0]?.State, OutboxState.Pending)
        assert.deepEqual(detail.References.map(r => r.Kind).sort(), ['customer', 'price', 'subscription', 'transaction'])
        assert.equal(h.Notifier.Count, 1)
    })

    it('finds the client by the checkout custom data when no checkout is on record', async () =>
    {
        const h = await WithAcmeTenant()
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme', PlanIdHint: 'team' })), 'acme')
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr9', ClientIdHint: 'nobody' })), 'acme')
    })

    it('bills a new subscription to the tenant its custom data names; a foreign or unknown tenant falls back to primary', async () =>
    {
        const h = await WithAcmeTenant()
        await h.Service.RegisterTenant('acme', 'acme-eu', 'Acme EU')
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme', PlanIdHint: 'team', TenantIdHint: 'acme-eu' })), 'acme')
        const tenants = (await h.Service.Detail('acme')).Tenants
        assert.equal(tenants.find(t => t.Tenant.TenantId === 'acme-eu')?.Subscription?.State, SubscriptionState.Active)
        assert.equal(tenants.find(t => t.Tenant.TenantId === 'acme')?.Subscription, null)
        // A tenant hint that is not this client's is ignored: a fresh subscription falls back to the primary tenant.
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhra', PaddleSubscriptionId: 'sub_01hv8x29kz0t586xy6zn1a62ff', ClientIdHint: 'acme', PlanIdHint: 'team', TenantIdHint: 'nobody' })), 'acme')
        assert.equal((await h.Service.Detail('acme')).Tenants.find(t => t.Tenant.TenantId === 'acme')?.Subscription?.State, SubscriptionState.Active)
    })

    it('ignores a redelivered event, an older event and a subscription of nobody', async () =>
    {
        const h = await WithAcmeTenant()
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme', State: SubscriptionState.Cancelled })), null)
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr2', OccurredAt: new Date('2026-11-20T10:00:00.000Z'), State: SubscriptionState.Cancelled })), null)
        assert.equal((await h.Service.Detail('acme')).Tenants[0]?.Subscription?.State, SubscriptionState.Active)
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr3', PaddleSubscriptionId: 'sub_01hv8y5ehszzq0yv20ttx3199z' })), null)
    })

    it('cancelling suspends the tenant with the next version; only the newest statement stays pending', async () =>
    {
        const h = await WithAcmeTenant()
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        await h.Service.ApplySubscription(LedgerFixtures.Update({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr4', EventType: 'subscription.canceled', OccurredAt: new Date('2026-11-21T10:00:00.000Z'), State: SubscriptionState.Cancelled }))
        const tenant = (await h.Service.Detail('acme')).Tenants[0]
        assert.equal(tenant?.Entitlement?.State, EntitlementState.Suspended)
        assert.equal(tenant?.Entitlement?.Version, 2)
        assert.deepEqual(tenant?.Statements.map(s => [s.Version, s.State]), [[2, OutboxState.Pending], [1, OutboxState.Superseded]])
    })

    it('keeps a transaction reference found through the subscription', async () =>
    {
        const h = await WithAcmeTenant()
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        const clientId = await h.Service.ApplyTransaction({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr5', EventType: 'transaction.completed', OccurredAt: new Date(), TransactionId: 'txn_01hv8wptq8987qeep44cyrew99', PaddleCustomerId: null, PaddleSubscriptionId: LedgerFixtures.SubscriptionId, ClientIdHint: null })
        assert.equal(clientId, 'acme')
        assert.ok((await h.Service.Detail('acme')).References.some(r => r.PaddleId === 'txn_01hv8wptq8987qeep44cyrew99'))
    })
})

describe('LedgerService: two tenants, one client (per-tenant billing)', () =>
{
    it('a client with two tenants on different plans issues two tenant statements and one client statement', async () =>
    {
        const h = await LedgerHarness.Create()
        const acme = await h.Service.CreateClient(ClientKind.Organisation, 'Acme')
        await h.Service.AddAdmin(acme.ClientId, LedgerFixtures.Customer())
        await h.Service.SetCap(acme.ClientId, 5)
        await h.Service.UpsertPlan({ PlanId: 'small', Name: 'Small', Description: '', Limits: EntitlementLimits.Of({ hives: 2, 'verified-domains': 1 }), PaddlePriceId: null, Offered: false })
        await h.Service.UpsertPlan({ PlanId: 'large', Name: 'Large', Description: '', Limits: EntitlementLimits.Of({ hives: 9, 'verified-domains': 4 }), PaddlePriceId: null, Offered: false })
        await h.Service.RegisterTenant(acme.ClientId, 'acme-sales', 'Sales')
        await h.Service.RegisterTenant(acme.ClientId, 'acme-ops', 'Ops')
        await h.Service.GrantPlan('acme-sales', 'small')
        await h.Service.GrantPlan('acme-ops', 'large')

        const detail = await h.Service.Detail(acme.ClientId)
        assert.deepEqual(detail.Tenants.map(t => t.Tenant.TenantId).sort(), ['acme-ops', 'acme-sales'])
        const sales = detail.Tenants.find(t => t.Tenant.TenantId === 'acme-sales')
        const ops = detail.Tenants.find(t => t.Tenant.TenantId === 'acme-ops')
        assert.deepEqual(sales?.Entitlement?.Limits.ToJson(), { hives: 2, 'verified-domains': 1 })
        assert.deepEqual(ops?.Entitlement?.Limits.ToJson(), { hives: 9, 'verified-domains': 4 })

        const salesStatement = TenantEntitlementStatement.Parse(JSON.parse(sales?.Statements[0]?.StatementJson ?? '{}'))
        assert.equal(salesStatement.TenantId, 'acme-sales')
        assert.equal(salesStatement.PlanId, 'small')
        assert.equal(salesStatement.ClientId, acme.ClientId)
        const opsStatement = TenantEntitlementStatement.Parse(JSON.parse(ops?.Statements[0]?.StatementJson ?? '{}'))
        assert.equal(opsStatement.PlanId, 'large')

        assert.equal(detail.ClientStatements.length, 1)
        const clientStatement = ClientEntitlementStatement.Parse(JSON.parse(detail.ClientStatements[0]?.StatementJson ?? '{}'))
        assert.equal(clientStatement.Limits.Get('tenants'), 5)
        assert.equal(clientStatement.State, EntitlementState.Active)

        // The dispatcher's three subjects: client:acme + tenant:acme-sales + tenant:acme-ops.
        assert.deepEqual((await h.Store.PendingStatements()).map(s => s.Scope + ':' + s.ScopeId).sort(), ['client:' + acme.ClientId, 'tenant:acme-ops', 'tenant:acme-sales'])
    })

    it('registers a tenant idempotently and refuses one that belongs to another client', async () =>
    {
        const h = await LedgerHarness.Create()
        const acme = await h.Service.CreateClient(ClientKind.Organisation, 'Acme')
        const other = await h.Service.CreateClient(ClientKind.Organisation, 'Other')
        await h.Service.RegisterTenant(acme.ClientId, 't1', 'One')
        await h.Service.RegisterTenant(acme.ClientId, 't1', 'One')
        assert.deepEqual((await h.Service.Detail(acme.ClientId)).Tenants.map(t => t.Tenant.TenantId), ['t1'])
        await Expect.StaffCode(h.Service.RegisterTenant(other.ClientId, 't1', 'One'), StaffErrorCode.TenantTaken)
        await Expect.StaffCode(h.Service.RegisterTenant('nobody', 't2', 'Two'), StaffErrorCode.UnknownClient)
    })
})

describe('LedgerService: staff', () =>
{
    it('a client hold suspends the client scope and a release restores it, each a new version', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.Hold('acme', 'chargeback')
        let detail = await h.Service.Detail('acme')
        assert.equal(detail.ClientEntitlement?.State, EntitlementState.Suspended)
        assert.equal(detail.ClientEntitlement?.Version, 1)
        assert.equal(detail.ClientHold?.Reason, 'chargeback')
        await h.Service.Release('acme')
        detail = await h.Service.Detail('acme')
        assert.equal(detail.ClientEntitlement?.State, EntitlementState.Active)
        assert.equal(detail.ClientEntitlement?.Version, 2)
        assert.equal(detail.ClientHold, null)
    })

    it('a tenant hold suspends one tenant alone', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.RegisterTenant('acme', 'acme', 'Acme')
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        await h.Service.HoldTenant('acme', 'abuse')
        const tenant = (await h.Service.Detail('acme')).Tenants[0]
        assert.equal(tenant?.Entitlement?.State, EntitlementState.Suspended)
        assert.equal(tenant?.Hold?.Reason, 'abuse')
        await h.Service.ReleaseTenant('acme')
        assert.equal((await h.Service.Detail('acme')).Tenants[0]?.Entitlement?.State, EntitlementState.Active)
    })

    it('changing a plan restates the tenants on it', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.RegisterTenant('acme', 'acme', 'Acme')
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        await h.Service.UpsertPlan({ PlanId: 'team', Name: 'Team', Description: 'For teams', Limits: EntitlementLimits.Of({ hives: 6 }), PaddlePriceId: LedgerFixtures.PriceId, Offered: true })
        const tenant = (await h.Service.Detail('acme')).Tenants[0]
        assert.deepEqual(tenant?.Entitlement?.Limits.ToJson(), { hives: 6 })
        assert.equal(tenant?.Entitlement?.Version, 2)
    })

    it('grants only plans without a price to a tenant; an admin of another client is refused; unknown ids are 404s', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.Seed()
        const acme = await h.Service.CreateClient(ClientKind.Organisation, 'Acme')
        await h.Service.RegisterTenant(acme.ClientId, 'acme', 'Acme')
        await Expect.StaffCode(h.Service.GrantPlan('acme', 'team'), StaffErrorCode.PlanPurchasable)
        await Expect.StaffCode(h.Service.GrantPlan('acme', 'gold'), StaffErrorCode.UnknownPlan)
        await Expect.StaffCode(h.Service.GrantPlan('nobody', 'internal'), StaffErrorCode.UnknownTenant)
        await h.Service.AddAdmin(acme.ClientId, LedgerFixtures.Customer())
        await Expect.StaffCode(h.Service.AddAdmin('pragmatic', LedgerFixtures.Customer()), StaffErrorCode.AdminTaken)
        await Expect.StaffCode(h.Service.RemoveAdmin('pragmatic', LedgerFixtures.Issuer, 'u1'), StaffErrorCode.UnknownAdmin)
        await Expect.StaffCode(h.Service.RemovePerson('pragmatic', 'nobody'), StaffErrorCode.UnknownPerson)
        await Expect.StaffCode(h.Service.AddCode('nope', { Code: 'X', MaxUses: null, ExpiresAt: null }), StaffErrorCode.UnknownCampaign)
        await h.Service.CreateCampaign('launch', 'Launch')
        await Expect.StaffCode(h.Service.CreateCampaign('launch', 'Again'), StaffErrorCode.CampaignTaken)
        await h.Service.AddCode('launch', { Code: 'X', MaxUses: null, ExpiresAt: null })
        await Expect.StaffCode(h.Service.AddCode('launch', { Code: 'X', MaxUses: null, ExpiresAt: null }), StaffErrorCode.CodeTaken)
        await h.Service.GrantPlan('acme', 'internal')
        assert.equal((await h.Service.Detail(acme.ClientId)).Tenants[0]?.Statements.length, 1)
    })

    it('lists people with their client, and tenant entitlements with their delivery', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.Seed()
        await h.Service.AddPerson('pragmatic', 'Ann', 'ann@pragmatic-tech.ai', 'owner')
        const people = await h.Service.People()
        assert.deepEqual(people.map(p => [p.Person.Name, p.ClientName]), [['Ann', 'Pragmatic']])
        await h.Service.RemovePerson('pragmatic', people[0]?.Person.PersonId ?? '')
        assert.deepEqual(await h.Service.People(), [])
        const entitlements = await h.Service.Entitlements()
        assert.deepEqual(entitlements.map(e => [e.Entitlement.TenantId, e.ClientName, e.Delivered]), [['pragmatic', 'Pragmatic', false]])
    })

    it('renaming nothing restates nothing: an unchanged plan queues no statement', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(CentralLoginSubject.Of(LedgerFixtures.Issuer, 'u9', 'x@y.z'), new RegisterClientRequest(ClientKind.Person, 'Kim'))
        await h.Service.RegisterTenant('kim', 'kim', 'Kim')
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'kim' }))
        const before = h.Notifier.Count
        await (await h.WithTeamPlan()).Service.Plans()
        assert.equal(h.Notifier.Count, before)
    })
})

describe('LedgerService: cap backfill (migration D5)', () =>
{
    it('gives a capless client a cap from its primary tenant\'s stated tenants limit, else a default, idempotently', async () =>
    {
        const h = await LedgerHarness.Create()
        // A migrated client: its primary tenant (id == client id) carries the old pooled plan's tenants limit.
        await h.Service.UpsertPlan({ PlanId: 'legacy', Name: 'Legacy', Description: '', Limits: EntitlementLimits.Of({ tenants: 4, hives: 2 }), PaddlePriceId: null, Offered: false })
        const legacy = await h.Service.CreateClient(ClientKind.Organisation, 'Legacy')
        await h.Service.RegisterTenant(legacy.ClientId, legacy.ClientId, 'Legacy')
        await h.Service.GrantPlan(legacy.ClientId, 'legacy')
        // A client with a tenant but no stated plan: it gets the default cap.
        const blank = await h.Service.CreateClient(ClientKind.Organisation, 'Blank')
        await h.Service.RegisterTenant(blank.ClientId, blank.ClientId, 'Blank')

        assert.equal(await h.Service.BackfillClientCaps(), 2)
        const legacyDetail = await h.Service.Detail(legacy.ClientId)
        assert.equal(legacyDetail.Cap?.Tenants, 4)
        assert.equal((await h.Service.Detail(blank.ClientId)).Cap?.Tenants, 1)
        // Idempotent: a second run sets no more caps.
        assert.equal(await h.Service.BackfillClientCaps(), 0)
    })
})

describe('LedgerService: pending customer admins (by email, bound at first verified sign-in)', () =>
{
    it('records an admin by email as pending; it names nobody in a statement until bound', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.Seed()
        await h.Service.AddPendingAdmin('pragmatic', LedgerFixtures.Issuer, 'Owner@Pragmatic-Tech.ai')
        const detail = await h.Service.Detail('pragmatic')
        assert.deepEqual(detail.PendingAdmins.map(p => [p.Issuer, p.Email]), [[LedgerFixtures.Issuer, 'owner@pragmatic-tech.ai']])
        assert.deepEqual(detail.Admins, [])
        assert.deepEqual(detail.ClientStatements, [])
        assert.deepEqual(detail.Tenants[0]?.Statements, [])
        await Expect.StaffCode(h.Service.AddPendingAdmin('pragmatic', LedgerFixtures.Issuer, 'owner@pragmatic-tech.ai'), StaffErrorCode.AdminPending)
        await Expect.StaffCode(h.Service.AddPendingAdmin('nobody', LedgerFixtures.Issuer, 'x@y.z'), StaffErrorCode.UnknownClient)
    })

    it('binds the pending admin when a subject with that email (any case) and issuer signs in; the statements follow', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.Seed()
        await h.Service.AddPendingAdmin('pragmatic', LedgerFixtures.Issuer, 'owner@pragmatic-tech.ai')
        assert.equal(await h.Service.BindPendingAdmin(CentralLoginSubject.Of('https://elsewhere.example/realms/x', 'u9', 'owner@pragmatic-tech.ai')), null)
        assert.equal(await h.Service.BindPendingAdmin(LedgerFixtures.Customer('u9', 'someone@pragmatic-tech.ai')), null)
        assert.equal(await h.Service.BindPendingAdmin(LedgerFixtures.Customer('u9', 'OWNER@pragmatic-tech.ai')), 'pragmatic')
        const detail = await h.Service.Detail('pragmatic')
        assert.deepEqual(detail.PendingAdmins, [])
        assert.deepEqual(detail.Admins.map(a => a.Subject.Subject), ['u9'])
        assert.equal(detail.ClientStatements.length, 1)
        assert.equal(detail.Tenants[0]?.Statements.length, 1)
        assert.equal(h.Notifier.Count, 1)
        assert.equal((await h.Service.ClientOf(LedgerFixtures.Customer('u9', 'owner@pragmatic-tech.ai')))?.ClientId, 'pragmatic')
        assert.equal(await h.Service.BindPendingAdmin(LedgerFixtures.Customer('u9', 'owner@pragmatic-tech.ai')), null)
    })

    it('a subject that already administers a client stays pending elsewhere; a pending admin can be removed', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.Seed()
        const acme = await h.Service.CreateClient(ClientKind.Organisation, 'Acme')
        await h.Service.AddPendingAdmin('pragmatic', LedgerFixtures.Issuer, 'ann@acme.com')
        await h.Service.AddAdmin(acme.ClientId, LedgerFixtures.Customer('u1', 'ann-old@acme.com'))
        assert.equal(await h.Service.BindPendingAdmin(LedgerFixtures.Customer('u1', 'ann@acme.com')), null)
        assert.equal((await h.Service.Detail('pragmatic')).PendingAdmins.length, 1)
        await h.Service.RemovePendingAdmin('pragmatic', LedgerFixtures.Issuer, 'ANN@acme.com')
        assert.deepEqual((await h.Service.Detail('pragmatic')).PendingAdmins, [])
        await Expect.StaffCode(h.Service.RemovePendingAdmin('pragmatic', LedgerFixtures.Issuer, 'ann@acme.com'), StaffErrorCode.UnknownPendingAdmin)
    })
    it('an email that already administers the client is refused as pending; adding the subject or signing in clears a pending entry', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.Seed()
        await h.Service.AddAdmin('pragmatic', LedgerFixtures.Customer('u1', 'ann@pragmatic-tech.ai'))
        await Expect.StaffCode(h.Service.AddPendingAdmin('pragmatic', LedgerFixtures.Issuer, 'ANN@pragmatic-tech.ai'), StaffErrorCode.AdminTaken)

        const acme = await h.Service.CreateClient(ClientKind.Organisation, 'Acme')
        await Expect.StaffCode(h.Service.AddPendingAdmin(acme.ClientId, LedgerFixtures.Issuer, 'ann@pragmatic-tech.ai'), StaffErrorCode.AdminTaken)

        await h.Service.AddPendingAdmin(acme.ClientId, LedgerFixtures.Issuer, 'bo@pragmatic-tech.ai')
        await h.Service.AddAdmin('pragmatic', LedgerFixtures.Customer('u2', 'Bo@pragmatic-tech.ai'))
        assert.deepEqual((await h.Service.Detail(acme.ClientId)).PendingAdmins, [], 'cleared at any client')

        await h.Service.AddPendingAdmin(acme.ClientId, LedgerFixtures.Issuer, 'cy@acme.com')
        await h.Service.AddAdmin(acme.ClientId, LedgerFixtures.Customer('u3', 'cy-old@acme.com'))
        assert.equal(await h.Service.BindPendingAdmin(LedgerFixtures.Customer('u3', 'cy@acme.com')), null)
        assert.deepEqual((await h.Service.Detail(acme.ClientId)).PendingAdmins, [], 'already its admin: the pending entry is cleared')
    })
})
