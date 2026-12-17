import { Observable, ObservableCollection, type ICommand, type RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { ApiError } from '@pragmatic-tech-ai/pragmatic-app-shell'
import type { ApprovalDto } from '../../api/automation-wire.js'
import { BoundCommand } from '../../shell/bound-command.js'
import { LedgerFormat } from '../../shell/ledger-format.js'
import { OptionViewModel } from '../../shell/option-view-model.js'
import type { ILedgerPageHost } from '../../shell/page-host.js'
import { PageViewModel } from '../../shell/page-view-model.js'
import { IntervalPoll, type PollStart } from '../../shell/poll.js'
import { ApprovalDetailPageViewModel } from './approval-detail-page-view-model.js'

// One approval in the queue: its action, the request it covers, when it was submitted and when it expires. Approve and
// Refuse are list-row commands, offered only while it is pending; Refuse carries this row's reason (1-500 chars). The
// action opens the read-only detail.
export class ApprovalRowViewModel extends Observable
{
    private static readonly PendingStatus = 'pending'
    private static readonly RefuseReasonProperty = 'RefuseReason'
    private static readonly ReasonMin = 1
    private static readonly ReasonMax = 500
    private static readonly NoText = ''

    private refuseReason = ApprovalRowViewModel.NoText

    // Each button binds this row as the command parameter (the page builds one shared command per action); without the
    // binding the page handler runs with no row and returns early, leaving the button inert.
    private readonly openCommand: ICommand
    private readonly approveCommand: ICommand
    private readonly refuseCommand: ICommand

    public constructor(public readonly Approval: ApprovalDto, open: ICommand, approve: ICommand, refuse: ICommand)
    {
        super()
        this.openCommand = new BoundCommand(open, this)
        this.approveCommand = new BoundCommand(approve, this)
        this.refuseCommand = new BoundCommand(refuse, this)
    }

    public get ActionLabel(): string
    {
        return this.Approval.action
    }

    public get MethodPathLabel(): string
    {
        return this.Approval.method + ' ' + this.Approval.path
    }

    public get SubmittedLabel(): string
    {
        return LedgerFormat.Timestamp(this.Approval.submittedAt)
    }

    public get ExpiresLabel(): string
    {
        return LedgerFormat.Timestamp(this.Approval.expiresAt)
    }

    public get StatusLabel(): string
    {
        return this.Approval.status
    }

    public get IsPending(): boolean
    {
        return this.Approval.status === ApprovalRowViewModel.PendingStatus
    }

    // The refusal reason this row carries; the Refuse command requires 1-500 non-blank characters.
    public get RefuseReason(): string
    {
        return this.refuseReason
    }

    public set RefuseReason(value: string)
    {
        const old = this.refuseReason
        if (old === value)
        {
            return
        }
        this.refuseReason = value
        this.RaisePropertyChanged(ApprovalRowViewModel.RefuseReasonProperty, old, value)
    }

    // Whether this row's reason is a valid refusal reason (1-500 trimmed characters).
    public get CanRefuse(): boolean
    {
        const length = this.refuseReason.trim().length
        return length >= ApprovalRowViewModel.ReasonMin && length <= ApprovalRowViewModel.ReasonMax
    }

    public get TrimmedReason(): string
    {
        return this.refuseReason.trim()
    }

    public get OpenCommand(): ICommand
    {
        return this.openCommand
    }

    public get ApproveCommand(): ICommand
    {
        return this.approveCommand
    }

    public get RefuseCommand(): ICommand
    {
        return this.refuseCommand
    }
}

// Approvals: the Supervised approval queue, pending first. A status filter narrows it; the list polls while it is on
// screen (the only polling page, besides the header badge). Approve (a list-row command) and Refuse (a list-row
// command carrying the row's reason) resolve an approval and refresh; a 409 means it was already resolved or expired,
// shown with the list refreshed. The action opens the read-only detail.
export class ApprovalsPageViewModel extends PageViewModel
{
    private static readonly PendingStatus = 'pending'
    private static readonly AllValue = ''
    private static readonly AllLabel = 'All'
    private static readonly AlreadyResolvedMessage = 'This approval was already resolved or expired.'
    private static readonly ReasonRequired = 'Enter a refusal reason of 1 to 500 characters.'
    private static readonly SelectedStatusProperty = 'SelectedStatus'
    private static readonly SelectedStatusOptionProperty = 'SelectedStatusOption'
    private static readonly PollIntervalMs = 5000
    private static readonly FilterStatuses: readonly string[] = ['pending', 'approved', 'refused', 'used', 'expired']

    private readonly rows = new ObservableCollection<ApprovalRowViewModel>()
    private readonly statusOptions = new ObservableCollection<OptionViewModel<string>>()
    private readonly openCommand: RelayCommand
    private readonly approveCommand: RelayCommand
    private readonly refuseCommand: RelayCommand
    private readonly poll: PollStart
    private selectedStatus = ApprovalsPageViewModel.AllValue
    private stopPoll: (() => void) | undefined
    private deactivated = false

    public constructor(host: ILedgerPageHost, poll: PollStart = IntervalPoll.Every(ApprovalsPageViewModel.PollIntervalMs))
    {
        super(host)
        this.poll = poll
        const P = ApprovalsPageViewModel
        this.statusOptions.Add(new OptionViewModel(P.AllValue, P.AllLabel))
        for (const status of P.FilterStatuses)
        {
            this.statusOptions.Add(new OptionViewModel(status, status))
        }
        this.openCommand = this.Command(row => this.Open(row))
        this.approveCommand = this.Command(row => this.Approve(row))
        this.refuseCommand = this.Command(row => this.RefuseRow(row))
    }

    public get Rows(): ObservableCollection<ApprovalRowViewModel>
    {
        return this.rows
    }

    public get StatusOptions(): ObservableCollection<OptionViewModel<string>>
    {
        return this.statusOptions
    }

    // The status filter; '' is All. Setting it reloads the list for that status.
    public get SelectedStatus(): string
    {
        return this.selectedStatus
    }

    public set SelectedStatus(value: string)
    {
        if (this.selectedStatus === value)
        {
            return
        }
        const old = this.selectedStatus
        const oldOption = this.SelectedStatusOption
        this.selectedStatus = value
        this.RaisePropertyChanged(ApprovalsPageViewModel.SelectedStatusProperty, old, value)
        this.RaisePropertyChanged(ApprovalsPageViewModel.SelectedStatusOptionProperty, oldOption, this.SelectedStatusOption)
        void this.Refresh()
    }

    public get SelectedStatusOption(): OptionViewModel<string> | undefined
    {
        return this.statusOptions.ToArray().find(option => option.Value === this.selectedStatus)
    }

    public set SelectedStatusOption(value: OptionViewModel<string> | undefined)
    {
        this.SelectedStatus = value?.Value ?? ApprovalsPageViewModel.AllValue
    }

    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }

    public get ApproveCommand(): RelayCommand
    {
        return this.approveCommand
    }

    public get RefuseCommand(): RelayCommand
    {
        return this.refuseCommand
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const status = this.selectedStatus === ApprovalsPageViewModel.AllValue ? undefined : this.selectedStatus
        const approvals = await this.Host.Client.Approvals(status)
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.rows.Batch(() =>
        {
            this.rows.Clear()
            for (const approval of ApprovalsPageViewModel.PendingFirst(approvals))
            {
                this.rows.Add(new ApprovalRowViewModel(approval, this.openCommand, this.approveCommand, this.refuseCommand))
            }
        })
        this.StartPolling()
        return this.rows.Count > 0
    }

    // Stops the poll for good: the page has left the screen, so a load still in flight never starts it again.
    public override Deactivate(): void
    {
        this.deactivated = true
        this.stopPoll?.()
        this.stopPoll = undefined
    }

    private StartPolling(): void
    {
        if (this.stopPoll !== undefined || this.deactivated)
        {
            return
        }
        this.stopPoll = this.poll(() => { void this.Refresh() })
    }

    private static PendingFirst(approvals: readonly ApprovalDto[]): readonly ApprovalDto[]
    {
        const pending = approvals.filter(a => a.status === ApprovalsPageViewModel.PendingStatus)
        const rest = approvals.filter(a => a.status !== ApprovalsPageViewModel.PendingStatus)
        return [...pending, ...rest]
    }

    private async Open(row: unknown): Promise<void>
    {
        if (row instanceof ApprovalRowViewModel)
        {
            this.Host.Present(ApprovalDetailPageViewModel.Of(this.Host, row.Approval))
        }
    }

    private async Approve(row: unknown): Promise<void>
    {
        if (!(row instanceof ApprovalRowViewModel))
        {
            return
        }
        await this.Resolve(() => this.Host.Client.ApproveApproval(row.Approval.id))
    }

    private async RefuseRow(row: unknown): Promise<void>
    {
        if (!(row instanceof ApprovalRowViewModel))
        {
            return
        }
        if (!row.CanRefuse)
        {
            throw new Error(ApprovalsPageViewModel.ReasonRequired)
        }
        await this.Resolve(() => this.Host.Client.RefuseApproval(row.Approval.id, row.TrimmedReason))
    }

    // Runs a resolve and refreshes the list. A 409 (already resolved or expired) refreshes the list and reports the
    // friendly message; any other failure is reported as-is.
    private async Resolve(action: () => Promise<void>): Promise<void>
    {
        try
        {
            await action()
        }
        catch (e)
        {
            if (e instanceof ApiError && e.Status === ApiError.ConflictStatus)
            {
                await this.Refresh()
                throw new Error(ApprovalsPageViewModel.AlreadyResolvedMessage)
            }
            throw e
        }
        await this.Refresh()
    }
}
