import { ObservableCollection, ServiceBase, ServiceKey, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import type { AppSession, DeepLink } from '@pragmatic-tech-ai/pragmatic-app-shell'
import type { LedgerApiClient } from '../api/ledger-api-client.js'
import { LedgerShellConfig } from '../boot/ledger-shell-config.js'
import { ApprovalDetailPageViewModel } from '../sections/approvals/approval-detail-page-view-model.js'
import { LedgerSection } from './ledger-section.js'
import { LedgerSectionCatalog } from './ledger-section-catalog.js'
import type { ILedgerPageHost } from './page-host.js'
import type { PageViewModel } from './page-view-model.js'
import { DocumentVisibility, type IPageVisibility } from './page-visibility.js'
import { PendingApprovalsBadgeViewModel } from './pending-approvals-badge-view-model.js'
import { IntervalPoll, type PollStart } from './poll.js'
import { SectionItemViewModel } from './section-item-view-model.js'

// The staff shell: the left navigation's sections and the content region's
// page. Each section owns a small page stack (a list, then a detail opened
// from it); selecting a section starts its stack afresh from a newly loaded
// root page. The content region's ContentControl binds Current and renders it
// through the sections' implicit DataTemplates. Registered at the app root;
// the boot calls Start with the signed-in client before the shell mounts.
// For a resolver (the staff role, who may approve agent requests) it also
// runs the header's pending agent-approval badge and opens an approval link
// (`?approval=<id>`) on that approval's detail; a session without the role
// gets neither. Disposing the shell (the app discarded) stops the badge.
export class LedgerShellService extends ServiceBase implements ILedgerPageHost
{
    public static readonly Key = new ServiceKey<LedgerShellService>('LedgerShellService')

    private static readonly CurrentProperty = 'Current'
    private static readonly NotStarted = 'LedgerShellService: Start has not run'
    private static readonly NoNotice = ''

    private readonly sections = new ObservableCollection<SectionItemViewModel>()
    private readonly pages: PageViewModel[] = []
    private readonly badge: PendingApprovalsBadgeViewModel
    private client: LedgerApiClient | undefined

    public constructor(provider: IServiceProvider, poll: PollStart = IntervalPoll.Every(PendingApprovalsBadgeViewModel.PollIntervalMs), visibility: IPageVisibility = new DocumentVisibility())
    {
        super(provider)
        this.badge = new PendingApprovalsBadgeViewModel(() => { void this.Select(LedgerSection.Approvals) }, poll, visibility)
        for (const section of LedgerSectionCatalog.Order)
        {
            this.sections.Add(new SectionItemViewModel(section, LedgerSectionCatalog.Label(section), item => this.Select(item.Section)))
        }
    }

    public get Sections(): ObservableCollection<SectionItemViewModel>
    {
        return this.sections
    }

    // The page on screen; undefined before Start.
    public get Current(): PageViewModel | undefined
    {
        return this.pages.length > 0 ? this.pages[this.pages.length - 1] : undefined
    }

    // The active section; undefined before Start.
    public get ActiveSection(): LedgerSection | undefined
    {
        return this.sections.ToArray().find(s => s.IsSelected)?.Section
    }

    public get Client(): LedgerApiClient
    {
        if (this.client === undefined)
        {
            throw new Error(LedgerShellService.NotStarted)
        }
        return this.client
    }

    // The header's pending agent-approval badge; it stays hidden unless a resolver's shell started it.
    public get PendingApprovals(): PendingApprovalsBadgeViewModel
    {
        return this.badge
    }

    // Binds the signed-in client and opens the first section, resolving once its page has loaded. A resolver's
    // session starts the badge, and its approval link (`deepLink`) opens that approval's detail over the Approvals
    // list instead; without the role the link is ignored.
    public async Start(client: LedgerApiClient, session?: AppSession, deepLink?: DeepLink): Promise<void>
    {
        this.client = client
        const resolver = session?.HasAppRole(LedgerShellConfig.ResolverRole) === true
        if (resolver)
        {
            void this.badge.Start(client)
        }
        if (resolver && deepLink !== undefined)
        {
            await this.Select(LedgerSection.Approvals)
            this.Present(ApprovalDetailPageViewModel.ForId(this, deepLink.ApprovalId))
            return
        }
        await this.Select(LedgerSection.Clients)
    }

    // Makes `section` active with a fresh root page; resolves once it has loaded.
    public Select(section: LedgerSection): Promise<void>
    {
        for (const item of this.sections)
        {
            item.IsSelected = item.Section === section
        }
        const old = this.Current
        const root = LedgerSectionCatalog.CreateRoot(section, this)
        for (const page of this.pages)
        {
            page.Deactivate()
        }
        this.pages.length = 0
        this.pages.push(root)
        this.RaisePropertyChanged(LedgerShellService.CurrentProperty, old, root)
        return root.Refresh()
    }

    // Opens `page` over the current one and loads it.
    public Present(page: PageViewModel): void
    {
        const old = this.Current
        this.pages.push(page)
        this.RaisePropertyChanged(LedgerShellService.CurrentProperty, old, page)
        void page.Refresh()
    }

    // Returns to the previous page and reloads it (the detail may have changed it), showing `notice` there; without one
    // any earlier notice is cleared (it was about an earlier detail).
    public Back(notice?: string): void
    {
        if (this.pages.length < 2)
        {
            return
        }
        const old = this.pages.pop()
        old?.Deactivate()
        const current = this.Current
        current?.ShowNotice(notice ?? LedgerShellService.NoNotice)
        this.RaisePropertyChanged(LedgerShellService.CurrentProperty, old, current)
        void current?.Refresh()
    }

    public override dispose(): void
    {
        this.badge.Stop()
        for (const page of this.pages)
        {
            page.Deactivate()
        }
        super.dispose()
    }
}
