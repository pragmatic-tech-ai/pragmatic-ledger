import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SqlTestSessions } from '@pragmatic-tech-ai/pragmatic-realm-adapters/testing'
import { SqlMigrationRunner } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { CentralLoginSubject, ClientKind, EntitlementLimits, EntitlementScope, EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { LedgerMigrations } from '../ledger-migrations.js'
import { SqlLedgerStore } from '../sql-ledger-store.js'
import { ClientRecord, CustomerAdminRecord, PersonRecord } from '../../domain/client-records.js'
import { PlanRecord } from '../../domain/plan-record.js'
import { SubscriptionRecord } from '../../domain/subscription-record.js'
import { EntitlementRecord, GrantRecord, HoldRecord } from '../../domain/entitlement-record.js'
import { TenantRecord } from '../../domain/tenant-records.js'
import { ClientCapRecord, ClientEntitlementRecord, ClientHoldRecord } from '../../domain/client-scope-records.js'
import { CampaignRecord, InvitationCodeRecord } from '../../domain/campaign-records.js'
import { PaymentReferenceKind, PaymentReferenceRecord } from '../../domain/payment-reference.js'
import { OutboxState, StatementOutboxEntry } from '../../domain/statement-outbox-entry.js'

const At = new Date('2026-11-20T10:00:00.000Z')
const Later = new Date('2026-11-20T11:00:00.000Z')
const Issuer = 'https://login.pragmatic-tech.ai/realms/central'

SqlTestSessions.Describe('SqlLedgerStore', (makeSession, label) =>
{
    describe(label, () =>
    {
        const Open = async (): Promise<SqlLedgerStore> => await SqlLedgerStore.Open(await makeSession())

        it('migrates once; a second open applies nothing', async () =>
        {
            const session = await makeSession()
            await SqlLedgerStore.Open(session)
            assert.deepEqual(await SqlMigrationRunner.Run(session, new LedgerMigrations()), [])
        })

        it('keeps clients, their admins (one client per admin) and people', async () =>
        {
            const store = await Open()
            await store.InsertClient(new ClientRecord('acme', ClientKind.Organisation, 'Acme Ltd', 'launch', 'LAUNCH', At))
            await store.InsertClient(new ClientRecord('zoe', ClientKind.Person, 'Zoë', null, null, Later))
            const admin = CentralLoginSubject.Of(Issuer, 'u1', 'a@acme.com')
            await store.InsertAdmin(new CustomerAdminRecord('acme', admin, At))
            await assert.rejects(store.InsertAdmin(new CustomerAdminRecord('zoe', admin, At)))
            assert.equal(await store.ClientOfAdmin(admin), 'acme')
            assert.deepEqual((await store.AdminsOf('acme')).map(a => a.Subject.Email), ['a@acme.com'])
            await store.InsertPerson(new PersonRecord('p1', 'acme', 'Ann', 'ann@acme.com', 'billing', At))
            assert.deepEqual((await store.PeopleOf('acme')).map(p => p.Name), ['Ann'])
            assert.equal((await store.People()).length, 1)
            assert.equal(await store.DeletePerson('zoe', 'p1'), false)
            assert.equal(await store.DeletePerson('acme', 'p1'), true)
            const client = await store.Client('acme')
            assert.equal(client?.Kind, ClientKind.Organisation)
            assert.equal(client?.InvitationCode, 'LAUNCH')
            assert.equal(client?.CreatedAt.toISOString(), At.toISOString())
            assert.deepEqual((await store.Clients()).map(c => c.ClientId), ['acme', 'zoe'])
            assert.equal(await store.DeleteAdmin('acme', Issuer, 'u1'), true)
            assert.equal(await store.ClientOfAdmin(admin), null)
            assert.equal(await store.Client('nobody'), null)
        })

        it('keeps plans and finds one by its Paddle price', async () =>
        {
            const store = await Open()
            await store.UpsertPlan(new PlanRecord('team', 'Team', 'For teams', EntitlementLimits.Of({ tenants: 1, hives: 3 }), 'pri_01hv8x29kz0t586xy6zn1a62ny', true, At))
            await store.UpsertPlan(new PlanRecord('team', 'Team+', 'For teams', EntitlementLimits.Of({ tenants: 2 }), 'pri_01hv8x29kz0t586xy6zn1a62ny', true, Later))
            await store.UpsertPlan(new PlanRecord('internal', 'Internal', '', EntitlementLimits.Of({ tenants: 1000 }), null, false, At))
            const team = await store.PlanByPrice('pri_01hv8x29kz0t586xy6zn1a62ny')
            assert.equal(team?.Name, 'Team+')
            assert.deepEqual(team?.Limits.ToJson(), { tenants: 2 })
            assert.equal((await store.Plan('internal'))?.Offered, false)
            assert.deepEqual((await store.Plans()).map(p => p.PlanId), ['internal', 'team'])
        })

        it('keeps tenants of a client, oldest first', async () =>
        {
            const store = await Open()
            await store.InsertTenant(new TenantRecord('acme-a', 'acme', 'Acme A', Later))
            await store.InsertTenant(new TenantRecord('acme-b', 'acme', 'Acme B', At))
            await store.InsertTenant(new TenantRecord('zoe-1', 'zoe', 'Zoe One', At))
            assert.equal((await store.Tenant('acme-a'))?.ClientId, 'acme')
            assert.deepEqual((await store.TenantsOf('acme')).map(t => t.TenantId), ['acme-b', 'acme-a'])
            assert.deepEqual((await store.TenantsOf('zoe')).map(t => t.TenantId), ['zoe-1'])
            assert.equal(await store.Tenant('nobody'), null)
        })

        it('keeps subscriptions, grants, holds and entitlements keyed by tenant; lists the tenants on a plan', async () =>
        {
            const store = await Open()
            const sub = new SubscriptionRecord('acme-t', 'acme', 'team', SubscriptionState.Active, 'sub_01hv8y5ehszzq0yv20ttx3166y', 'ctm_01hv8wt8nffez4p2t6typn4a5j', 'txn_01hv8wptq8987qeep44cyrewp9', Later, null, At, At)
            await store.UpsertSubscription(sub)
            await store.UpsertSubscription(new SubscriptionRecord('acme-t', 'acme', 'team', SubscriptionState.PastDue, sub.PaddleSubscriptionId, sub.PaddleCustomerId, sub.PaddleTransactionId, Later, Later, Later, Later))
            assert.equal((await store.Subscription('acme-t'))?.State, SubscriptionState.PastDue)
            assert.deepEqual((await store.SubscriptionsOfClient('acme')).map(s => s.TenantId), ['acme-t'])
            assert.equal((await store.SubscriptionByPaddleId('sub_01hv8y5ehszzq0yv20ttx3166y'))?.TenantId, 'acme-t')
            assert.equal((await store.SubscriptionByTransaction('txn_01hv8wptq8987qeep44cyrewp9'))?.ClientId, 'acme')
            await store.UpsertGrant(new GrantRecord('pragmatic', 'pragmatic', 'internal', At))
            assert.equal((await store.Grant('pragmatic'))?.PlanId, 'internal')
            assert.equal((await store.Grant('pragmatic'))?.ClientId, 'pragmatic')
            await store.UpsertHold(new HoldRecord('acme-t', 'acme', 'fraud check', At))
            assert.equal((await store.Hold('acme-t'))?.Reason, 'fraud check')
            await store.DeleteHold('acme-t')
            assert.equal(await store.Hold('acme-t'), null)
            assert.deepEqual(await store.TenantsOnPlan('team'), ['acme-t'])
            assert.deepEqual(await store.TenantsOnPlan('internal'), ['pragmatic'])
            await store.UpsertEntitlement(new EntitlementRecord('acme-t', 'acme', 'team', EntitlementState.Active, EntitlementLimits.Of({ hives: 1 }), 1, 'k1', At))
            await store.UpsertEntitlement(new EntitlementRecord('acme-t', 'acme', 'team', EntitlementState.Suspended, EntitlementLimits.Of({ hives: 1 }), 2, 'k2', Later))
            const entitlement = await store.Entitlement('acme-t')
            assert.equal(entitlement?.Version, 2)
            assert.equal(entitlement?.State, EntitlementState.Suspended)
            assert.equal((await store.Entitlements()).length, 1)
        })

        it('keeps the client-scope cap, hold and entitlement', async () =>
        {
            const store = await Open()
            await store.UpsertClientCap(new ClientCapRecord('acme', 3, At))
            await store.UpsertClientCap(new ClientCapRecord('acme', 5, Later))
            assert.equal((await store.ClientCap('acme'))?.Tenants, 5)
            assert.deepEqual(await store.ClientsWithCap(), ['acme'])
            await store.UpsertClientHold(new ClientHoldRecord('acme', 'account review', At))
            assert.equal((await store.ClientHold('acme'))?.Reason, 'account review')
            await store.DeleteClientHold('acme')
            assert.equal(await store.ClientHold('acme'), null)
            await store.UpsertClientEntitlement(new ClientEntitlementRecord('acme', EntitlementState.Active, EntitlementLimits.Of({ tenants: 5 }), 1, 'ck1', At))
            await store.UpsertClientEntitlement(new ClientEntitlementRecord('acme', EntitlementState.Suspended, EntitlementLimits.Of({ tenants: 5 }), 2, 'ck2', Later))
            const entitlement = await store.ClientEntitlement('acme')
            assert.equal(entitlement?.Version, 2)
            assert.equal(entitlement?.State, EntitlementState.Suspended)
            assert.deepEqual(entitlement?.Limits.ToJson(), { tenants: 5 })
            assert.equal((await store.ClientEntitlements()).length, 1)
        })

        it('keeps the statement outbox per scope subject and supersedes older pending statements', async () =>
        {
            const store = await Open()
            await store.InsertStatement(new StatementOutboxEntry(EntitlementScope.Tenant, 'acme-t', 1, '{"v":1}', OutboxState.Pending, At, null, 0, null))
            await store.InsertStatement(new StatementOutboxEntry(EntitlementScope.Tenant, 'acme-t', 2, '{"v":2}', OutboxState.Pending, Later, null, 0, null))
            // A client-scope statement of the same id is a different subject: no PK clash with the tenant's v1.
            await store.InsertStatement(new StatementOutboxEntry(EntitlementScope.Client, 'acme-t', 1, '{"c":1}', OutboxState.Pending, At, null, 0, null))
            await assert.rejects(store.InsertStatement(new StatementOutboxEntry(EntitlementScope.Tenant, 'acme-t', 2, '{}', OutboxState.Pending, Later, null, 0, null)))
            assert.equal(await store.SupersedeBefore(EntitlementScope.Tenant, 'acme-t', 2), 1)
            assert.deepEqual((await store.PendingStatements()).map(s => [s.Scope, s.Version]), [[EntitlementScope.Client, 1], [EntitlementScope.Tenant, 2]])
            await store.RecordAttempt(EntitlementScope.Tenant, 'acme-t', 2, 'unavailable')
            await store.MarkDelivered(EntitlementScope.Tenant, 'acme-t', 2, Later)
            const all = await store.StatementsOf(EntitlementScope.Tenant, 'acme-t')
            assert.deepEqual(all.map(s => [s.Version, s.State, s.Attempts]), [[2, OutboxState.Delivered, 2], [1, OutboxState.Superseded, 0]])
            assert.equal(all[0]?.LastError, 'unavailable')
            assert.deepEqual((await store.PendingStatements()).map(s => [s.Scope, s.Version]), [[EntitlementScope.Client, 1]])
        })

        it('keeps campaigns and codes; a code is used only while it accepts', async () =>
        {
            const store = await Open()
            await store.InsertCampaign(new CampaignRecord('launch', 'Launch', At))
            await store.InsertCode(new InvitationCodeRecord('LAUNCH', 'launch', 1, 0, null, At))
            assert.equal((await store.Campaign('launch'))?.Name, 'Launch')
            assert.equal(await store.UseCode('LAUNCH'), true)
            assert.equal(await store.UseCode('LAUNCH'), false)
            assert.equal((await store.Code('LAUNCH'))?.Uses, 1)
            assert.deepEqual((await store.CodesOf('launch')).map(c => c.Code), ['LAUNCH'])
            assert.equal((await store.Campaigns()).length, 1)
        })

        it('keeps payment references once each and Paddle events once each', async () =>
        {
            const store = await Open()
            const reference = new PaymentReferenceRecord('acme', PaymentReferenceKind.Subscription, 'sub_01hv8y5ehszzq0yv20ttx3166y', 'subscription.created', At)
            await store.AddReference(reference)
            await store.AddReference(reference)
            assert.equal((await store.ReferencesOf('acme')).length, 1)
            assert.equal(await store.RecordEvent('evt_01hv8x2acma5gqae5bh2ksxhr1', 'subscription.created', At, Later, 'acme'), true)
            assert.equal(await store.RecordEvent('evt_01hv8x2acma5gqae5bh2ksxhr1', 'subscription.created', At, Later, 'acme'), false)
        })

        it('runs work in one transaction', async () =>
        {
            const store = await Open()
            const id = await store.Transaction(async tx =>
            {
                await tx.InsertClient(new ClientRecord('acme', ClientKind.Organisation, 'Acme', null, null, At))
                return 'acme'
            })
            assert.equal((await store.Client(id))?.Name, 'Acme')
        })
    })
})

SqlTestSessions.DescribeLive('SqlLedgerStore live', makeDatabase =>
{
    it('a failed transaction leaves nothing behind [live]', async () =>
    {
        const database = await makeDatabase()
        try
        {
            const store = await SqlLedgerStore.Open(database.Session())
            await assert.rejects(store.Transaction(async tx =>
            {
                await tx.InsertClient(new ClientRecord('acme', ClientKind.Organisation, 'Acme', null, null, At))
                throw new Error('boom')
            }))
            assert.equal(await store.Client('acme'), null)
        }
        finally
        {
            await database.Dispose()
        }
    })
})
