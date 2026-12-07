import type { RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { ApiError } from '@pragmatic-tech-ai/pragmatic-app-shell'
import type { ApprovalDto } from '../../api/automation-wire.js'
import { LedgerFormat } from '../../shell/ledger-format.js'
import type { ILedgerPageHost } from '../../shell/page-host.js'
import { PageViewModel } from '../../shell/page-view-model.js'

// One approval's detail (read-only): the action, the request it covers, the server-redacted preview, the lifetimes
// and — once resolved — who resolved it, when, and the refusal reason. Loading re-fetches the approval so a
// just-resolved one shows its resolution. Back returns to the list, which reloads. Opened from a list row with the
// row's approval, or from an approval link with its id alone (ForId); either way an approval the server does not know
// (404) returns to the list with a not-found notice instead of a blank page.
export class ApprovalDetailPageViewModel extends PageViewModel
{
    public static readonly NotFoundNotice = 'That approval was not found.'
    private static readonly Space = ' '
    // Every field the page shows: a load raises each, so the bindings show the fetched approval.
    private static readonly ShownFields: readonly string[] = ['ActionLabel', 'StatusLabel', 'MethodPathLabel', 'Preview', 'SubmittedLabel', 'ExpiresLabel', 'ResolvedByLabel', 'ResolvedAtLabel', 'ReasonLabel', 'IsResolved', 'HasReason']

    private approval: ApprovalDto | undefined
    private readonly backCommand: RelayCommand

    private constructor(host: ILedgerPageHost, public readonly ApprovalId: string, approval: ApprovalDto | undefined)
    {
        super(host)
        this.approval = approval
        this.backCommand = this.Command(() => this.GoBack())
    }

    // The detail of a row's approval: shown at once, re-fetched on load.
    public static Of(host: ILedgerPageHost, approval: ApprovalDto): ApprovalDetailPageViewModel
    {
        return new ApprovalDetailPageViewModel(host, approval.id, approval)
    }

    // A detail opened by id alone (an approval link): it shows nothing until its first load fetches the approval.
    public static ForId(host: ILedgerPageHost, id: string): ApprovalDetailPageViewModel
    {
        return new ApprovalDetailPageViewModel(host, id, undefined)
    }

    public get ActionLabel(): string
    {
        return this.approval?.action ?? PageViewModel.NoText
    }

    public get StatusLabel(): string
    {
        return this.approval?.status ?? PageViewModel.NoText
    }

    public get MethodPathLabel(): string
    {
        return this.approval === undefined ? PageViewModel.NoText : this.approval.method + ApprovalDetailPageViewModel.Space + this.approval.path
    }

    public get Preview(): string
    {
        return this.approval?.preview ?? PageViewModel.NoText
    }

    public get SubmittedLabel(): string
    {
        return this.approval === undefined ? PageViewModel.NoText : LedgerFormat.Timestamp(this.approval.submittedAt)
    }

    public get ExpiresLabel(): string
    {
        return this.approval === undefined ? PageViewModel.NoText : LedgerFormat.Timestamp(this.approval.expiresAt)
    }

    public get ResolvedByLabel(): string
    {
        return this.approval?.resolvedBy ?? PageViewModel.NoText
    }

    public get ResolvedAtLabel(): string
    {
        return LedgerFormat.Timestamp(this.approval?.resolvedAt ?? null)
    }

    public get ReasonLabel(): string
    {
        return this.approval?.reason ?? PageViewModel.NoText
    }

    public get IsResolved(): boolean
    {
        return this.approval?.resolvedBy !== undefined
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
        let latest: ApprovalDto
        try
        {
            latest = await this.Host.Client.Approval(this.ApprovalId)
        }
        catch (e)
        {
            if (e instanceof ApiError && e.Status === ApiError.NotFoundStatus)
            {
                if (generation === this.LoadGeneration)
                {
                    this.Host.Back(ApprovalDetailPageViewModel.NotFoundNotice)
                }
                return false
            }
            throw e
        }
        if (generation === this.LoadGeneration)
        {
            this.approval = latest
            for (const field of ApprovalDetailPageViewModel.ShownFields)
            {
                this.RaisePropertyChanged(field, undefined, undefined)
            }
        }
        return true
    }

    private async GoBack(): Promise<void>
    {
        this.Host.Back()
    }
}
