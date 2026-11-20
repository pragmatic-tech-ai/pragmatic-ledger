import { Observable, ObservableCollection, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import type { PersonRow } from '../../api/ledger-wire.js'
import type { ILedgerPageHost } from '../../shell/page-host.js'
import { PageViewModel } from '../../shell/page-view-model.js'
import { ClientDetailPageViewModel } from '../clients/client-detail-page-view-model.js'

// One person; Open shows the client they belong to.
export class PeopleRowViewModel extends Observable
{
    private readonly openCommand: RelayCommand

    public constructor(public readonly Row: PersonRow, open: (row: PeopleRowViewModel) => void)
    {
        super()
        this.openCommand = new RelayCommand(() => open(this))
    }

    public get Name(): string
    {
        return this.Row.Name
    }

    public get Email(): string
    {
        return this.Row.Email
    }

    public get Role(): string
    {
        return this.Row.Role
    }

    public get ClientName(): string
    {
        return this.Row.ClientName
    }

    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }
}

// Every person across every client.
export class PeoplePageViewModel extends PageViewModel
{
    private readonly rows = new ObservableCollection<PeopleRowViewModel>()

    public constructor(host: ILedgerPageHost)
    {
        super(host)
    }

    public get Rows(): ObservableCollection<PeopleRowViewModel>
    {
        return this.rows
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const people = await this.Host.Client.ListPeople()
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.rows.Batch(() =>
        {
            this.rows.Clear()
            for (const row of people)
            {
                this.rows.Add(new PeopleRowViewModel(row, r => this.Host.Present(new ClientDetailPageViewModel(this.Host, r.Row.ClientId))))
            }
        })
        return people.length > 0
    }
}
