import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { AppHost, AppHostConfig, AuditTrail, InMemoryAuditRepository, InMemorySessionRepository, ProblemMapper, RouteTable, SessionClaims, SessionCookie, SessionGate, SessionPolicy, SessionStore } from '@pragmatic-tech-ai/pragmatic-app-host'
import { StaffApiPaths, StaffApiRoutes } from '../staff-api-routes.js'
import { LedgerFixtures, LedgerHarness } from '../../tests/support/ledger-harness.js'

class StaffFixture
{
    public readonly Sessions = new SessionStore(new InMemorySessionRepository(), new SessionPolicy(3_600_000))
    public readonly Cookie = new SessionCookie({ Name: 'ledger_session', Secure: false })
    public readonly AuditRepository = new InMemoryAuditRepository()
    public Host!: AppHost
    public Harness!: LedgerHarness

    public get Origin(): string
    {
        return 'http://127.0.0.1:' + this.Host.Address().port
    }

    public async Start(): Promise<this>
    {
        this.Harness = await (await LedgerHarness.Create()).WithTeamPlan()
        await this.Harness.Service.Seed()
        const routes = new StaffApiRoutes(this.Harness.Service, this.AuditRepository, 'staff', LedgerFixtures.Issuer).MountOn(new RouteTable())
        this.Host = new AppHost(new AppHostConfig(), { Routes: routes, Sessions: new SessionGate(this.Sessions, this.Cookie), Audit: new AuditTrail(this.AuditRepository, { Log: () => undefined }), Problems: new ProblemMapper(() => undefined) })
        await this.Host.Listen(0, '127.0.0.1')
        return this
    }

    public async SignIn(appRoles: readonly string[], email = 'ann@pragmatic-tech.ai'): Promise<string>
    {
        const issued = await this.Sessions.Issue('staff-1', SessionClaims.From({ email, roles: [], app_roles: appRoles }))
        return 'ledger_session=' + issued.Token
    }

    public async Call(path: string, cookie: string | null, body?: unknown): Promise<{ Status: number, Json: Record<string, unknown> }>
    {
        const headers: Record<string, string> = {}
        if (cookie !== null)
        {
            headers.cookie = cookie
        }
        if (body !== undefined)
        {
            headers['content-type'] = 'application/json'
            headers.origin = this.Origin
        }
        const response = await fetch(this.Origin + path, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) })
        const text = await response.text()
        return { Status: response.status, Json: text.length === 0 ? {} : JSON.parse(text) as Record<string, unknown> }
    }
}

describe('staff API', () =>
{
    let f: StaffFixture
    let staff: string

    beforeEach(async () =>
    {
        f = await new StaffFixture().Start()
        staff = await f.SignIn(['staff'])
    })

    afterEach(async () => await f.Host.Close())

    it('needs a session (401) holding the staff application role (403)', async () =>
    {
        assert.equal((await f.Call(StaffApiPaths.Clients, null)).Status, 401)
        const outsider = await f.SignIn(['finance'])
        assert.equal((await f.Call(StaffApiPaths.Clients, outsider)).Status, 403)
        assert.equal((await f.Call(StaffApiPaths.Clients, outsider, { Kind: 'person', Name: 'X' })).Status, 403)
        assert.equal((await f.Call(StaffApiPaths.Clients, staff)).Status, 200)
    })

    it('lists clients and shows a client in full', async () =>
    {
        const list = await f.Call(StaffApiPaths.Clients, staff)
        assert.deepEqual(list.Json.Clients, [{ ClientId: 'pragmatic', Kind: 'organisation', Name: 'Pragmatic', TenantCount: 1, Cap: 1000, EntitlementState: 'active', CreatedAt: '2026-11-20T10:00:00.000Z' }])
        const detail = await f.Call('/api/ledger/clients/pragmatic', staff)
        assert.equal(detail.Status, 200)
        const tenant = (detail.Json.Tenants as Record<string, unknown>[])[0] as Record<string, unknown>
        assert.equal(tenant.TenantId, 'pragmatic')
        const entitlement = tenant.Entitlement as Record<string, unknown>
        assert.equal(entitlement.Granted, true)
        assert.equal(entitlement.Hold, false)
        assert.deepEqual(tenant.Statements, [])
        assert.deepEqual(detail.Json.ClientStatements, [])
        assert.equal((await f.Call('/api/ledger/clients/nobody', staff)).Json.code, 'unknown-client')
    })

    it('creates a client, adds and removes its admin and people, grants, holds and releases', async () =>
    {
        const created = await f.Call(StaffApiPaths.Clients, staff, { Kind: 'person', Name: 'Kim Lee' })
        assert.equal(created.Json.ClientId, 'kim-lee')
        const withAdmin = await f.Call('/api/ledger/clients/kim-lee/admins', staff, { Issuer: LedgerFixtures.Issuer, Subject: 'u7', Email: 'kim@lee.dev' })
        assert.deepEqual(withAdmin.Json.Admins, [{ Issuer: LedgerFixtures.Issuer, Subject: 'u7', Email: 'kim@lee.dev' }])
        const withPerson = await f.Call('/api/ledger/clients/kim-lee/people', staff, { Name: 'Kim', Email: 'kim@lee.dev', Role: 'owner' })
        const personId = ((withPerson.Json.People as Record<string, string>[])[0] as Record<string, string>).PersonId
        await f.Call('/api/ledger/clients/kim-lee/people/' + personId + '/remove', staff, {})
        await f.Harness.Service.RegisterTenant('kim-lee', 'kim-shop', 'Kim Shop')
        const granted = await f.Call('/api/ledger/clients/kim-lee/grant', staff, { TenantId: 'kim-shop', PlanId: 'internal' })
        const grantedTenant = (granted.Json.Tenants as Record<string, unknown>[]).find(t => t.TenantId === 'kim-shop') as Record<string, unknown>
        assert.equal((grantedTenant.Statements as unknown[]).length, 1)
        const held = await f.Call('/api/ledger/clients/kim-lee/hold', staff, { Reason: 'review' })
        assert.equal(held.Json.Hold, true)
        assert.equal(held.Json.HoldReason, 'review')
        assert.equal((held.Json.ClientEntitlement as Record<string, unknown>).State, 'suspended')
        const released = await f.Call('/api/ledger/clients/kim-lee/release', staff, {})
        assert.equal((released.Json.ClientEntitlement as Record<string, unknown>).State, 'active')
        const removed = await f.Call('/api/ledger/clients/kim-lee/admins/remove', staff, { Issuer: LedgerFixtures.Issuer, Subject: 'u7' })
        assert.deepEqual(removed.Json.Admins, [])
        assert.deepEqual(removed.Json.People, [])
        assert.equal((await f.Call('/api/ledger/clients/kim-lee/grant', staff, { TenantId: 'kim-shop', PlanId: 'team' })).Json.code, 'plan-purchasable')
    })

    it('holds and releases one tenant alone, leaving the account unheld', async () =>
    {
        await f.Call(StaffApiPaths.Clients, staff, { Kind: 'person', Name: 'Kim Lee' })
        await f.Harness.Service.RegisterTenant('kim-lee', 'kim-shop', 'Kim Shop')
        await f.Call('/api/ledger/clients/kim-lee/grant', staff, { TenantId: 'kim-shop', PlanId: 'internal' })
        const held = await f.Call('/api/ledger/clients/kim-lee/tenants/kim-shop/hold', staff, { Reason: 'abuse' })
        assert.equal(held.Status, 200)
        const heldTenant = (held.Json.Tenants as Record<string, unknown>[]).find(t => t.TenantId === 'kim-shop') as Record<string, unknown>
        const heldEntitlement = heldTenant.Entitlement as Record<string, unknown>
        assert.equal(heldEntitlement.Hold, true)
        assert.equal(heldEntitlement.HoldReason, 'abuse')
        assert.equal(heldEntitlement.State, 'suspended')
        assert.equal(held.Json.Hold, false, 'the client account itself is not held')
        const released = await f.Call('/api/ledger/clients/kim-lee/tenants/kim-shop/release', staff, {})
        const releasedTenant = (released.Json.Tenants as Record<string, unknown>[]).find(t => t.TenantId === 'kim-shop') as Record<string, unknown>
        const releasedEntitlement = releasedTenant.Entitlement as Record<string, unknown>
        assert.equal(releasedEntitlement.Hold, false)
        assert.equal(releasedEntitlement.State, 'active')
    })

    it('reads strictly: unknown members and bad values are 400 invalid-request naming the member', async () =>
    {
        const unknown = await f.Call(StaffApiPaths.Clients, staff, { Kind: 'person', Name: 'X', Admin: 'me' })
        assert.equal(unknown.Status, 400)
        assert.equal(unknown.Json.code, 'invalid-request')
        const bad = await f.Call(StaffApiPaths.Plans, staff, { PlanId: 'Bad Id', Name: 'x', Description: '', Limits: {}, PaddlePriceId: null, Offered: true })
        assert.equal(bad.Status, 400)
        assert.ok(String(bad.Json.error).includes('PlanId'))
    })

    it('keeps the plans catalogue (zero-price plans have no price id)', async () =>
    {
        const saved = await f.Call(StaffApiPaths.Plans, staff, { PlanId: 'free', Name: 'Free', Description: 'Later', Limits: { tenants: 1, hives: 1 }, PaddlePriceId: null, Offered: false })
        assert.deepEqual(saved.Json, { PlanId: 'free', Name: 'Free', Description: 'Later', Limits: { hives: 1, tenants: 1 }, PaddlePriceId: null, Offered: false })
        const plans = (await f.Call(StaffApiPaths.Plans, staff)).Json.Plans as Record<string, unknown>[]
        assert.deepEqual(plans.map(p => p.PlanId), ['free', 'internal', 'team'])
    })

    it('keeps campaigns and their codes', async () =>
    {
        const campaign = await f.Call(StaffApiPaths.Campaigns, staff, { CampaignId: 'launch', Name: 'Launch' })
        assert.deepEqual(campaign.Json.Codes, [])
        const withCode = await f.Call('/api/ledger/campaigns/launch/codes', staff, { Code: 'LAUNCH-2026', MaxUses: 100, ExpiresAt: '2027-01-01T00:00:00.000Z' })
        assert.deepEqual(withCode.Json.Codes, [{ Code: 'LAUNCH-2026', MaxUses: 100, Uses: 0, ExpiresAt: '2027-01-01T00:00:00.000Z' }])
        assert.equal((await f.Call('/api/ledger/campaigns/launch/codes', staff, { Code: 'OPEN', MaxUses: null, ExpiresAt: null })).Status, 200)
        assert.equal((await f.Call('/api/ledger/campaigns/launch/codes', staff, { Code: 'ZERO', MaxUses: 0, ExpiresAt: null })).Status, 400)
        assert.equal(((await f.Call(StaffApiPaths.Campaigns, staff)).Json.Campaigns as unknown[]).length, 1)
    })

    it('lists people and entitlements, and audits every change by the staff email', async () =>
    {
        await f.Call('/api/ledger/clients/pragmatic/people', staff, { Name: 'Ann', Email: 'ann@pragmatic-tech.ai', Role: '' })
        assert.equal(((await f.Call(StaffApiPaths.People, staff)).Json.People as Record<string, string>[])[0]?.ClientName, 'Pragmatic')
        assert.deepEqual((await f.Call(StaffApiPaths.Entitlements, staff)).Json.Entitlements, [{ TenantId: 'pragmatic', ClientId: 'pragmatic', ClientName: 'Pragmatic', PlanId: 'internal', State: 'active', Version: 1, Delivered: false }])
        const entries = (await f.Call(StaffApiPaths.Audit, staff)).Json.Entries as Record<string, unknown>[]
        assert.equal(entries[0]?.Actor, 'ann@pragmatic-tech.ai')
        assert.equal(entries[0]?.Target, '/api/ledger/clients/pragmatic/people')
        assert.equal(entries[0]?.Status, 200)
    })
    it('explains the id rules: a bad campaign id, plan id or invitation code names the member and the rule', async () =>
    {
        const campaign = await f.Call(StaffApiPaths.Campaigns, staff, { CampaignId: 'Launch Test', Name: 'Launch' })
        assert.equal(campaign.Status, 400)
        assert.equal(campaign.Json.code, 'invalid-request')
        assert.equal(campaign.Json.error, 'body.CampaignId: use lowercase letters, digits and hyphens, starting and ending with a letter or digit (at most 63 characters), e.g. spring-2027')
        const plan = await f.Call(StaffApiPaths.Plans, staff, { PlanId: 'Gold_Plan', Name: 'Gold', Description: '', Limits: {}, PaddlePriceId: null, Offered: false })
        assert.match(String(plan.Json.error), /^body\.PlanId: use lowercase letters, digits and hyphens/)
        const grant = await f.Call('/api/ledger/clients/pragmatic/grant', staff, { TenantId: 'pragmatic', PlanId: 'Internal' })
        assert.match(String(grant.Json.error), /^body\.PlanId: use lowercase letters/)
        await f.Call(StaffApiPaths.Campaigns, staff, { CampaignId: 'launch', Name: 'Launch' })
        const code = await f.Call('/api/ledger/campaigns/launch/codes', staff, { Code: 'NOT OK', MaxUses: null, ExpiresAt: null })
        assert.equal(code.Json.error, 'body.Code: use letters, digits and hyphens (at most 64 characters), e.g. LAUNCH-2027')
        assert.equal((await f.Call(StaffApiPaths.Campaigns, staff, { Name: 'Launch' })).Json.error, 'body.CampaignId: is required')
    })

    it('adds a customer admin by email alone as pending, shows it, and removes it; the central issuer is published', async () =>
    {
        const settings = await f.Call(StaffApiPaths.Settings, staff)
        assert.deepEqual(settings.Json, { CentralIssuer: LedgerFixtures.Issuer })
        const pending = await f.Call('/api/ledger/clients/pragmatic/admins', staff, { Issuer: LedgerFixtures.Issuer, Email: 'Owner@Pragmatic-Tech.ai' })
        assert.equal(pending.Status, 200)
        assert.deepEqual(pending.Json.Admins, [])
        const rows = pending.Json.PendingAdmins as Record<string, unknown>[]
        assert.deepEqual(rows.map(r => [r.Issuer, r.Email]), [[LedgerFixtures.Issuer, 'owner@pragmatic-tech.ai']])
        assert.equal(typeof rows[0]?.AddedAt, 'string')
        const blankSubject = await f.Call('/api/ledger/clients/pragmatic/admins', staff, { Issuer: LedgerFixtures.Issuer, Subject: '', Email: 'two@pragmatic-tech.ai' })
        assert.equal((blankSubject.Json.PendingAdmins as unknown[]).length, 2)
        assert.equal((await f.Call('/api/ledger/clients/pragmatic/admins', staff, { Issuer: LedgerFixtures.Issuer, Email: 'owner@pragmatic-tech.ai' })).Json.code, 'admin-pending')
        assert.equal((await f.Call('/api/ledger/clients/pragmatic/admins', staff, { Issuer: 'not-a-url', Email: 'x@y.z' })).Status, 400)
        const foreign = await f.Call('/api/ledger/clients/pragmatic/admins', staff, { Issuer: 'https://other.example/realms/x', Email: 'x@y.z' })
        assert.equal(foreign.Status, 400)
        assert.equal(foreign.Json.error, 'body.Issuer: an administrator added by email alone is bound at the central login, so the issuer must be ' + LedgerFixtures.Issuer)
        assert.equal((await f.Call('/api/ledger/clients/pragmatic/admins', staff, { Issuer: LedgerFixtures.Issuer, Email: 'nope' })).Status, 400)
        const removed = await f.Call('/api/ledger/clients/pragmatic/admins/pending/remove', staff, { Issuer: LedgerFixtures.Issuer, Email: 'owner@pragmatic-tech.ai' })
        assert.deepEqual((removed.Json.PendingAdmins as Record<string, unknown>[]).map(r => r.Email), ['two@pragmatic-tech.ai'])
        const bound = await f.Call('/api/ledger/clients/pragmatic/admins', staff, { Issuer: LedgerFixtures.Issuer, Subject: 'u5', Email: 'five@pragmatic-tech.ai' })
        assert.deepEqual(bound.Json.Admins, [{ Issuer: LedgerFixtures.Issuer, Subject: 'u5', Email: 'five@pragmatic-tech.ai' }])
    })
})
