import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { FakeLedgerServer, Samples, TestPageHost } from '../../tests/ledger-test-fixtures.js'
import { ClientKind, EntitlementState, LedgerWireError, PaymentReferenceKind, SubscriptionState } from '../ledger-wire.js'

class ApiFixture
{
    public readonly Server = new FakeLedgerServer()
    public readonly Host = new TestPageHost(this.Server)

    public get Client(): TestPageHost['Client']
    {
        return this.Host.Client
    }
}

describe('LedgerApiClient', () =>
{
    it('lists clients, reading nullable members as null', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.Ok('GET', '/api/ledger/clients', {
            Clients: [
                { ClientId: 'acme', Kind: 'organisation', Name: 'Acme', TenantCount: 2, Cap: 5, EntitlementState: 'active', CreatedAt: '2026-11-01T00:00:00Z' },
                { ClientId: 'jo', Kind: 'person', Name: 'Jo', TenantCount: 0, CreatedAt: '2026-11-02T00:00:00Z' },
            ],
        })
        const rows = await fx.Client.ListClients()
        assert.equal(rows.length, 2)
        assert.equal(rows[0].Kind, ClientKind.Organisation)
        assert.equal(rows[0].TenantCount, 2)
        assert.equal(rows[0].Cap, 5)
        assert.equal(rows[0].EntitlementState, EntitlementState.Active)
        assert.equal(rows[1].Kind, ClientKind.Person)
        assert.equal(rows[1].TenantCount, 0)
        assert.equal(rows[1].Cap, null)
        assert.equal(rows[1].EntitlementState, null)
        assert.equal(fx.Server.Requests[0].Method, 'GET')
    })

    it('reads a full client detail', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.Ok('GET', '/api/ledger/clients/acme', Samples.FullDetail())
        const detail = await fx.Client.GetClient('acme')
        assert.equal(detail.Admins[0].Email, 'ann@acme.test')
        assert.equal(detail.People[0].PersonId, 'p1')
        assert.equal(detail.Cap, 5)
        assert.equal(detail.ClientEntitlement?.State, EntitlementState.Active)
        assert.deepEqual(detail.ClientEntitlement?.Limits, { tenants: 5 })
        assert.equal(detail.ClientStatements[0].Attempts, 1)
        const tenant = detail.Tenants[0]
        assert.equal(tenant.TenantId, 'acme-main')
        assert.equal(tenant.Subscription?.State, SubscriptionState.PastDue)
        assert.equal(tenant.Subscription?.PaddleTransactionId, null)
        assert.equal(tenant.Entitlement?.State, EntitlementState.Active)
        assert.deepEqual(tenant.Entitlement?.Limits, { hives: 5, 'verified-domains': 10 })
        assert.equal(tenant.Statements[0].Attempts, 1)
        assert.equal(detail.PaymentReferences[0].Kind, PaymentReferenceKind.Customer)
    })

    it('encodes path segments', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.Ok('POST', '/api/ledger/clients/a%2Fb/people/p%201/remove', Samples.Detail({ ClientId: 'a/b' }))
        const detail = await fx.Client.RemovePerson('a/b', 'p 1')
        assert.equal(detail.ClientId, 'a/b')
        assert.deepEqual(fx.Server.LastPost?.Body, {})
    })

    it('posts every client mutation to its route with a JSON object body', async () =>
    {
        const fx = new ApiFixture()
        const detail = Samples.Detail()
        for (const route of ['', '/admins', '/admins/remove', '/people', '/grant', '/hold', '/release', '/tenants/t1/hold', '/tenants/t1/release'])
        {
            fx.Server.Ok('POST', '/api/ledger/clients' + (route === '' ? '' : '/acme' + route), detail)
        }
        await fx.Client.CreateClient({ Kind: ClientKind.Person, Name: 'Jo' })
        await fx.Client.AddAdmin('acme', { Issuer: 'i', Subject: 's', Email: 'e@x' })
        await fx.Client.RemoveAdmin('acme', 'i', 's')
        await fx.Client.AddPerson('acme', { Name: 'n', Email: 'e@x', Role: 'r' })
        await fx.Client.GrantPlan('acme', 't1', 'partner')
        await fx.Client.Hold('acme', 'unpaid')
        await fx.Client.Release('acme')
        await fx.Client.HoldTenant('acme', 't1', 'abuse')
        await fx.Client.ReleaseTenant('acme', 't1')
        assert.deepEqual(fx.Server.Posts.map(p => [p.Path, p.Body]), [
            ['/api/ledger/clients', { Kind: 'person', Name: 'Jo' }],
            ['/api/ledger/clients/acme/admins', { Issuer: 'i', Subject: 's', Email: 'e@x' }],
            ['/api/ledger/clients/acme/admins/remove', { Issuer: 'i', Subject: 's' }],
            ['/api/ledger/clients/acme/people', { Name: 'n', Email: 'e@x', Role: 'r' }],
            ['/api/ledger/clients/acme/grant', { TenantId: 't1', PlanId: 'partner' }],
            ['/api/ledger/clients/acme/hold', { Reason: 'unpaid' }],
            ['/api/ledger/clients/acme/release', {}],
            ['/api/ledger/clients/acme/tenants/t1/hold', { Reason: 'abuse' }],
            ['/api/ledger/clients/acme/tenants/t1/release', {}],
        ])
    })

    it('lists people, plans, entitlements, campaigns and audit entries', async () =>
    {
        const fx = new ApiFixture()
        fx.Server
            .Ok('GET', '/api/ledger/people', { People: [{ PersonId: 'p1', ClientId: 'acme', ClientName: 'Acme', Name: 'Bob', Email: 'b@x', Role: 'billing' }] })
            .Ok('GET', '/api/ledger/plans', Samples.Plans())
            .Ok('GET', '/api/ledger/entitlements', { Entitlements: [{ TenantId: 'acme-main', ClientId: 'acme', ClientName: 'Acme', PlanId: 'team', State: 'suspended', Version: 4, Delivered: false }] })
            .Ok('GET', '/api/ledger/campaigns', { Campaigns: [{ CampaignId: 'launch', Name: 'Launch', CreatedAt: '2026-11-01T00:00:00Z', Codes: [{ Code: 'EARLY', MaxUses: null, Uses: 2, ExpiresAt: null }] }] })
            .Ok('GET', '/api/ledger/audit', { Entries: [{ At: '2026-11-01T00:00:00Z', Actor: 'ann', Action: 'hold', Target: 'acme', Status: 'ok', Note: null }] })
        assert.equal((await fx.Client.ListPeople())[0].ClientName, 'Acme')
        const plans = await fx.Client.ListPlans()
        assert.equal(plans[1].PaddlePriceId, null)
        assert.equal(plans[1].Offered, false)
        assert.equal((await fx.Client.ListEntitlements())[0].State, EntitlementState.Suspended)
        assert.equal((await fx.Client.ListCampaigns())[0].Codes[0].MaxUses, null)
        assert.equal((await fx.Client.ListAudit())[0].Note, null)
    })

    it('saves a plan and creates campaigns and codes', async () =>
    {
        const fx = new ApiFixture()
        const plan = { PlanId: 'team', Name: 'Team', Description: '', Limits: { seats: 5 }, PaddlePriceId: null, Offered: true }
        const campaign = { CampaignId: 'launch', Name: 'Launch', CreatedAt: '2026-11-01T00:00:00Z', Codes: [] }
        fx.Server
            .Ok('POST', '/api/ledger/plans', plan)
            .Ok('POST', '/api/ledger/campaigns', campaign)
            .Ok('POST', '/api/ledger/campaigns/launch/codes', { ...campaign, Codes: [{ Code: 'X', MaxUses: 3, Uses: 0, ExpiresAt: null }] })
        assert.deepEqual(await fx.Client.SavePlan(plan), plan)
        await fx.Client.CreateCampaign({ CampaignId: 'launch', Name: 'Launch' })
        const updated = await fx.Client.AddInvitationCode('launch', { Code: 'X', MaxUses: 3, ExpiresAt: null })
        assert.equal(updated.Codes[0].MaxUses, 3)
        assert.deepEqual(fx.Server.Posts.map(p => p.Body), [plan, { CampaignId: 'launch', Name: 'Launch' }, { Code: 'X', MaxUses: 3, ExpiresAt: null }])
    })

    it('throws ApiError with the server error text on a non-2xx answer', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.On('POST', '/api/ledger/clients/acme/hold', () => ({ Status: 409, Body: { error: 'Already on hold', code: 'held' } }))
        await assert.rejects(fx.Client.Hold('acme', 'x'), (e: unknown) =>
            e instanceof ApiError && e.Status === 409 && e.message === 'Already on hold' && e.Code === 'held')
    })

    it('raises Unauthorized on a 401 so the session can expire', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.Fail('GET', '/api/ledger/clients', 401, 'No session')
        let raised = 0
        fx.Client.Unauthorized.subscribe(() => { raised++ })
        await assert.rejects(fx.Client.ListClients(), ApiError)
        assert.equal(raised, 1)
    })

    it('rejects a reply it cannot read, naming the member', async () =>
    {
        const fx = new ApiFixture()
        fx.Server
            .Ok('GET', '/api/ledger/clients', { Clients: [{ ClientId: 'acme', Kind: 'company', Name: 'Acme', CreatedAt: 'x' }] })
            .Ok('GET', '/api/ledger/plans', { Plans: [{ PlanId: 'team', Name: 'Team', Limits: { seats: 'five' }, Offered: true }] })
            .Ok('GET', '/api/ledger/audit', [])
        await assert.rejects(fx.Client.ListClients(), (e: unknown) => e instanceof LedgerWireError && e.message.includes('reply.Clients[0].Kind'))
        await assert.rejects(fx.Client.ListPlans(), (e: unknown) => e instanceof LedgerWireError && e.message.includes('reply.Plans[0].Limits.seats'))
        await assert.rejects(fx.Client.ListAudit(), (e: unknown) => e instanceof LedgerWireError && e.message.includes('reply is not an object'))
    })

    it('reads an absent nested list (the people of a detail) as empty', async () =>
    {
        const fx = new ApiFixture()
        const detail: Record<string, unknown> = { ...Samples.Detail() }
        delete detail.People
        fx.Server.Ok('GET', '/api/ledger/clients/acme', detail)
        assert.deepEqual((await fx.Client.GetClient('acme')).People, [])
    })

    it('a list reply without its list member is an unexpected reply, never an empty list', async () =>
    {
        const fx = new ApiFixture()
        const lists: [string, () => Promise<unknown[]>][] = [
            ['/api/ledger/clients', () => fx.Client.ListClients()],
            ['/api/ledger/people', () => fx.Client.ListPeople()],
            ['/api/ledger/plans', () => fx.Client.ListPlans()],
            ['/api/ledger/entitlements', () => fx.Client.ListEntitlements()],
            ['/api/ledger/campaigns', () => fx.Client.ListCampaigns()],
            ['/api/ledger/audit', () => fx.Client.ListAudit()],
        ]
        for (const [route, list] of lists)
        {
            fx.Server.Ok('GET', route, { Items: [] })
            await assert.rejects(list(), (err: unknown) => err instanceof LedgerWireError && /is not a list/.test(err.message), route)
        }
    })

    it('reads the pending admins of a detail and the staff settings', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.Ok('GET', '/api/ledger/clients/acme', Samples.Detail({ PendingAdmins: [{ Issuer: 'https://idp', Email: 'cy@acme.test', AddedAt: '2026-11-20T10:00:00.000Z' }] }))
        assert.equal((await fx.Client.GetClient('acme')).PendingAdmins[0]?.Email, 'cy@acme.test')
        fx.Server.Ok('GET', '/api/ledger/settings', { CentralIssuer: 'https://login.example/realms/central' })
        assert.equal((await fx.Client.GetSettings()).CentralIssuer, 'https://login.example/realms/central')
        fx.Server.Ok('POST', '/api/ledger/clients/acme/admins/pending/remove', Samples.Detail())
        await fx.Client.RemovePendingAdmin('acme', 'https://idp', 'cy@acme.test')
        assert.deepEqual(fx.Server.LastPost?.Body, { Issuer: 'https://idp', Email: 'cy@acme.test' })
    })
})
