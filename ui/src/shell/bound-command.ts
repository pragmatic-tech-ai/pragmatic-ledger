import { CommandBase, type ICommand } from '@pragmatic-tech-ai/mural/runtime'

// A row's command: runs a page command with the row as its parameter, and
// relays the page command's CanExecuteChanged, so a button bound to the row
// re-asks when the page becomes idle (a row built while the page was busy
// would otherwise stay disabled). It listens to the page command only while
// something listens to it (the button, while it is on screen), so rows a
// reload discarded are not kept alive by the page command.
export class BoundCommand extends CommandBase
{
    private readonly relay = (): void => this.RaiseCanExecuteChanged()
    private relaying = false

    public constructor(private readonly inner: ICommand, private readonly parameter: unknown)
    {
        super()
    }

    public Execute(): void
    {
        this.inner.Execute(this.parameter)
    }

    public CanExecute(): boolean
    {
        return this.inner.CanExecute(this.parameter)
    }

    public override AddCanExecuteChangedListener(listener: () => void): void
    {
        super.AddCanExecuteChangedListener(listener)
        this.SyncRelay()
    }

    public override RemoveCanExecuteChangedListener(listener: () => void): void
    {
        super.RemoveCanExecuteChangedListener(listener)
        this.SyncRelay()
    }

    private SyncRelay(): void
    {
        const wanted = this._listenerCount() > 0
        if (wanted && !this.relaying)
        {
            this.inner.AddCanExecuteChangedListener(this.relay)
        }
        else if (!wanted && this.relaying)
        {
            this.inner.RemoveCanExecuteChangedListener(this.relay)
        }
        this.relaying = wanted
    }
}
