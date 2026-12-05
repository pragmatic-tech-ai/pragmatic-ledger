import { ApprovalsPageViewModel } from '../sections/approvals/approvals-page-view-model.js'
import { AuditPageViewModel } from '../sections/audit/audit-page-view-model.js'
import { AutomationPageViewModel } from '../sections/automation/automation-page-view-model.js'
import { CampaignsPageViewModel } from '../sections/campaigns/campaigns-page-view-model.js'
import { ClientsPageViewModel } from '../sections/clients/clients-page-view-model.js'
import { EntitlementsPageViewModel } from '../sections/entitlements/entitlements-page-view-model.js'
import { PeoplePageViewModel } from '../sections/people/people-page-view-model.js'
import { PlansPageViewModel } from '../sections/plans/plans-page-view-model.js'
import { LedgerSection } from './ledger-section.js'
import type { ILedgerPageHost } from './page-host.js'
import type { PageViewModel } from './page-view-model.js'

// Each section's navigation label and root page.
export class LedgerSectionCatalog
{
    private static readonly ClientsLabel = 'Clients'
    private static readonly PeopleLabel = 'People'
    private static readonly PlansLabel = 'Plans'
    private static readonly EntitlementsLabel = 'Entitlements'
    private static readonly CampaignsLabel = 'Campaigns'
    private static readonly ApprovalsLabel = 'Approvals'
    private static readonly AutomationLabel = 'Automation'
    private static readonly AuditLabel = 'Audit'

    public static readonly Order: readonly LedgerSection[] = [
        LedgerSection.Clients,
        LedgerSection.People,
        LedgerSection.Plans,
        LedgerSection.Entitlements,
        LedgerSection.Campaigns,
        LedgerSection.Approvals,
        LedgerSection.Automation,
        LedgerSection.Audit,
    ]

    public static Label(section: LedgerSection): string
    {
        switch (section)
        {
            case LedgerSection.Clients: return LedgerSectionCatalog.ClientsLabel
            case LedgerSection.People: return LedgerSectionCatalog.PeopleLabel
            case LedgerSection.Plans: return LedgerSectionCatalog.PlansLabel
            case LedgerSection.Entitlements: return LedgerSectionCatalog.EntitlementsLabel
            case LedgerSection.Campaigns: return LedgerSectionCatalog.CampaignsLabel
            case LedgerSection.Approvals: return LedgerSectionCatalog.ApprovalsLabel
            case LedgerSection.Automation: return LedgerSectionCatalog.AutomationLabel
            case LedgerSection.Audit: return LedgerSectionCatalog.AuditLabel
        }
    }

    public static CreateRoot(section: LedgerSection, host: ILedgerPageHost): PageViewModel
    {
        switch (section)
        {
            case LedgerSection.Clients: return new ClientsPageViewModel(host)
            case LedgerSection.People: return new PeoplePageViewModel(host)
            case LedgerSection.Plans: return new PlansPageViewModel(host)
            case LedgerSection.Entitlements: return new EntitlementsPageViewModel(host)
            case LedgerSection.Campaigns: return new CampaignsPageViewModel(host)
            case LedgerSection.Approvals: return new ApprovalsPageViewModel(host)
            case LedgerSection.Automation: return new AutomationPageViewModel(host)
            case LedgerSection.Audit: return new AuditPageViewModel(host)
        }
    }
}
