import { ObservableCollection, ServiceBase, ServiceKey, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import type { LedgerApiClient } from '../api/ledger-api-client.js'
import { LedgerSection } from './ledger-section.js'
import { LedgerSectionCatalog } from './ledger-section-catalog.js'
import type { ILedgerPageHost } from './page-host.js'
import type { PageViewModel } from './page-view-model.js'
import { SectionItemViewModel } from './section-item-view-model.js'

// The staff shell: the left navigation's sections and the content region's
// page. Each section owns a small page stack (a list, then a detail opened
// from it); selecting a section starts its stack afresh from a newly loaded
// root page. The content region's ContentControl binds Current and renders it
// through the sections' implicit DataTemplates. Registered at the app root;
// the boot calls Start with the signed-in client before the shell mounts.
export class LedgerShellService extends ServiceBase implements ILedgerPageHost
{
    public static readonly Key = new ServiceKey<LedgerShellService>('LedgerShellService')

    private static readonly CurrentProperty = 'Current'
    private static readonly NotStarted = 'LedgerShellService: Start has not run'

    private readonly sections = new ObservableCollection<SectionItemViewModel>()
    private readonly pages: PageViewModel[] = []
    private client: LedgerApiClient | undefined

    public constructor(provider: IServiceProvider)
    {
        super(provider)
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

    // Binds the signed-in client and opens the first section; resolves once its page has loaded.
    public Start(client: LedgerApiClient): Promise<void>
    {
        this.client = client
        return this.Select(LedgerSection.Clients)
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

    // Returns to the previous page and reloads it (the detail may have changed it).
    public Back(): void
    {
        if (this.pages.length < 2)
        {
            return
        }
        const old = this.pages.pop()
        old?.Deactivate()
        const current = this.Current
        this.RaisePropertyChanged(LedgerShellService.CurrentProperty, old, current)
        void current?.Refresh()
    }
}
