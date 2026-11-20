import { Observable, ObservableCollection, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import type { Plan } from '../../api/ledger-wire.js'
import { LedgerFormat } from '../../shell/ledger-format.js'
import { LedgerIdRule } from '../../shell/ledger-id-rule.js'
import type { ILedgerPageHost } from '../../shell/page-host.js'
import { PageViewModel } from '../../shell/page-view-model.js'
import { PlanLimitsText } from './plan-limits-text.js'

// One plan of the catalogue; Edit loads it into the editor.
export class PlanRowViewModel extends Observable
{
    private static readonly OfferedText = 'Offered'
    private static readonly NotOfferedText = 'Grant only'

    private readonly editCommand: RelayCommand

    public constructor(public readonly Plan: Plan, edit: (row: PlanRowViewModel) => void)
    {
        super()
        this.editCommand = new RelayCommand(() => edit(this))
    }

    public get PlanId(): string
    {
        return this.Plan.PlanId
    }

    public get Name(): string
    {
        return this.Plan.Name
    }

    public get Description(): string
    {
        return LedgerFormat.OrNone(this.Plan.Description)
    }

    public get LimitsText(): string
    {
        return LedgerFormat.LimitsInline(this.Plan.Limits)
    }

    public get PaddlePriceLabel(): string
    {
        return LedgerFormat.OrNone(this.Plan.PaddlePriceId)
    }

    public get OfferedLabel(): string
    {
        return this.Plan.Offered ? PlanRowViewModel.OfferedText : PlanRowViewModel.NotOfferedText
    }

    public get EditCommand(): RelayCommand
    {
        return this.editCommand
    }
}

// The plan catalogue, and the editor that creates a plan or updates the one
// with the same PlanId: PlanId, Name, Description, Limits (name=integer
// lines), an optional Paddle price id, and whether it is offered for purchase.
export class PlansPageViewModel extends PageViewModel
{
    private static readonly PlanIdProperty = 'PlanId'
    private static readonly PlanIdLabel = 'Plan id'
    private static readonly NameProperty = 'Name'
    private static readonly DescriptionProperty = 'Description'
    private static readonly LimitsProperty = 'Limits'
    private static readonly PaddlePriceIdProperty = 'PaddlePriceId'
    private static readonly OfferedProperty = 'Offered'
    private static readonly SavedNoticeProperty = 'SavedNotice'
    private static readonly IdAndNameRequired = 'Enter the plan id and name.'
    private static readonly SavedPrefix = 'Saved plan '

    private readonly rows = new ObservableCollection<PlanRowViewModel>()
    private readonly saveCommand: RelayCommand
    private readonly newCommand: RelayCommand
    private planId = PlansPageViewModel.NoText
    private name = PlansPageViewModel.NoText
    private description = PlansPageViewModel.NoText
    private limits = PlansPageViewModel.NoText
    private paddlePriceId = PlansPageViewModel.NoText
    private offered = false
    private savedNotice = PlansPageViewModel.NoText

    public constructor(host: ILedgerPageHost)
    {
        super(host)
        this.saveCommand = this.Command(() => this.Save())
        this.newCommand = new RelayCommand(() => this.Clear())
    }

    public get Rows(): ObservableCollection<PlanRowViewModel>
    {
        return this.rows
    }

    public get PlanId(): string
    {
        return this.planId
    }

    public set PlanId(next: string)
    {
        this.SetField(PlansPageViewModel.PlanIdProperty, this.planId, next, v => { this.planId = v })
    }

    // The rule a plan id follows, shown under the field.
    public get PlanIdHint(): string
    {
        return LedgerIdRule.Id.Hint
    }

    public get Name(): string
    {
        return this.name
    }

    public set Name(next: string)
    {
        this.SetField(PlansPageViewModel.NameProperty, this.name, next, v => { this.name = v })
    }

    public get Description(): string
    {
        return this.description
    }

    public set Description(next: string)
    {
        this.SetField(PlansPageViewModel.DescriptionProperty, this.description, next, v => { this.description = v })
    }

    // The limits as "name=integer" lines.
    public get Limits(): string
    {
        return this.limits
    }

    public set Limits(next: string)
    {
        this.SetField(PlansPageViewModel.LimitsProperty, this.limits, next, v => { this.limits = v })
    }

    public get PaddlePriceId(): string
    {
        return this.paddlePriceId
    }

    public set PaddlePriceId(next: string)
    {
        this.SetField(PlansPageViewModel.PaddlePriceIdProperty, this.paddlePriceId, next, v => { this.paddlePriceId = v })
    }

    public get Offered(): boolean
    {
        return this.offered
    }

    public set Offered(next: boolean)
    {
        this.SetField(PlansPageViewModel.OfferedProperty, this.offered, next, v => { this.offered = v })
    }

    // What the last save did; '' when none.
    public get SavedNotice(): string
    {
        return this.savedNotice
    }

    public get SaveCommand(): RelayCommand
    {
        return this.saveCommand
    }

    // Clears the editor for a new plan.
    public get NewCommand(): RelayCommand
    {
        return this.newCommand
    }

    // Loads `plan` into the editor.
    public Edit(plan: Plan): void
    {
        this.PlanId = plan.PlanId
        this.Name = plan.Name
        this.Description = plan.Description
        this.Limits = LedgerFormat.LimitsLines(plan.Limits)
        this.PaddlePriceId = plan.PaddlePriceId ?? PlansPageViewModel.NoText
        this.Offered = plan.Offered
        this.SetSavedNotice(PlansPageViewModel.NoText)
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const plans = await this.Host.Client.ListPlans()
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.rows.Batch(() =>
        {
            this.rows.Clear()
            plans.forEach(p => this.rows.Add(new PlanRowViewModel(p, r => this.Edit(r.Plan))))
        })
        return plans.length > 0
    }

    private async Save(): Promise<void>
    {
        this.SetSavedNotice(PlansPageViewModel.NoText)
        const name = this.name.trim()
        if (this.planId.trim().length === 0 || name.length === 0)
        {
            throw new Error(PlansPageViewModel.IdAndNameRequired)
        }
        const planId = LedgerIdRule.Id.Check(PlansPageViewModel.PlanIdLabel, this.planId)
        const price = this.paddlePriceId.trim()
        const saved = await this.Host.Client.SavePlan({
            PlanId: planId,
            Name: name,
            Description: this.description.trim(),
            Limits: PlanLimitsText.Parse(this.limits),
            PaddlePriceId: price.length === 0 ? null : price,
            Offered: this.offered,
        })
        this.Edit(saved)
        this.SetSavedNotice(PlansPageViewModel.SavedPrefix + saved.PlanId)
        await this.Refresh()
    }

    private Clear(): void
    {
        this.PlanId = PlansPageViewModel.NoText
        this.Name = PlansPageViewModel.NoText
        this.Description = PlansPageViewModel.NoText
        this.Limits = PlansPageViewModel.NoText
        this.PaddlePriceId = PlansPageViewModel.NoText
        this.Offered = false
        this.SetSavedNotice(PlansPageViewModel.NoText)
    }

    private SetSavedNotice(next: string): void
    {
        this.SetField(PlansPageViewModel.SavedNoticeProperty, this.savedNotice, next, v => { this.savedNotice = v })
    }
}
