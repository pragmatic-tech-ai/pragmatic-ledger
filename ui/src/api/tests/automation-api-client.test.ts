import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationPolicyRejected } from '../ledger-api-client.js'
import { FakeLedgerServer, TestPageHost } from '../../tests/ledger-test-fixtures.js'

class ApiFixture
{
    public readonly Server = new FakeLedgerServer()
    public readonly Host = new TestPageHost(this.Server)

    public get Client(): TestPageHost['Client']
    {
        return this.Host.Client
    }
}

describe('LedgerApiClient automation surface', () =>
{
    it('reads the action catalogue with each action\'s ceiling and effective level', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.Ok('GET', '/api/automation/actions', {
            actions: [{ action: 'ledger.plan.upsert', method: 'POST', pattern: '/api/ledger/plans', ceiling: 'supervised', level: 'supervised' }],
        })
        const actions = await fx.Client.AutomationActions()
        assert.equal(actions.length, 1)
        assert.deepEqual(actions[0], { action: 'ledger.plan.upsert', method: 'POST', pattern: '/api/ledger/plans', ceiling: 'supervised', level: 'supervised' })
    })

    it('reads the policy, mapping null updatedBy/updatedAt to undefined', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.Ok('GET', '/api/automation/policy', {
            schema: 1, enabled: true, settings: [{ action: 'ledger.plan.upsert', principal: '*', level: 'none' }],
            ticketLifetimeMs: 86400000, pendingLifetimeMs: 604800000, updatedBy: null, updatedAt: null,
        })
        const policy = await fx.Client.AutomationPolicy()
        assert.equal(policy.enabled, true)
        assert.equal(policy.updatedBy, undefined)
        assert.equal(policy.updatedAt, undefined)
        assert.deepEqual(policy.settings[0], { action: 'ledger.plan.upsert', principal: '*', level: 'none' })
    })

    it('saves the whole policy document (schema 1) by PUT', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.Ok('PUT', '/api/automation/policy', {})
        await fx.Client.SaveAutomationPolicy({ enabled: false, settings: [], ticketLifetimeMs: 86400000, pendingLifetimeMs: 604800000 })
        const put = fx.Server.Requests.find(r => r.Method === 'PUT')
        assert.deepEqual(put?.Body, { schema: 1, enabled: false, settings: [], ticketLifetimeMs: 86400000, pendingLifetimeMs: 604800000 })
    })

    it('throws AutomationPolicyRejected with the server problems on a 400', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.On('PUT', '/api/automation/policy', () => ({ Status: 400, Body: { error: 'invalid_policy', problems: ['unknown action: x', 'level above ceiling: y'] } }))
        await assert.rejects(
            () => fx.Client.SaveAutomationPolicy({ enabled: true, settings: [], ticketLifetimeMs: 86400000, pendingLifetimeMs: 604800000 }),
            (e: unknown) => e instanceof AutomationPolicyRejected && e.Problems.length === 2 && e.Problems[0] === 'unknown action: x')
    })

    it('lists approvals, with and without a status filter', async () =>
    {
        const fx = new ApiFixture()
        const view = { id: 'a1', status: 'pending', action: 'ledger.plan.upsert', method: 'POST', path: '/api/ledger/plans', preview: '{}', submittedAt: '2026-12-05T00:00:00.000Z', expiresAt: '2026-12-12T00:00:00.000Z' }
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [view] })
        fx.Server.Ok('GET', '/api/automation/approvals?status=pending', { approvals: [view] })
        assert.equal((await fx.Client.Approvals()).length, 1)
        assert.equal((await fx.Client.Approvals('pending'))[0].id, 'a1')
        assert.ok(fx.Server.Requests.some(r => r.Path === '/api/automation/approvals?status=pending'))
    })

    it('reads one approval, mapping absent resolution fields to undefined', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.Ok('GET', '/api/automation/approvals/a1', { id: 'a1', status: 'pending', action: 'x.y.z', method: 'POST', path: '/p', preview: '{}', submittedAt: '2026-12-05T00:00:00.000Z', expiresAt: '2026-12-12T00:00:00.000Z' })
        const approval = await fx.Client.Approval('a1')
        assert.equal(approval.resolvedBy, undefined)
        assert.equal(approval.reason, undefined)
    })

    it('approves and refuses by posting to the row\'s routes (refuse carries the reason)', async () =>
    {
        const fx = new ApiFixture()
        fx.Server.Ok('POST', '/api/automation/approvals/a1/approve', {})
        fx.Server.Ok('POST', '/api/automation/approvals/a1/refuse', {})
        await fx.Client.ApproveApproval('a1')
        await fx.Client.RefuseApproval('a1', 'not this one')
        const refuse = fx.Server.Requests.find(r => r.Path.endsWith('/refuse'))
        assert.deepEqual(refuse?.Body, { reason: 'not this one' })
    })
})
