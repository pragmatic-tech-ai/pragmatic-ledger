import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { FakeLedgerServer, ManualPoll, ManualVisibility, TestPageHost, Tick } from '../../tests/ledger-test-fixtures.js'
import { PendingApprovalsBadgeViewModel } from '../pending-approvals-badge-view-model.js'

class BadgeSample
{
    public static Of(id: string, status: string): Record<string, unknown>
    {
        return { id, status, action: 'ledger.plan.upsert', method: 'POST', path: '/api/ledger/plans', preview: '{}', submittedAt: '2026-12-05T00:00:00.000Z', expiresAt: '2026-12-12T00:00:00.000Z' }
    }
}

class BadgeFixture
{
    public static readonly PendingPath = '/api/automation/approvals?status=pending'

    public readonly Server = new FakeLedgerServer()
    public readonly Host = new TestPageHost(this.Server)
    public readonly Poll = new ManualPoll()
    public readonly Visibility = new ManualVisibility()
    public Opened = 0
    public readonly Badge = new PendingApprovalsBadgeViewModel(() => { this.Opened++ }, this.Poll.Start, this.Visibility)

    public Pending(...approvals: Array<Record<string, unknown>>): void
    {
        this.Server.Ok('GET', BadgeFixture.PendingPath, { approvals })
    }

    public get Counts(): number
    {
        return this.Server.Requests.filter(r => r.Path === BadgeFixture.PendingPath).length
    }
}

describe('PendingApprovalsBadgeViewModel', () =>
{
    it('is hidden and asks nothing before Start (a non-resolver never starts it)', async () =>
    {
        const fx = new BadgeFixture()
        await Tick.Settle()
        assert.equal(fx.Badge.IsVisible, false)
        assert.equal(fx.Badge.Count, 0)
        assert.equal(fx.Badge.Text, '')
        assert.equal(fx.Server.Requests.length, 0)
        assert.equal(fx.Poll.Starts, 0)
    })

    it('counts only pending approvals, from the pending list', async () =>
    {
        const fx = new BadgeFixture()
        // A server answering more than asked: only `pending` rows count.
        fx.Pending(BadgeSample.Of('a', 'pending'), BadgeSample.Of('b', 'pending'), BadgeSample.Of('c', 'approved'), BadgeSample.Of('d', 'expired'))
        await fx.Badge.Start(fx.Host.Client)
        assert.equal(fx.Counts, 1)
        assert.equal(fx.Badge.Count, 2)
        assert.equal(fx.Badge.IsVisible, true)
        assert.equal(fx.Badge.Text, '2 agent approvals')
        fx.Pending(BadgeSample.Of('a', 'pending'))
        await fx.Badge.Recount()
        assert.equal(fx.Badge.Text, '1 agent approval')
    })

    it('hidden at none', async () =>
    {
        const fx = new BadgeFixture()
        fx.Pending()
        await fx.Badge.Start(fx.Host.Client)
        assert.equal(fx.Badge.IsVisible, false)
        assert.equal(fx.Badge.Text, '')
    })

    it('polls every 30 s and updates within one poll after an approve, refuse or expiry', async () =>
    {
        const fx = new BadgeFixture()
        fx.Pending(BadgeSample.Of('a', 'pending'), BadgeSample.Of('b', 'pending'), BadgeSample.Of('c', 'pending'))
        await fx.Badge.Start(fx.Host.Client)
        assert.equal(PendingApprovalsBadgeViewModel.PollIntervalMs, 30_000)
        assert.equal(fx.Poll.Running, 1)
        const changes: unknown[] = []
        fx.Badge.PropertyChanged('Text').subscribe(change => { changes.push(change) })
        // One approved, one refused, one expired: the next poll shows none.
        fx.Pending(BadgeSample.Of('a', 'approved'), BadgeSample.Of('b', 'refused'), BadgeSample.Of('c', 'expired'))
        fx.Poll.Fire()
        await Tick.Settle()
        assert.equal(fx.Badge.Count, 0)
        assert.equal(fx.Badge.IsVisible, false)
        assert.equal(changes.length, 1, 'Text raised once')
    })

    it('the click brings the approvals section forward', async () =>
    {
        const fx = new BadgeFixture()
        fx.Pending(BadgeSample.Of('a', 'pending'))
        await fx.Badge.Start(fx.Host.Client)
        fx.Badge.OpenCommand.Execute(undefined)
        assert.equal(fx.Opened, 1)
    })

    it('stops polling while the page is hidden, and recounts and resumes when it shows again', async () =>
    {
        const fx = new BadgeFixture()
        fx.Pending(BadgeSample.Of('a', 'pending'))
        await fx.Badge.Start(fx.Host.Client)
        fx.Visibility.Set(true)
        assert.equal(fx.Poll.Running, 0, 'hidden: no poll')
        const before = fx.Counts
        fx.Pending(BadgeSample.Of('a', 'pending'), BadgeSample.Of('b', 'pending'))
        fx.Visibility.Set(false)
        await Tick.Settle()
        assert.equal(fx.Counts, before + 1, 'shown again: counted at once')
        assert.equal(fx.Badge.Count, 2)
        assert.equal(fx.Poll.Running, 1, 'and polling again')
    })

    it('a page hidden at start counts once but does not poll until shown', async () =>
    {
        const fx = new BadgeFixture()
        fx.Visibility.IsHidden = true
        fx.Pending(BadgeSample.Of('a', 'pending'))
        await fx.Badge.Start(fx.Host.Client)
        assert.equal(fx.Badge.Count, 1)
        assert.equal(fx.Poll.Starts, 0)
    })

    it('Stop (the shell discarded) ends the poll and the visibility watch; a late answer changes nothing', async () =>
    {
        const fx = new BadgeFixture()
        fx.Pending(BadgeSample.Of('a', 'pending'))
        await fx.Badge.Start(fx.Host.Client)
        fx.Pending(BadgeSample.Of('a', 'pending'), BadgeSample.Of('b', 'pending'))
        const late = fx.Badge.Recount()
        fx.Badge.Stop()
        await late
        assert.equal(fx.Poll.Running, 0)
        assert.equal(fx.Visibility.Watchers, 0)
        assert.equal(fx.Badge.Count, 1, 'the answer that landed after Stop is dropped')
        fx.Visibility.Set(true)
        fx.Visibility.Set(false)
        await Tick.Settle()
        assert.equal(fx.Poll.Running, 0, 'a stopped badge never polls again')
    })

    it('a failed count keeps the last count', async () =>
    {
        const fx = new BadgeFixture()
        fx.Pending(BadgeSample.Of('a', 'pending'))
        await fx.Badge.Start(fx.Host.Client)
        fx.Server.Fail('GET', BadgeFixture.PendingPath, 503, 'unavailable')
        fx.Poll.Fire()
        await Tick.Settle()
        assert.equal(fx.Badge.Count, 1)
    })
})
