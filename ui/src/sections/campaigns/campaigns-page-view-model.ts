import { Observable, ObservableCollection, type ICommand, type RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import type { Campaign, InvitationCode, NewInvitationCodeRequest } from '../../api/ledger-wire.js'
import { BoundCommand } from '../../shell/bound-command.js'
import { LedgerFormat } from '../../shell/ledger-format.js'
import { LedgerIdRule } from '../../shell/ledger-id-rule.js'
import type { ILedgerPageHost } from '../../shell/page-host.js'
import { PageViewModel } from '../../shell/page-view-model.js'

// One invitation code of a campaign.
export class InvitationCodeRowViewModel extends Observable
{
    private static readonly UsesSeparator = ' / '
    private static readonly UnlimitedText = 'unlimited'

    public constructor(private readonly code: InvitationCode)
    {
        super()
    }

    public get Code(): string
    {
        return this.code.Code
    }

    // "3 / 10", or "3 / unlimited" without a cap.
    public get UsesText(): string
    {
        const cap = this.code.MaxUses === null ? InvitationCodeRowViewModel.UnlimitedText : String(this.code.MaxUses)
        return String(this.code.Uses) + InvitationCodeRowViewModel.UsesSeparator + cap
    }

    public get ExpiresLabel(): string
    {
        return LedgerFormat.Timestamp(this.code.ExpiresAt)
    }
}

// One campaign: its codes, and the form that adds a code (Code, optional max
// uses, optional expiry). AddCode asks the page, which reports failures.
export class CampaignViewModel extends Observable
{
    private static readonly CampaignProperty = 'Campaign'
    private static readonly HasCodesProperty = 'HasCodes'
    private static readonly HasNoCodesProperty = 'HasNoCodes'
    private static readonly NewCodeProperty = 'NewCode'
    private static readonly NewMaxUsesProperty = 'NewMaxUses'
    private static readonly NewExpiresAtProperty = 'NewExpiresAt'
    private static readonly NoText = ''

    private readonly codes = new ObservableCollection<InvitationCodeRowViewModel>()
    private readonly addCodeCommand: BoundCommand
    private campaign: Campaign
    private newCode = CampaignViewModel.NoText
    private newMaxUses = CampaignViewModel.NoText
    private newExpiresAt = CampaignViewModel.NoText

    public constructor(campaign: Campaign, addCode: ICommand)
    {
        super()
        this.campaign = campaign
        this.addCodeCommand = new BoundCommand(addCode, this)
        this.FillCodes()
    }

    public get Campaign(): Campaign
    {
        return this.campaign
    }

    public get CampaignId(): string
    {
        return this.campaign.CampaignId
    }

    public get Name(): string
    {
        return this.campaign.Name
    }

    public get CreatedLabel(): string
    {
        return LedgerFormat.Timestamp(this.campaign.CreatedAt)
    }

    public get Codes(): ObservableCollection<InvitationCodeRowViewModel>
    {
        return this.codes
    }

    public get HasCodes(): boolean
    {
        return this.codes.Count > 0
    }

    public get HasNoCodes(): boolean
    {
        return !this.HasCodes
    }

    public get NewCode(): string
    {
        return this.newCode
    }

    public set NewCode(next: string)
    {
        this.Set(CampaignViewModel.NewCodeProperty, this.newCode, next, v => { this.newCode = v })
    }

    // Blank: no cap.
    public get NewMaxUses(): string
    {
        return this.newMaxUses
    }

    public set NewMaxUses(next: string)
    {
        this.Set(CampaignViewModel.NewMaxUsesProperty, this.newMaxUses, next, v => { this.newMaxUses = v })
    }

    // Blank: never expires; otherwise a date or an ISO timestamp.
    public get NewExpiresAt(): string
    {
        return this.newExpiresAt
    }

    public set NewExpiresAt(next: string)
    {
        this.Set(CampaignViewModel.NewExpiresAtProperty, this.newExpiresAt, next, v => { this.newExpiresAt = v })
    }

    public get AddCodeCommand(): ICommand
    {
        return this.addCodeCommand
    }

    // The rule a code follows, shown under the add-code form.
    public get CodeHint(): string
    {
        return LedgerIdRule.InvitationCode.Hint
    }

    // Shows the updated campaign and clears the add-code form.
    public Update(campaign: Campaign): void
    {
        const old = this.campaign
        const hadCodes = this.HasCodes
        this.campaign = campaign
        this.FillCodes()
        this.RaisePropertyChanged(CampaignViewModel.CampaignProperty, old, campaign)
        this.RaisePropertyChanged(CampaignViewModel.HasCodesProperty, hadCodes, this.HasCodes)
        this.RaisePropertyChanged(CampaignViewModel.HasNoCodesProperty, !hadCodes, this.HasNoCodes)
        this.NewCode = CampaignViewModel.NoText
        this.NewMaxUses = CampaignViewModel.NoText
        this.NewExpiresAt = CampaignViewModel.NoText
    }

    private FillCodes(): void
    {
        this.codes.Batch(() =>
        {
            this.codes.Clear()
            this.campaign.Codes.forEach(c => this.codes.Add(new InvitationCodeRowViewModel(c)))
        })
    }

    private Set(name: string, old: string, next: string, assign: (value: string) => void): void
    {
        if (old === next)
        {
            return
        }
        assign(next)
        this.RaisePropertyChanged(name, old, next)
    }
}

// The campaigns with their invitation codes; create a campaign (id + name),
// and add a code to any campaign.
export class CampaignsPageViewModel extends PageViewModel
{
    private static readonly NewCampaignIdProperty = 'NewCampaignId'
    private static readonly NewCampaignNameProperty = 'NewCampaignName'
    private static readonly CampaignFieldsRequired = 'Enter the campaign id and name.'
    private static readonly CodeRequired = 'Enter the invitation code.'
    private static readonly CampaignIdLabel = 'Campaign id'
    private static readonly CodeLabel = 'Code'
    private static readonly BadMaxUses = 'Max uses must be a whole number of at least 1, or blank for no cap.'
    private static readonly BadExpiry = 'Expires at must be a date (e.g. 2026-12-31) or an ISO timestamp, or blank.'
    private static readonly WholeNumber = /^\d+$/

    private readonly campaigns = new ObservableCollection<CampaignViewModel>()
    private readonly createCommand: RelayCommand
    private readonly addCodeCommand: RelayCommand
    private newCampaignId = CampaignsPageViewModel.NoText
    private newCampaignName = CampaignsPageViewModel.NoText

    public constructor(host: ILedgerPageHost)
    {
        super(host)
        this.createCommand = this.Command(() => this.Create())
        this.addCodeCommand = this.Command(campaign => this.AddCode(campaign))
    }

    public get Campaigns(): ObservableCollection<CampaignViewModel>
    {
        return this.campaigns
    }

    public get NewCampaignId(): string
    {
        return this.newCampaignId
    }

    public set NewCampaignId(next: string)
    {
        this.SetField(CampaignsPageViewModel.NewCampaignIdProperty, this.newCampaignId, next, v => { this.newCampaignId = v })
    }

    public get NewCampaignName(): string
    {
        return this.newCampaignName
    }

    public set NewCampaignName(next: string)
    {
        this.SetField(CampaignsPageViewModel.NewCampaignNameProperty, this.newCampaignName, next, v => { this.newCampaignName = v })
    }

    public get CreateCommand(): RelayCommand
    {
        return this.createCommand
    }

    // The rule a campaign id follows, shown under the new-campaign form.
    public get CampaignIdHint(): string
    {
        return LedgerIdRule.Id.Hint
    }

    // The add-code command each campaign's form runs (its parameter is the CampaignViewModel).
    public get AddCodeCommand(): RelayCommand
    {
        return this.addCodeCommand
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const campaigns = await this.Host.Client.ListCampaigns()
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.campaigns.Batch(() =>
        {
            this.campaigns.Clear()
            campaigns.forEach(c => this.campaigns.Add(new CampaignViewModel(c, this.addCodeCommand)))
        })
        return campaigns.length > 0
    }

    private async Create(): Promise<void>
    {
        const name = this.newCampaignName.trim()
        if (this.newCampaignId.trim().length === 0 || name.length === 0)
        {
            throw new Error(CampaignsPageViewModel.CampaignFieldsRequired)
        }
        const id = LedgerIdRule.Id.Check(CampaignsPageViewModel.CampaignIdLabel, this.newCampaignId)
        await this.Host.Client.CreateCampaign({ CampaignId: id, Name: name })
        this.NewCampaignId = CampaignsPageViewModel.NoText
        this.NewCampaignName = CampaignsPageViewModel.NoText
        await this.Refresh()
    }

    private async AddCode(target: unknown): Promise<void>
    {
        if (!(target instanceof CampaignViewModel))
        {
            return
        }
        const updated = await this.Host.Client.AddInvitationCode(target.CampaignId, CampaignsPageViewModel.CodeRequest(target))
        target.Update(updated)
    }

    private static CodeRequest(campaign: CampaignViewModel): NewInvitationCodeRequest
    {
        if (campaign.NewCode.trim().length === 0)
        {
            throw new Error(CampaignsPageViewModel.CodeRequired)
        }
        const code = LedgerIdRule.InvitationCode.Check(CampaignsPageViewModel.CodeLabel, campaign.NewCode)
        return { Code: code, MaxUses: CampaignsPageViewModel.MaxUses(campaign.NewMaxUses), ExpiresAt: CampaignsPageViewModel.Expiry(campaign.NewExpiresAt) }
    }

    private static MaxUses(text: string): number | null
    {
        const trimmed = text.trim()
        if (trimmed.length === 0)
        {
            return null
        }
        const value = CampaignsPageViewModel.WholeNumber.test(trimmed) ? Number.parseInt(trimmed, 10) : Number.NaN
        if (!Number.isSafeInteger(value) || value < 1)
        {
            throw new Error(CampaignsPageViewModel.BadMaxUses)
        }
        return value
    }

    private static Expiry(text: string): string | null
    {
        const trimmed = text.trim()
        if (trimmed.length === 0)
        {
            return null
        }
        const at = new Date(trimmed)
        if (Number.isNaN(at.getTime()))
        {
            throw new Error(CampaignsPageViewModel.BadExpiry)
        }
        return at.toISOString()
    }
}
