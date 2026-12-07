import { Observable, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import type { ILedgerPageHost } from './page-host.js'

// The four states every page presents.
export enum PageState
{
    Loading = 'loading',
    Empty = 'empty',
    Populated = 'populated',
    Error = 'error',
}

// Base of every page the shell's content region presents. Refresh() runs
// LoadCore() through the state machine: Loading -> Populated | Empty, or Error
// with its message (a newer Refresh discards an older one's result). Commands
// run through Mutation(): one at a time per page, a failure is reported in
// CommandErrorText and leaves the page's content as it was. A 401 needs no
// handling here: the client raises it and the session service returns to
// sign-in.
export abstract class PageViewModel extends Observable
{
    private static readonly StateProperty = 'State'
    private static readonly ErrorTextProperty = 'ErrorText'
    private static readonly CommandErrorTextProperty = 'CommandErrorText'
    private static readonly NoticeTextProperty = 'NoticeText'
    private static readonly HasNoticeProperty = 'HasNotice'
    private static readonly IsLoadingProperty = 'IsLoading'
    private static readonly IsEmptyProperty = 'IsEmpty'
    private static readonly IsPopulatedProperty = 'IsPopulated'
    private static readonly IsErrorProperty = 'IsError'
    private static readonly IsBusyProperty = 'IsBusy'
    protected static readonly NoText = ''

    private state = PageState.Loading
    private errorText = PageViewModel.NoText
    private commandErrorText = PageViewModel.NoText
    private noticeText = PageViewModel.NoText
    private generation = 0
    private busy = false
    private readonly commands: RelayCommand[] = []

    protected constructor(protected readonly Host: ILedgerPageHost)
    {
        super()
    }

    public get State(): PageState
    {
        return this.state
    }

    public get IsLoading(): boolean
    {
        return this.state === PageState.Loading
    }

    public get IsEmpty(): boolean
    {
        return this.state === PageState.Empty
    }

    public get IsPopulated(): boolean
    {
        return this.state === PageState.Populated
    }

    public get IsError(): boolean
    {
        return this.state === PageState.Error
    }

    // Why the last load failed; '' when none.
    public get ErrorText(): string
    {
        return this.errorText
    }

    // Why the last command failed; '' when none.
    public get CommandErrorText(): string
    {
        return this.commandErrorText
    }

    // A notice the shell handed this page (e.g. why an approval link opened the list instead of a detail); '' when none.
    // It stays until the page leaves the content stack.
    public get NoticeText(): string
    {
        return this.noticeText
    }

    public get HasNotice(): boolean
    {
        return this.noticeText.length > 0
    }

    // Shows `text` as the page's notice.
    public ShowNotice(text: string): void
    {
        const old = this.noticeText
        if (old === text)
        {
            return
        }
        const had = this.HasNotice
        this.noticeText = text
        this.RaisePropertyChanged(PageViewModel.NoticeTextProperty, old, text)
        if (had !== this.HasNotice)
        {
            this.RaisePropertyChanged(PageViewModel.HasNoticeProperty, had, this.HasNotice)
        }
    }

    // A command is running.
    public get IsBusy(): boolean
    {
        return this.busy
    }

    // Loads the page. A Populated page reloads quietly (its content stays until the load lands).
    public async Refresh(): Promise<void>
    {
        const generation = ++this.generation
        this.SetErrorText(PageViewModel.NoText)
        if (this.state !== PageState.Populated)
        {
            this.SetState(PageState.Loading)
        }
        try
        {
            const hasContent = await this.LoadCore()
            if (generation === this.generation)
            {
                this.SetState(hasContent ? PageState.Populated : PageState.Empty)
            }
        }
        catch (e)
        {
            if (generation === this.generation)
            {
                this.SetErrorText(PageViewModel.MessageOf(e))
                this.SetState(PageState.Error)
            }
        }
    }

    // Loads the page's data; true when there is content to show.
    protected abstract LoadCore(): Promise<boolean>

    // Called by the shell when this page leaves the content stack (replaced by another section's root, or popped off a
    // detail). A page that holds a timer or a subscription releases it here. Default: nothing.
    public Deactivate(): void
    {
    }

    // The generation of the latest Refresh; a LoadCore compares it after an await.
    protected get LoadGeneration(): number
    {
        return this.generation
    }

    // Sets an observable field and raises its change.
    protected SetField<T>(name: string, old: T, next: T, assign: (value: T) => void): void
    {
        if (old === next)
        {
            return
        }
        assign(next)
        this.RaisePropertyChanged(name, old, next)
    }

    // A command whose body runs through Mutation; disabled while any of this page's commands runs.
    protected Command(run: (parameter?: unknown) => Promise<void>): RelayCommand
    {
        const command = new RelayCommand(parameter =>
        {
            void this.Mutation(() => run(parameter))
        }, () => !this.busy)
        this.commands.push(command)
        return command
    }

    // Runs a mutation: a no-op while another runs; a failure sets CommandErrorText.
    protected async Mutation(run: () => Promise<void>): Promise<void>
    {
        if (this.busy)
        {
            return
        }
        this.SetCommandErrorText(PageViewModel.NoText)
        this.SetBusy(true)
        try
        {
            await run()
        }
        catch (e)
        {
            this.SetCommandErrorText(PageViewModel.MessageOf(e))
        }
        finally
        {
            this.SetBusy(false)
        }
    }

    private static MessageOf(e: unknown): string
    {
        return e instanceof Error ? e.message : String(e)
    }

    private SetBusy(next: boolean): void
    {
        this.SetField(PageViewModel.IsBusyProperty, this.busy, next, v => { this.busy = v })
        for (const command of this.commands)
        {
            command.RaiseCanExecuteChanged()
        }
    }

    private SetState(next: PageState): void
    {
        const old = this.state
        if (old === next)
        {
            return
        }
        const was = [this.IsLoading, this.IsEmpty, this.IsPopulated, this.IsError]
        this.state = next
        this.RaisePropertyChanged(PageViewModel.StateProperty, old, next)
        this.RaisePropertyChanged(PageViewModel.IsLoadingProperty, was[0], this.IsLoading)
        this.RaisePropertyChanged(PageViewModel.IsEmptyProperty, was[1], this.IsEmpty)
        this.RaisePropertyChanged(PageViewModel.IsPopulatedProperty, was[2], this.IsPopulated)
        this.RaisePropertyChanged(PageViewModel.IsErrorProperty, was[3], this.IsError)
    }

    private SetErrorText(next: string): void
    {
        this.SetField(PageViewModel.ErrorTextProperty, this.errorText, next, v => { this.errorText = v })
    }

    private SetCommandErrorText(next: string): void
    {
        this.SetField(PageViewModel.CommandErrorTextProperty, this.commandErrorText, next, v => { this.commandErrorText = v })
    }
}
