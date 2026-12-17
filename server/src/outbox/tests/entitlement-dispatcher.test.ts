import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { AppHost, AppHostConfig, ProblemMapper, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ClientKind, EntitlementDeliveryError, EntitlementReceiver, EntitlementSender, EntitlementScope, EntitlementsLink, EntitlementState, EntitlementStatements } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { EntitlementReceipt, EntitlementStatement, IEntitlementSink } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { InternalApiCredential } from '@pragmatic-tech-ai/pragmatic-app-host'
import { RegisterClientRequest } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { EntitlementDispatcher, type IStatementSender } from '../entitlement-dispatcher.js'
import { OutboxState } from '../../domain/statement-outbox-entry.js'
import { LedgerFixtures, LedgerHarness, TestClock } from '../../tests/support/ledger-harness.js'

/** The platform admin console's side, as the contract's receiver over an in-memory sink, keyed by statement subject. */
class ConsoleSink implements IEntitlementSink
{
    public readonly Held = new Map<string, EntitlementStatement>()

    public async CurrentVersion(subject: string): Promise<number | undefined>
    {
        return this.Held.get(subject)?.Version
    }

    public async Apply(statement: EntitlementStatement): Promise<void>
    {
        this.Held.set(statement.Subject, statement)
    }
}

/** A receiver that refuses after taking `ms` on the clock. */
class SlowRefusal implements IStatementSender
{
    public constructor(private readonly clock: TestClock, private readonly ms: number)
    {
    }

    public async Send(): Promise<EntitlementReceipt>
    {
        this.clock.Advance(this.ms)
        throw new EntitlementDeliveryError(404, 'refused')
    }
}

describe('EntitlementDispatcher -> EntitlementReceiver (on an AppHost)', () =>
{
    const secret = randomBytes(32)
    const TenantSubject = 'tenant:acme'
    let sink: ConsoleSink
    let host: AppHost
    let port: number
    let h: LedgerHarness
    let logs: string[]

    const Dispatcher = (credentialSecret: Buffer = secret, toPort: number = port): EntitlementDispatcher =>
        new EntitlementDispatcher(h.Store, new EntitlementSender('http://127.0.0.1:' + toPort, InternalApiCredential.FromSecret(credentialSecret, EntitlementsLink.CredentialLabel), 2000), line => logs.push(line))

    beforeEach(async () =>
    {
        sink = new ConsoleSink()
        const routes = new EntitlementReceiver(InternalApiCredential.FromSecret(secret, EntitlementsLink.CredentialLabel), sink).MountOn(new RouteTable())
        host = new AppHost(new AppHostConfig(), { Routes: routes, Problems: new ProblemMapper(() => undefined) })
        await host.Listen(0, '127.0.0.1')
        port = host.Address().port
        h = await (await LedgerHarness.Create()).WithTeamPlan()
        logs = []
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.RegisterTenant('acme', 'acme', 'Acme')
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
    })

    afterEach(async () => await host.Close())

    it('delivers the newest pending statement of a subject and marks it delivered', async () =>
    {
        await h.Service.HoldTenant('acme', 'review')
        const result = await Dispatcher().Flush()
        assert.equal(result.Delivered, 1)
        const held = sink.Held.get(TenantSubject)
        assert.equal(held?.Version, 2)
        assert.equal(held?.State, EntitlementState.Suspended)
        assert.deepEqual(held?.Admins.map(a => a.Subject), ['u1'])
        const statements = await h.Store.StatementsOf(EntitlementScope.Tenant, 'acme')
        assert.deepEqual(statements.map(s => [s.Version, s.State]), [[2, OutboxState.Delivered], [1, OutboxState.Superseded]])
        assert.equal((await h.Service.Entitlements())[0]?.Delivered, true)
        assert.equal((await Dispatcher().Flush()).Delivered, 0)
    })

    it('a duplicate or stale receipt still counts as delivered', async () =>
    {
        const statement = (await h.Store.PendingStatements())[0]
        await sink.Apply(EntitlementStatements.Parse(JSON.parse(statement?.StatementJson ?? '{}')))
        assert.equal((await Dispatcher().Flush()).Delivered, 1)
        assert.deepEqual(await h.Store.PendingStatements(), [])
    })

    it('a receiver that is down or refuses keeps the statement pending, recording the code; the next flush delivers', async () =>
    {
        await host.Close()
        const down = await Dispatcher().Flush()
        assert.equal(down.Failed, 1)
        let entry = (await h.Store.PendingStatements())[0]
        assert.equal(entry?.LastError, 'unavailable')
        assert.equal(entry?.Attempts, 1)
        assert.ok(logs[0]?.includes('tenant:acme v1 unavailable'))

        await host.Listen(port, '127.0.0.1')
        const refused = await Dispatcher(randomBytes(32)).Flush()
        assert.equal(refused.Failed, 1)
        entry = (await h.Store.PendingStatements())[0]
        assert.equal(entry?.LastError, 'unauthorized')

        assert.equal((await Dispatcher().Flush()).Delivered, 1)
        assert.equal(sink.Held.get(TenantSubject)?.Version, 1)
    })

    it('notifications during a flush run one more flush after it', async () =>
    {
        const dispatcher = Dispatcher()
        const first = dispatcher.Flush()
        dispatcher.Notify()
        await h.Service.HoldTenant('acme', 'review')
        await first
        await dispatcher.Flush()
        assert.deepEqual(await h.Store.PendingStatements(), [])
    })
    it('backs a failing statement off: no retry and no log before its delay, which doubles to a cap; a new version goes at once', async () =>
    {
        await host.Close()
        const clock = new TestClock()
        const dispatcher = new EntitlementDispatcher(h.Store, new EntitlementSender('http://127.0.0.1:' + port, InternalApiCredential.FromSecret(secret, EntitlementsLink.CredentialLabel), 2000), line => logs.push(line), () => clock.Now())
        assert.equal((await dispatcher.Flush()).Failed, 1)
        assert.equal(logs.length, 1)
        assert.ok(logs[0]?.includes('tenant:acme v1 unavailable, next attempt in 30 s'))
        const early = await dispatcher.Flush()
        assert.deepEqual([early.Delivered, early.Failed, early.Deferred], [0, 0, 1])
        assert.equal(logs.length, 1)
        assert.equal((await h.Store.PendingStatements())[0]?.Attempts, 1)

        clock.Advance(30_000)
        assert.equal((await dispatcher.Flush()).Failed, 1)
        assert.ok(logs[1]?.includes('next attempt in 60 s'))
        clock.Advance(30_000)
        assert.equal((await dispatcher.Flush()).Deferred, 1)
        clock.Advance(30_000)
        assert.equal((await dispatcher.Flush()).Failed, 1)

        await h.Service.HoldTenant('acme', 'review')
        assert.equal((await dispatcher.Flush()).Failed, 1)
        assert.ok(logs[logs.length - 1]?.includes('tenant:acme v2 unavailable, next attempt in 30 s'))
        assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 20].map(n => EntitlementDispatcher.RetryDelayMs(n)),
            [30_000, 60_000, 120_000, 240_000, 480_000, 960_000, 1_800_000, 1_800_000, 1_800_000])

        await host.Listen(port, '127.0.0.1')
        clock.Advance(30_000)
        assert.equal((await dispatcher.Flush()).Delivered, 1)
    })
    it('the retry delay counts from when the attempt started, so a slow refusal does not push the retry a tick later', async () =>
    {
        const clock = new TestClock()
        const dispatcher = new EntitlementDispatcher(h.Store, new SlowRefusal(clock, 5_000), line => logs.push(line), () => clock.Now())
        assert.equal((await dispatcher.Flush()).Failed, 1)
        clock.Advance(25_000)
        assert.equal((await dispatcher.Flush()).Failed, 1, '30 s after the first attempt started')
    })
})
