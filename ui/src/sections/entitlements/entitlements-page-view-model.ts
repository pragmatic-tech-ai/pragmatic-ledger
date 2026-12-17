import { Observable, ObservableCollection, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import type { EntitlementRow } from '../../api/ledger-wire.js'
import { LedgerFormat } from '../../shell/ledger-format.js'
import { LedgerLabels } from '../../shell/ledger-labels.js'
import type { ILedgerPageHost } from '../../shell/page-host.js'
import { PageViewModel } from '../../shell/page-view-model.js'
import { ClientDetailPageViewModel } from '../clients/client-detail-page-view-model.js'

// One client's entitlement; Open shows the client.
export class EntitlementRowViewModel extends Observable
{
    private readonly openCommand: RelayCommand

    public constructor(public readonly Row: EntitlementRow, open: (row: EntitlementRowViewModel) => void)
    {
        super()
        this.openCommand = new RelayCommand(() => open(this))
    }

    public get ClientName(): string
    {
        return this.Row.ClientName
    }

    public get ClientId(): string
    {
        return this.Row.ClientId
    }

    public get TenantId(): string
    {
        return this.Row.TenantId
    }

    public get PlanId(): string
    {
        return this.Row.PlanId
    }

    public get StateLabel(): string
    {
        return LedgerLabels.Entitlement(this.Row.State)
    }

    public get VersionText(): string
    {
        return String(this.Row.Version)
    }

    // Whether the latest statement reached the platform admin console.
    public get DeliveredLabel(): string
    {
        return LedgerFormat.YesNo(this.Row.Delivered)
    }

    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }
}

// Every client's entitlement, with whether its latest statement was delivered.
export class EntitlementsPageViewModel extends PageViewModel
{
    private readonly rows = new ObservableCollection<EntitlementRowViewModel>()

    public constructor(host: ILedgerPageHost)
    {
        super(host)
    }

    public get Rows(): ObservableCollection<EntitlementRowViewModel>
    {
        return this.rows
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const entitlements = await this.Host.Client.ListEntitlements()
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.rows.Batch(() =>
        {
            this.rows.Clear()
            for (const row of entitlements)
            {
                this.rows.Add(new EntitlementRowViewModel(row, r => this.Host.Present(new ClientDetailPageViewModel(this.Host, r.ClientId))))
            }
        })
        return entitlements.length > 0
    }
}
