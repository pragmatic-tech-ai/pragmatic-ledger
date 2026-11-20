import { Observable, ObservableCollection } from '@pragmatic-tech-ai/mural/runtime'
import type { AuditEntry } from '../../api/ledger-wire.js'
import { LedgerFormat } from '../../shell/ledger-format.js'
import type { ILedgerPageHost } from '../../shell/page-host.js'
import { PageViewModel } from '../../shell/page-view-model.js'

// One audit entry.
export class AuditRowViewModel extends Observable
{
    public constructor(private readonly entry: AuditEntry)
    {
        super()
    }

    public get AtLabel(): string
    {
        return LedgerFormat.Timestamp(this.entry.At)
    }

    public get Actor(): string
    {
        return this.entry.Actor
    }

    public get Action(): string
    {
        return this.entry.Action
    }

    public get Target(): string
    {
        return this.entry.Target
    }

    public get Status(): string
    {
        return this.entry.Status
    }

    public get NoteLabel(): string
    {
        return LedgerFormat.OrNone(this.entry.Note)
    }
}

// The ledger's recent audit entries, as the server orders them.
export class AuditPageViewModel extends PageViewModel
{
    private readonly rows = new ObservableCollection<AuditRowViewModel>()

    public constructor(host: ILedgerPageHost)
    {
        super(host)
    }

    public get Rows(): ObservableCollection<AuditRowViewModel>
    {
        return this.rows
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const entries = await this.Host.Client.ListAudit()
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.rows.Batch(() =>
        {
            this.rows.Clear()
            entries.forEach(e => this.rows.Add(new AuditRowViewModel(e)))
        })
        return entries.length > 0
    }
}
