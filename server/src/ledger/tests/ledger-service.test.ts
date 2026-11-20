import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CentralLoginSubject, ClientKind, EntitlementLimits, EntitlementState, EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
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
    it('creates the pragmatic client with the internal plan granted, once; its statement waits for an admin', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.Seed()
        await h.Service.Seed()
        const detail = await h.Service.Detail(LedgerService.PragmaticClientId)
        assert.equal(detail.Client.Kind, ClientKind.Organisation)
        assert.equal(detail.Grant?.PlanId, LedgerService.InternalPlanId)
        assert.equal(detail.Subscription, null)
        assert.equal(detail.Entitlement?.State, EntitlementState.Active)
        assert.equal(detail.Entitlement?.Version, 1)
        assert.deepEqual(detail.Statements, [])
        const internal = await h.Service.Plan(LedgerService.InternalPlanId)
        assert.equal(internal?.Purchasable, false)
        assert.equal(internal?.Offered, false)
        assert.equal(h.Notifier.Count, 0)

        await h.Service.AddAdmin(LedgerService.PragmaticClientId, LedgerFixtures.Customer('owner', 'owner@pragmatic-tech.ai'))
        const after = await h.Service.Detail(LedgerService.PragmaticClientId)
        assert.equal(after.Statements.length, 1)
        const statement = EntitlementStatement.Parse(JSON.parse(after.Statements[0]?.StatementJson ?? '{}'))
        assert.equal(statement.ClientId, 'pragmatic')
        assert.equal(statement.Version, 2)
        assert.equal(statement.PlanId, 'internal')
        assert.equal(statement.Limits.Get('tenants'), 1000)
        assert.equal(h.Notifier.Count, 1)
    })
})

describe('LedgerService: subscriptions from Paddle', () =>
{
    it('a pending checkout entitles to nothing; the subscription event entitles and queues a statement', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        const client = await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.RecordCheckout(client.ClientId, 'team', { TransactionId: LedgerFixtures.TransactionId, CheckoutUrl: null, PaddleCustomerId: null })
        let detail = await h.Service.Detail('acme')
        assert.equal(detail.Subscription?.State, SubscriptionState.Pending)
        assert.equal(detail.Entitlement, null)

        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ TransactionId: LedgerFixtures.TransactionId })), 'acme')
        detail = await h.Service.Detail('acme')
        assert.equal(detail.Subscription?.State, SubscriptionState.Active)
        assert.equal(detail.Subscription?.PaddleSubscriptionId, LedgerFixtures.SubscriptionId)
        assert.equal(detail.Entitlement?.State, EntitlementState.Active)
        assert.deepEqual(detail.Entitlement?.Limits.ToJson(), { hives: 3, tenants: 1, 'verified-domains': 5 })
        assert.equal(detail.Statements[0]?.State, OutboxState.Pending)
        assert.deepEqual(detail.References.map(r => r.Kind).sort(), ['customer', 'price', 'subscription', 'transaction'])
        assert.equal(h.Notifier.Count, 1)
    })

    it('finds the client by the checkout custom data when no checkout is on record', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme', PlanIdHint: 'team' })), 'acme')
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr9', ClientIdHint: 'nobody' })), 'acme')
    })

    it('ignores a redelivered event, an older event and a subscription of nobody', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme', State: SubscriptionState.Cancelled })), null)
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr2', OccurredAt: new Date('2026-11-20T10:00:00.000Z'), State: SubscriptionState.Cancelled })), null)
        assert.equal((await h.Service.Detail('acme')).Subscription?.State, SubscriptionState.Active)
        assert.equal(await h.Service.ApplySubscription(LedgerFixtures.Update({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr3', PaddleSubscriptionId: 'sub_01hv8y5ehszzq0yv20ttx3199z' })), null)
    })

    it('cancelling suspends with the next version; only the newest statement stays pending', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        await h.Service.ApplySubscription(LedgerFixtures.Update({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr4', EventType: 'subscription.canceled', OccurredAt: new Date('2026-11-21T10:00:00.000Z'), State: SubscriptionState.Cancelled }))
        const detail = await h.Service.Detail('acme')
        assert.equal(detail.Entitlement?.State, EntitlementState.Suspended)
        assert.equal(detail.Entitlement?.Version, 2)
        assert.deepEqual(detail.Statements.map(s => [s.Version, s.State]), [[2, OutboxState.Pending], [1, OutboxState.Superseded]])
    })

    it('keeps a transaction reference found through the subscription', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        const clientId = await h.Service.ApplyTransaction({ EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr5', EventType: 'transaction.completed', OccurredAt: new Date(), TransactionId: 'txn_01hv8wptq8987qeep44cyrew99', PaddleCustomerId: null, PaddleSubscriptionId: LedgerFixtures.SubscriptionId, ClientIdHint: null })
        assert.equal(clientId, 'acme')
        assert.ok((await h.Service.Detail('acme')).References.some(r => r.PaddleId === 'txn_01hv8wptq8987qeep44cyrew99'))
    })
})

describe('LedgerService: staff', () =>
{
    it('a hold suspends and a release restores, each a new version', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        await h.Service.Hold('acme', 'chargeback')
        assert.equal((await h.Service.Detail('acme')).Entitlement?.State, EntitlementState.Suspended)
        await h.Service.Release('acme')
        const detail = await h.Service.Detail('acme')
        assert.equal(detail.Entitlement?.State, EntitlementState.Active)
        assert.equal(detail.Entitlement?.Version, 3)
        assert.equal(detail.Hold, null)
    })

    it('changing a plan restates the clients on it', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
        await h.Service.UpsertPlan({ PlanId: 'team', Name: 'Team', Description: 'For teams', Limits: EntitlementLimits.Of({ tenants: 2, hives: 6 }), PaddlePriceId: LedgerFixtures.PriceId, Offered: true })
        const detail = await h.Service.Detail('acme')
        assert.deepEqual(detail.Entitlement?.Limits.ToJson(), { hives: 6, tenants: 2 })
        assert.equal(detail.Entitlement?.Version, 2)
    })

    it('grants only plans without a price; an admin of another client is refused; unknown ids are 404s', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.Seed()
        const acme = await h.Service.CreateClient(ClientKind.Organisation, 'Acme')
        await Expect.StaffCode(h.Service.GrantPlan(acme.ClientId, 'team'), StaffErrorCode.PlanPurchasable)
        await Expect.StaffCode(h.Service.GrantPlan(acme.ClientId, 'gold'), StaffErrorCode.UnknownPlan)
        await Expect.StaffCode(h.Service.GrantPlan('nobody', 'internal'), StaffErrorCode.UnknownClient)
        await h.Service.AddAdmin(acme.ClientId, LedgerFixtures.Customer())
        await Expect.StaffCode(h.Service.AddAdmin('pragmatic', LedgerFixtures.Customer()), StaffErrorCode.AdminTaken)
        await Expect.StaffCode(h.Service.RemoveAdmin('pragmatic', LedgerFixtures.Issuer, 'u1'), StaffErrorCode.UnknownAdmin)
        await Expect.StaffCode(h.Service.RemovePerson('pragmatic', 'nobody'), StaffErrorCode.UnknownPerson)
        await Expect.StaffCode(h.Service.AddCode('nope', { Code: 'X', MaxUses: null, ExpiresAt: null }), StaffErrorCode.UnknownCampaign)
        await h.Service.CreateCampaign('launch', 'Launch')
        await Expect.StaffCode(h.Service.CreateCampaign('launch', 'Again'), StaffErrorCode.CampaignTaken)
        await h.Service.AddCode('launch', { Code: 'X', MaxUses: null, ExpiresAt: null })
        await Expect.StaffCode(h.Service.AddCode('launch', { Code: 'X', MaxUses: null, ExpiresAt: null }), StaffErrorCode.CodeTaken)
        await h.Service.GrantPlan(acme.ClientId, 'internal')
        assert.equal((await h.Service.Detail(acme.ClientId)).Statements.length, 1)
    })

    it('lists people with their client, and entitlements with their delivery', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.Seed()
        await h.Service.AddPerson('pragmatic', 'Ann', 'ann@pragmatic-tech.ai', 'owner')
        const people = await h.Service.People()
        assert.deepEqual(people.map(p => [p.Person.Name, p.ClientName]), [['Ann', 'Pragmatic']])
        await h.Service.RemovePerson('pragmatic', people[0]?.Person.PersonId ?? '')
        assert.deepEqual(await h.Service.People(), [])
        const entitlements = await h.Service.Entitlements()
        assert.deepEqual(entitlements.map(e => [e.ClientName, e.Delivered]), [['Pragmatic', false]])
    })

    it('renaming nothing restates nothing: an unchanged plan queues no statement', async () =>
    {
        const h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(CentralLoginSubject.Of(LedgerFixtures.Issuer, 'u9', 'x@y.z'), new RegisterClientRequest(ClientKind.Person, 'Kim'))
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'kim' }))
        const before = h.Notifier.Count
        await (await h.WithTeamPlan()).Service.Plans()
        assert.equal(h.Notifier.Count, before)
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
        assert.deepEqual(detail.Statements, [])
        await Expect.StaffCode(h.Service.AddPendingAdmin('pragmatic', LedgerFixtures.Issuer, 'owner@pragmatic-tech.ai'), StaffErrorCode.AdminPending)
        await Expect.StaffCode(h.Service.AddPendingAdmin('nobody', LedgerFixtures.Issuer, 'x@y.z'), StaffErrorCode.UnknownClient)
    })

    it('binds the pending admin when a subject with that email (any case) and issuer signs in; the statement follows', async () =>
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
        assert.equal(detail.Statements.length, 1)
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
