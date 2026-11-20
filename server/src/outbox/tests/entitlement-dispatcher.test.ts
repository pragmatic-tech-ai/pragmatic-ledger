import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { AppHost, AppHostConfig, ProblemMapper, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ClientKind, EntitlementReceiver, EntitlementSender, EntitlementsLink, EntitlementState, EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { IEntitlementSink } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { InternalApiCredential } from '@pragmatic-tech-ai/pragmatic-app-host'
import { RegisterClientRequest } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { EntitlementDispatcher } from '../entitlement-dispatcher.js'
import { OutboxState } from '../../domain/statement-outbox-entry.js'
import { LedgerFixtures, LedgerHarness } from '../../tests/support/ledger-harness.js'

/** The platform admin console's side, as the contract's receiver over an in-memory sink. */
class ConsoleSink implements IEntitlementSink
{
    public readonly Held = new Map<string, EntitlementStatement>()

    public async CurrentVersion(clientId: string): Promise<number | undefined>
    {
        return this.Held.get(clientId)?.Version
    }

    public async Apply(statement: EntitlementStatement): Promise<void>
    {
        this.Held.set(statement.ClientId, statement)
    }
}

describe('EntitlementDispatcher -> EntitlementReceiver (on an AppHost)', () =>
{
    const secret = randomBytes(32)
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
        await h.Service.ApplySubscription(LedgerFixtures.Update({ ClientIdHint: 'acme' }))
    })

    afterEach(async () => await host.Close())

    it('delivers the newest pending statement and marks it delivered', async () =>
    {
        await h.Service.Hold('acme', 'review')
        const result = await Dispatcher().Flush()
        assert.equal(result.Delivered, 1)
        const held = sink.Held.get('acme')
        assert.equal(held?.Version, 2)
        assert.equal(held?.State, EntitlementState.Suspended)
        assert.deepEqual(held?.Admins.map(a => a.Subject), ['u1'])
        const statements = await h.Store.StatementsOf('acme')
        assert.deepEqual(statements.map(s => [s.Version, s.State]), [[2, OutboxState.Delivered], [1, OutboxState.Superseded]])
        assert.equal((await h.Service.Entitlements())[0]?.Delivered, true)
        assert.equal((await Dispatcher().Flush()).Delivered, 0)
    })

    it('a duplicate or stale receipt still counts as delivered', async () =>
    {
        const statement = (await h.Store.PendingStatements())[0]
        await sink.Apply(EntitlementStatement.Parse(JSON.parse(statement?.StatementJson ?? '{}')))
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
        assert.ok(logs[0]?.includes('acme v1 unavailable'))

        await host.Listen(port, '127.0.0.1')
        const refused = await Dispatcher(randomBytes(32)).Flush()
        assert.equal(refused.Failed, 1)
        entry = (await h.Store.PendingStatements())[0]
        assert.equal(entry?.LastError, 'unauthorized')

        assert.equal((await Dispatcher().Flush()).Delivered, 1)
        assert.equal(sink.Held.get('acme')?.Version, 1)
    })

    it('notifications during a flush run one more flush after it', async () =>
    {
        const dispatcher = Dispatcher()
        const first = dispatcher.Flush()
        dispatcher.Notify()
        await h.Service.Release('acme')
        await first
        await dispatcher.Flush()
        assert.deepEqual(await h.Store.PendingStatements(), [])
    })
})
