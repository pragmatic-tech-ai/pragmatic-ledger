import { Observable, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import type { LedgerSection } from './ledger-section.js'

// One entry of the left navigation: its label, whether it is the active
// section, and the command that makes it active.
export class SectionItemViewModel extends Observable
{
    private static readonly IsSelectedProperty = 'IsSelected'

    private selected = false
    private readonly selectCommand: RelayCommand

    public constructor(public readonly Section: LedgerSection, private readonly label: string, select: (item: SectionItemViewModel) => void)
    {
        super()
        this.selectCommand = new RelayCommand(() => select(this))
    }

    public get Label(): string
    {
        return this.label
    }

    public get IsSelected(): boolean
    {
        return this.selected
    }

    public set IsSelected(next: boolean)
    {
        const old = this.selected
        if (old === next)
        {
            return
        }
        this.selected = next
        this.RaisePropertyChanged(SectionItemViewModel.IsSelectedProperty, old, next)
    }

    public get SelectCommand(): RelayCommand
    {
        return this.selectCommand
    }
}
