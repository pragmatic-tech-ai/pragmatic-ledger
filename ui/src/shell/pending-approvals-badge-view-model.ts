import { Observable, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import type { LedgerApiClient } from '../api/ledger-api-client.js'
import type { IPageVisibility } from './page-visibility.js'
import type { PollStart } from './poll.js'

// The header badge: how many agent approvals wait for a staff decision ("N agent approvals"), hidden at none. Only a
// resolver's shell starts it (a session without the staff role never asks). Once started it counts the pending list
// (GET /api/automation/approvals?status=pending) at once and then every 30 s while the page is shown: a hidden tab
// stops the poll, showing it again counts at once and polls again, and Stop (the shell discarded) ends both for good.
// A failed count keeps the last one. Its click brings the Approvals section forward.
export class PendingApprovalsBadgeViewModel extends Observable
{
    public static readonly PollIntervalMs = 30_000

    private static readonly PendingStatus = 'pending'
    private static readonly OneText = '1 agent approval'
    private static readonly ManySuffix = ' agent approvals'
    private static readonly NoText = ''
    private static readonly CountProperty = 'Count'
    private static readonly IsVisibleProperty = 'IsVisible'
    private static readonly TextProperty = 'Text'

    private readonly openCommand: RelayCommand
    private client: LedgerApiClient | undefined
    private count = 0
    private generation = 0
    private stopped = false
    private stopPoll: (() => void) | undefined
    private stopWatch: (() => void) | undefined

    public constructor(open: () => void, private readonly poll: PollStart, private readonly visibility: IPageVisibility)
    {
        super()
        this.openCommand = new RelayCommand(() => open())
    }

    public get Count(): number
    {
        return this.count
    }

    public get IsVisible(): boolean
    {
        return this.count > 0
    }

    public get Text(): string
    {
        return PendingApprovalsBadgeViewModel.TextOf(this.count)
    }

    // Brings the Approvals section forward (the badge's click).
    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }

    // Starts counting with the signed-in resolver's client: once now, then on the poll while the page is shown.
    public async Start(client: LedgerApiClient): Promise<void>
    {
        if (this.client !== undefined || this.stopped)
        {
            return
        }
        this.client = client
        this.stopWatch = this.visibility.Watch(() => this.VisibilityChanged())
        this.Resume()
        await this.Recount()
    }

    // Ends the poll and the visibility watch for good; an answer still in flight is dropped.
    public Stop(): void
    {
        this.stopped = true
        this.generation++
        this.Pause()
        this.stopWatch?.()
        this.stopWatch = undefined
    }

    // Counts the pending agent approvals now.
    public async Recount(): Promise<void>
    {
        const client = this.client
        if (client === undefined || this.stopped)
        {
            return
        }
        const generation = ++this.generation
        try
        {
            const approvals = await client.Approvals(PendingApprovalsBadgeViewModel.PendingStatus)
            if (generation === this.generation)
            {
                this.SetCount(approvals.filter(a => a.status === PendingApprovalsBadgeViewModel.PendingStatus).length)
            }
        }
        catch
        {
            // A failed count keeps the last one (a 401 is the session service's: it returns to sign-in).
        }
    }

    private VisibilityChanged(): void
    {
        if (this.stopped)
        {
            return
        }
        if (this.visibility.IsHidden)
        {
            this.Pause()
            return
        }
        this.Resume()
        void this.Recount()
    }

    private Resume(): void
    {
        if (this.stopPoll === undefined && !this.visibility.IsHidden)
        {
            this.stopPoll = this.poll(() => { void this.Recount() })
        }
    }

    private Pause(): void
    {
        this.stopPoll?.()
        this.stopPoll = undefined
    }

    private SetCount(next: number): void
    {
        const P = PendingApprovalsBadgeViewModel
        const old = this.count
        if (old === next)
        {
            return
        }
        this.count = next
        this.RaisePropertyChanged(P.CountProperty, old, next)
        this.RaisePropertyChanged(P.IsVisibleProperty, old > 0, next > 0)
        this.RaisePropertyChanged(P.TextProperty, P.TextOf(old), P.TextOf(next))
    }

    private static TextOf(count: number): string
    {
        const P = PendingApprovalsBadgeViewModel
        return count === 0 ? P.NoText : count === 1 ? P.OneText : count + P.ManySuffix
    }
}
