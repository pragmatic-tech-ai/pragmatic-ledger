import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { AutomationSettingDto } from '../../../api/automation-wire.js'
import { FakeLedgerServer, TestPageHost, Tick } from '../../../tests/ledger-test-fixtures.js'
import { AutomationPageViewModel } from '../automation-page-view-model.js'

class PolicyServer
{
    public readonly Server = new FakeLedgerServer()
    public readonly Host = new TestPageHost(this.Server)

    public static readonly Ticket = 24 * 60 * 60 * 1000
    public static readonly Pending = 7 * 24 * 60 * 60 * 1000

    public constructor(settings: readonly AutomationSettingDto[] = [], policyExtra: Record<string, unknown> = {})
    {
        this.Server.Ok('GET', '/api/automation/actions', {
            actions: [
                { action: 'ledger.plan.upsert', method: 'POST', pattern: '/api/ledger/plans', ceiling: 'supervised', level: 'supervised' },
                { action: 'ledger.admin.add', method: 'POST', pattern: '/api/ledger/clients/:clientId/admins', ceiling: 'none', level: 'none' },
            ],
        })
        this.Server.Ok('GET', '/api/automation/policy', { schema: 1, enabled: true, settings, ticketLifetimeMs: PolicyServer.Ticket, pendingLifetimeMs: PolicyServer.Pending, updatedBy: null, updatedAt: null, ...policyExtra })
        this.Server.Ok('PUT', '/api/automation/policy', {})
    }

    public get LastPut(): Record<string, unknown> | undefined
    {
        const put = this.Server.Requests.filter(r => r.Method === 'PUT').pop()
        return put?.Body as Record<string, unknown> | undefined
    }
}

describe('AutomationPageViewModel', () =>
{
    it('groups actions by area, with each ceiling read-only and its selector options', async () =>
    {
        const fx = new PolicyServer()
        const page = new AutomationPageViewModel(fx.Host)
        await page.Refresh()
        const plan = page.Row('ledger.plan.upsert')
        const admin = page.Row('ledger.admin.add')
        assert.equal(plan?.Ceiling, 'supervised')
        assert.deepEqual(plan?.SettingOptions.ToArray().map(o => o.Value), ['', 'supervised', 'none'])
        assert.deepEqual(admin?.SettingOptions.ToArray().map(o => o.Value), [''], 'a None ceiling offers Default only')
    })

    it('applies a stored `*` setting and a per-principal override, and round-trips them in the saved document', async () =>
    {
        const fx = new PolicyServer([
            { action: 'ledger.plan.upsert', principal: '*', level: 'none' },
            { action: 'ledger.plan.upsert', principal: 'coordinator', level: 'supervised' },
        ])
        const page = new AutomationPageViewModel(fx.Host)
        await page.Refresh()
        const plan = page.Row('ledger.plan.upsert')
        assert.equal(plan?.StarLevel, 'none')
        assert.equal(plan?.Overrides.Count, 1)
        assert.equal(plan?.Overrides.Get(0)?.Principal, 'coordinator')
        page.SaveCommand.Execute(undefined)
        await Tick.Settle()
        const settings = (fx.LastPut?.settings ?? []) as AutomationSettingDto[]
        assert.deepEqual(settings, [
            { action: 'ledger.plan.upsert', principal: '*', level: 'none' },
            { action: 'ledger.plan.upsert', principal: 'coordinator', level: 'supervised' },
        ])
    })

    it('a Default `*` setting (and a blank-principal override) contribute no setting to the document', async () =>
    {
        const fx = new PolicyServer()
        const page = new AutomationPageViewModel(fx.Host)
        await page.Refresh()
        page.Row('ledger.plan.upsert')?.AddOverride('', 'supervised')
        page.SaveCommand.Execute(undefined)
        await Tick.Settle()
        assert.deepEqual(fx.LastPut?.settings, [])
    })

    it('persists the kill switch immediately against the last-loaded policy, even with an out-of-range lifetime edit', async () =>
    {
        const fx = new PolicyServer()
        const page = new AutomationPageViewModel(fx.Host)
        await page.Refresh()
        page.TicketLifetime.ValueText = '' // out of range: would block Save
        page.ToggleEnabledCommand.Execute(undefined)
        await Tick.Settle()
        // The PUT persists enabled:false against the last-loaded lifetimes, never blocked by the out-of-range form edit.
        // (The static test server's GET still answers enabled:true, so the post-save reload is not asserted here.)
        assert.equal(fx.LastPut?.enabled, false)
        assert.equal(fx.LastPut?.ticketLifetimeMs, PolicyServer.Ticket, 'the kill switch uses the last-loaded lifetimes, not the form edit')
    })

    it('blocks Save while a lifetime is out of range, and reports it', async () =>
    {
        const fx = new PolicyServer()
        const page = new AutomationPageViewModel(fx.Host)
        await page.Refresh()
        page.TicketLifetime.Value = 1
        page.TicketLifetime.Unit = 'minutes'
        assert.equal(page.CanSave, false)
        page.SaveCommand.Execute(undefined)
        await Tick.Settle()
        assert.equal(fx.Server.Requests.some(r => r.Method === 'PUT'), false, 'no save is sent')
        assert.notEqual(page.CommandErrorText, '')
    })

    it('lists the server problems when a save is rejected (400)', async () =>
    {
        const fx = new PolicyServer()
        fx.Server.On('PUT', '/api/automation/policy', () => ({ Status: 400, Body: { error: 'invalid_policy', problems: ['level above ceiling: ledger.plan.upsert'] } }))
        const page = new AutomationPageViewModel(fx.Host)
        await page.Refresh()
        page.SaveCommand.Execute(undefined)
        await Tick.Settle()
        assert.equal(page.HasProblems, true)
        assert.match(page.ProblemsText, /level above ceiling/)
    })

    it('notifies the lifetime bindings when a reload replaces them, so the view shows the loaded values', async () =>
    {
        const fx = new PolicyServer() // ticket 1 day, pending 7 days — different from the ctor default (1 hour)
        const page = new AutomationPageViewModel(fx.Host)
        const seen: string[] = []
        page.PropertyChanged('TicketLifetime').subscribe(() => seen.push('TicketLifetime'))
        page.PropertyChanged('PendingLifetime').subscribe(() => seen.push('PendingLifetime'))
        await page.Refresh()
        assert.ok(seen.includes('TicketLifetime'), 'the ticket lifetime binding is notified on reload')
        assert.ok(seen.includes('PendingLifetime'), 'the pending lifetime binding is notified on reload')
        assert.equal(page.TicketLifetime.Unit, 'days')
    })

    it('re-evaluates CanSave live when a lifetime is edited out of range', async () =>
    {
        const fx = new PolicyServer()
        const page = new AutomationPageViewModel(fx.Host)
        await page.Refresh()
        assert.equal(page.CanSave, true)
        const seen: string[] = []
        page.PropertyChanged('CanSave').subscribe(() => seen.push('CanSave'))
        page.TicketLifetime.Value = 1
        page.TicketLifetime.Unit = 'minutes' // below the 5-minute floor
        assert.ok(seen.includes('CanSave'), 'editing a lifetime notifies CanSave')
        assert.equal(page.CanSave, false)
    })

    it('shows who last changed the policy in the footer', async () =>
    {
        const fx = new PolicyServer([], { updatedBy: 'ann@pragmatic-tech.ai', updatedAt: '2026-12-05T09:30:00.000Z' })
        const page = new AutomationPageViewModel(fx.Host)
        await page.Refresh()
        assert.match(page.FooterLabel, /Last changed by ann@pragmatic-tech\.ai at/)
    })
})
