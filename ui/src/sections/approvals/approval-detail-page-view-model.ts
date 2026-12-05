import type { RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import type { ApprovalDto } from '../../api/automation-wire.js'
import { LedgerFormat } from '../../shell/ledger-format.js'
import type { ILedgerPageHost } from '../../shell/page-host.js'
import { PageViewModel } from '../../shell/page-view-model.js'

// One approval's detail (read-only): the action, the request it covers, the server-redacted preview, the lifetimes
// and — once resolved — who resolved it, when, and the refusal reason. Loading re-fetches the approval so a
// just-resolved one shows its resolution. Back returns to the list, which reloads.
export class ApprovalDetailPageViewModel extends PageViewModel
{
    private approval: ApprovalDto
    private readonly backCommand: RelayCommand

    public constructor(host: ILedgerPageHost, approval: ApprovalDto)
    {
        super(host)
        this.approval = approval
        this.backCommand = this.Command(() => this.GoBack())
    }

    public get ActionLabel(): string
    {
        return this.approval.action
    }

    public get StatusLabel(): string
    {
        return this.approval.status
    }

    public get MethodPathLabel(): string
    {
        return this.approval.method + ' ' + this.approval.path
    }

    public get Preview(): string
    {
        return this.approval.preview
    }

    public get SubmittedLabel(): string
    {
        return LedgerFormat.Timestamp(this.approval.submittedAt)
    }

    public get ExpiresLabel(): string
    {
        return LedgerFormat.Timestamp(this.approval.expiresAt)
    }

    public get ResolvedByLabel(): string
    {
        return this.approval.resolvedBy ?? PageViewModel.NoText
    }

    public get ResolvedAtLabel(): string
    {
        return LedgerFormat.Timestamp(this.approval.resolvedAt ?? null)
    }

    public get ReasonLabel(): string
    {
        return this.approval.reason ?? PageViewModel.NoText
    }

    public get IsResolved(): boolean
    {
        return this.approval.resolvedBy !== undefined
    }

    public get HasReason(): boolean
    {
        return this.ReasonLabel.length > 0
    }

    public get BackCommand(): RelayCommand
    {
        return this.backCommand
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const latest = await this.Host.Client.Approval(this.approval.id)
        if (generation === this.LoadGeneration)
        {
            this.approval = latest
        }
        return true
    }

    private async GoBack(): Promise<void>
    {
        this.Host.Back()
    }
}
