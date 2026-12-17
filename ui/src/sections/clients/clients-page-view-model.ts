import { Observable, ObservableCollection, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { ClientKind, type ClientRow } from '../../api/ledger-wire.js'
import { LedgerFormat } from '../../shell/ledger-format.js'
import { LedgerLabels } from '../../shell/ledger-labels.js'
import { OptionViewModel } from '../../shell/option-view-model.js'
import type { ILedgerPageHost } from '../../shell/page-host.js'
import { PageViewModel } from '../../shell/page-view-model.js'
import { ClientDetailPageViewModel } from './client-detail-page-view-model.js'

// One row of the clients table; Open shows the client's detail.
export class ClientRowViewModel extends Observable
{
    private readonly openCommand: RelayCommand

    public constructor(private readonly row: ClientRow, open: (row: ClientRowViewModel) => void)
    {
        super()
        this.openCommand = new RelayCommand(() => open(this))
    }

    public get ClientId(): string
    {
        return this.row.ClientId
    }

    public get Name(): string
    {
        return this.row.Name
    }

    public get KindLabel(): string
    {
        return LedgerLabels.Kind(this.row.Kind)
    }

    public get TenantCountText(): string
    {
        return String(this.row.TenantCount)
    }

    // The client-wide tenants cap, or a dash when none is set.
    public get CapLabel(): string
    {
        return this.row.Cap === null ? LedgerFormat.None : String(this.row.Cap)
    }

    // The client account's state (active / suspended).
    public get StateLabel(): string
    {
        return LedgerLabels.Entitlement(this.row.EntitlementState)
    }

    public get CreatedLabel(): string
    {
        return LedgerFormat.Timestamp(this.row.CreatedAt)
    }

    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }
}

// The Clients list: every client of either kind, and "New client" (Kind + Name),
// which opens the created client's detail.
export class ClientsPageViewModel extends PageViewModel
{
    private static readonly NewNameProperty = 'NewName'
    private static readonly SelectedKindProperty = 'SelectedKind'
    private static readonly NameRequired = 'Enter the new client\'s name.'

    private readonly rows = new ObservableCollection<ClientRowViewModel>()
    private readonly kinds = new ObservableCollection<OptionViewModel<ClientKind>>()
    private readonly createCommand: RelayCommand
    private selectedKind: OptionViewModel<ClientKind> | undefined
    private newName = ClientsPageViewModel.NoText

    public constructor(host: ILedgerPageHost)
    {
        super(host)
        for (const kind of Object.values(ClientKind))
        {
            this.kinds.Add(new OptionViewModel(kind, LedgerLabels.Kind(kind)))
        }
        this.selectedKind = this.kinds.Get(0)
        this.createCommand = this.Command(() => this.Create())
    }

    public get Rows(): ObservableCollection<ClientRowViewModel>
    {
        return this.rows
    }

    public get Kinds(): ObservableCollection<OptionViewModel<ClientKind>>
    {
        return this.kinds
    }

    public get SelectedKind(): OptionViewModel<ClientKind> | undefined
    {
        return this.selectedKind
    }

    public set SelectedKind(next: OptionViewModel<ClientKind> | undefined)
    {
        this.SetField(ClientsPageViewModel.SelectedKindProperty, this.selectedKind, next, v => { this.selectedKind = v })
    }

    public get NewName(): string
    {
        return this.newName
    }

    public set NewName(next: string)
    {
        this.SetField(ClientsPageViewModel.NewNameProperty, this.newName, next, v => { this.newName = v })
    }

    public get CreateCommand(): RelayCommand
    {
        return this.createCommand
    }

    // Creates the client from Kind + Name and opens its detail.
    public async Create(): Promise<void>
    {
        const name = this.newName.trim()
        if (name.length === 0)
        {
            throw new Error(ClientsPageViewModel.NameRequired)
        }
        const kind = this.selectedKind?.Value ?? ClientKind.Organisation
        const created = await this.Host.Client.CreateClient({ Kind: kind, Name: name })
        this.NewName = ClientsPageViewModel.NoText
        this.Host.Present(new ClientDetailPageViewModel(this.Host, created.ClientId))
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const clients = await this.Host.Client.ListClients()
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.rows.Batch(() =>
        {
            this.rows.Clear()
            for (const row of clients)
            {
                this.rows.Add(new ClientRowViewModel(row, r => this.Host.Present(new ClientDetailPageViewModel(this.Host, r.ClientId))))
            }
        })
        return clients.length > 0
    }
}
