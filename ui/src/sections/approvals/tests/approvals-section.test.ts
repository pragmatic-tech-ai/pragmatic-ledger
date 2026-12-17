import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { FakeLedgerServer, TestPageHost, Tick } from '../../../tests/ledger-test-fixtures.js'
import { ApprovalDetailPageViewModel } from '../approval-detail-page-view-model.js'
import { ApprovalsPageViewModel, ApprovalRowViewModel } from '../approvals-page-view-model.js'

class ApprovalSample
{
    public static Of(id: string, status: string, extra: Record<string, unknown> = {}): Record<string, unknown>
    {
        return { id, status, action: 'ledger.plan.upsert', method: 'POST', path: '/api/ledger/plans', preview: '{"Name":"Free"}', submittedAt: '2026-12-05T00:00:00.000Z', expiresAt: '2026-12-12T00:00:00.000Z', ...extra }
    }
}

// A poll that never fires on its own: the test captures the tick and the stop so it can drive and assert them.
class CapturedPoll
{
    public ticks: Array<() => void> = []
    public stops = 0

    public get Start(): (tick: () => void) => () => void
    {
        return tick =>
        {
            this.ticks.push(tick)
            return () => { this.stops++ }
        }
    }
}

class Fixture
{
    public readonly Server = new FakeLedgerServer()
    public readonly Host = new TestPageHost(this.Server)
    public readonly Poll = new CapturedPoll()

    public Page(): ApprovalsPageViewModel
    {
        return new ApprovalsPageViewModel(this.Host, this.Poll.Start)
    }
}

describe('ApprovalsPageViewModel', () =>
{
    it('lists pending first and shows each approval row', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [ApprovalSample.Of('b', 'approved', { resolvedBy: 'ann@pragmatic-tech.ai' }), ApprovalSample.Of('a', 'pending')] })
        const page = fx.Page()
        await page.Refresh()
        assert.deepEqual(page.Rows.ToArray().map(r => r.Approval.id), ['a', 'b'])
        assert.equal(page.Rows.Get(0)!.IsPending, true)
        assert.equal(page.Rows.Get(0)!.MethodPathLabel, 'POST /api/ledger/plans')
    })

    it('reloads with the status filter when it changes', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [] })
        fx.Server.Ok('GET', '/api/automation/approvals?status=pending', { approvals: [ApprovalSample.Of('a', 'pending')] })
        const page = fx.Page()
        await page.Refresh()
        page.SelectedStatus = 'pending'
        await Tick.Settle()
        assert.ok(fx.Server.Requests.some(r => r.Path === '/api/automation/approvals?status=pending'))
        assert.equal(page.Rows.Count, 1)
    })

    it('approves a row and refreshes the list', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [ApprovalSample.Of('a', 'pending')] })
        fx.Server.Ok('POST', '/api/automation/approvals/a/approve', {})
        const page = fx.Page()
        await page.Refresh()
        page.ApproveCommand.Execute(page.Rows.Get(0))
        await Tick.Settle()
        assert.ok(fx.Server.Requests.some(r => r.Method === 'POST' && r.Path === '/api/automation/approvals/a/approve'))
        assert.equal(page.CommandErrorText, '')
    })

    it('a row button approves with no explicit parameter (the row binds itself)', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [ApprovalSample.Of('a', 'pending')] })
        fx.Server.Ok('POST', '/api/automation/approvals/a/approve', {})
        const page = fx.Page()
        await page.Refresh()
        page.Rows.Get(0)!.ApproveCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Server.Requests.some(r => r.Method === 'POST' && r.Path === '/api/automation/approvals/a/approve'), 'the row Approve button sent the approve without an explicit parameter')
    })

    it('a row button opens the detail and refuses with no explicit parameter (the row binds itself)', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [ApprovalSample.Of('a', 'pending')] })
        fx.Server.Ok('GET', '/api/automation/approvals/a', ApprovalSample.Of('a', 'pending'))
        fx.Server.Ok('POST', '/api/automation/approvals/a/refuse', {})
        const page = fx.Page()
        await page.Refresh()
        const row = page.Rows.Get(0)!
        row.OpenCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Host.Presented[0] instanceof ApprovalDetailPageViewModel, 'the row Open button presented the detail')
        row.RefuseReason = 'no thanks'
        row.RefuseCommand.Execute()
        await Tick.Settle()
        const refuse = fx.Server.Requests.find(r => r.Path.endsWith('/refuse'))
        assert.deepEqual(refuse?.Body, { reason: 'no thanks' }, 'the row Refuse button sent the trimmed reason without an explicit parameter')
    })

    it('blocks Refuse on an empty or 501-character reason, and sends the trimmed reason otherwise', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [ApprovalSample.Of('a', 'pending')] })
        fx.Server.Ok('POST', '/api/automation/approvals/a/refuse', {})
        const page = fx.Page()
        await page.Refresh()
        const row = page.Rows.Get(0)!
        assert.equal(row.CanRefuse, false)
        row.RefuseReason = 'x'.repeat(501)
        assert.equal(row.CanRefuse, false)
        page.RefuseCommand.Execute(row)
        await Tick.Settle()
        assert.ok(fx.Server.Requests.every(r => !r.Path.endsWith('/refuse')), 'an over-long reason is not sent')
        assert.notEqual(page.CommandErrorText, '')

        row.RefuseReason = '  not this one  '
        assert.equal(row.CanRefuse, true)
        page.RefuseCommand.Execute(row)
        await Tick.Settle()
        const refuse = fx.Server.Requests.find(r => r.Path.endsWith('/refuse'))
        assert.deepEqual(refuse?.Body, { reason: 'not this one' })
    })

    it('shows the already-resolved message and refreshes on a 409', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [ApprovalSample.Of('a', 'pending')] })
        fx.Server.On('POST', '/api/automation/approvals/a/approve', () => ({ Status: 409, Body: { error: 'approval_not_pending' } }))
        const page = fx.Page()
        await page.Refresh()
        page.ApproveCommand.Execute(page.Rows.Get(0))
        await Tick.Settle()
        assert.match(page.CommandErrorText, /already resolved or expired/)
    })

    it('polls while on screen and stops polling when deactivated', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [] })
        const page = fx.Page()
        await page.Refresh()
        assert.equal(fx.Poll.ticks.length, 1, 'polling started once after the first load')
        const before = fx.Server.Requests.length
        fx.Poll.ticks[0]()
        await Tick.Settle()
        assert.ok(fx.Server.Requests.length > before, 'a poll tick reloads the list')
        page.Deactivate()
        assert.equal(fx.Poll.stops, 1, 'deactivation stops the poll')
    })

    it('a load that lands after Deactivate does not start polling again (the page left the screen)', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [] })
        const page = fx.Page()
        const loading = page.Refresh()
        page.Deactivate()
        await loading
        assert.equal(fx.Poll.ticks.length, 0, 'no poll for a page that is gone')
        await page.Refresh()
        assert.equal(fx.Poll.ticks.length, 0)
    })

    it('opens the read-only detail for a row', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [ApprovalSample.Of('a', 'pending')] })
        fx.Server.Ok('GET', '/api/automation/approvals/a', ApprovalSample.Of('a', 'pending'))
        const page = fx.Page()
        await page.Refresh()
        page.OpenCommand.Execute(page.Rows.Get(0))
        await Tick.Settle()
        assert.equal(fx.Host.Presented.length, 1)
        assert.ok(fx.Host.Presented[0] instanceof ApprovalDetailPageViewModel)
    })

    it('the detail re-fetches the approval and exposes its resolution read-only', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals/a', ApprovalSample.Of('a', 'refused', { resolvedBy: 'ann@pragmatic-tech.ai', resolvedAt: '2026-12-06T00:00:00.000Z', reason: 'not now' }))
        const detail = ApprovalDetailPageViewModel.Of(fx.Host, ApprovalSample.Of('a', 'pending') as never)
        await detail.Refresh()
        assert.equal(detail.IsResolved, true)
        assert.equal(detail.ResolvedByLabel, 'ann@pragmatic-tech.ai')
        assert.equal(detail.ReasonLabel, 'not now')
        assert.equal(detail.Preview, '{"Name":"Free"}')
    })

    it('ForId (an approval link) opens a detail from the id alone: it fetches the approval and shows it', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals/a%2Fb', ApprovalSample.Of('a/b', 'pending'))
        const detail = ApprovalDetailPageViewModel.ForId(fx.Host, 'a/b')
        assert.equal(detail.ApprovalId, 'a/b')
        assert.equal(detail.ActionLabel, '', 'nothing to show before it loads')
        assert.equal(detail.IsLoading, true)
        await detail.Refresh()
        assert.equal(detail.IsPopulated, true)
        assert.equal(detail.ActionLabel, 'ledger.plan.upsert')
        assert.equal(detail.MethodPathLabel, 'POST /api/ledger/plans')
        assert.equal(detail.Preview, '{"Name":"Free"}')
        assert.equal(detail.IsResolved, false)
        assert.equal(fx.Host.Backs, 0)
    })

    it('ForId of an approval that does not exist returns to the approvals list with a not-found notice', async () =>
    {
        const fx = new Fixture()
        fx.Server.Fail('GET', '/api/automation/approvals/gone', 404, 'not_found')
        const detail = ApprovalDetailPageViewModel.ForId(fx.Host, 'gone')
        await detail.Refresh()
        assert.equal(fx.Host.Backs, 1)
        assert.deepEqual(fx.Host.BackNotices, [ApprovalDetailPageViewModel.NotFoundNotice])
        assert.equal(ApprovalDetailPageViewModel.NotFoundNotice, 'That approval was not found.')
    })

    it('a detail opened from a row whose approval is gone returns to the list with the same notice', async () =>
    {
        const fx = new Fixture()
        fx.Server.Fail('GET', '/api/automation/approvals/a', 404, 'not_found')
        const detail = ApprovalDetailPageViewModel.Of(fx.Host, ApprovalSample.Of('a', 'pending') as never)
        await detail.Refresh()
        assert.deepEqual(fx.Host.BackNotices, [ApprovalDetailPageViewModel.NotFoundNotice])
    })

    it('a load raises the change of every field the detail shows', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals/a', ApprovalSample.Of('a', 'refused', { resolvedBy: 'ann@pragmatic-tech.ai', resolvedAt: '2026-12-06T00:00:00.000Z', reason: 'not now' }))
        const detail = ApprovalDetailPageViewModel.ForId(fx.Host, 'a')
        const raised = new Set<string>()
        const fields = ['ActionLabel', 'StatusLabel', 'MethodPathLabel', 'Preview', 'SubmittedLabel', 'ExpiresLabel', 'ResolvedByLabel', 'ResolvedAtLabel', 'ReasonLabel', 'IsResolved', 'HasReason']
        for (const field of fields)
        {
            detail.PropertyChanged(field).subscribe(() => { raised.add(field) })
        }
        await detail.Refresh()
        assert.deepEqual([...raised].sort(), [...fields].sort())
    })

    it('ForId with another failure stays on the detail and says why', async () =>
    {
        const fx = new Fixture()
        fx.Server.Fail('GET', '/api/automation/approvals/a', 503, 'unavailable')
        const detail = ApprovalDetailPageViewModel.ForId(fx.Host, 'a')
        await detail.Refresh()
        assert.equal(detail.IsError, true)
        assert.notEqual(detail.ErrorText, '')
        assert.equal(fx.Host.Backs, 0)
    })

    it('the list shows a notice it is handed (the not-found one) until the page is replaced', async () =>
    {
        const fx = new Fixture()
        fx.Server.Ok('GET', '/api/automation/approvals', { approvals: [] })
        const page = fx.Page()
        await page.Refresh()
        assert.equal(page.NoticeText, '')
        assert.equal(page.HasNotice, false)
        page.ShowNotice(ApprovalDetailPageViewModel.NotFoundNotice)
        await page.Refresh()
        assert.equal(page.NoticeText, ApprovalDetailPageViewModel.NotFoundNotice)
        assert.equal(page.HasNotice, true)
    })
})
