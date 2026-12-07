// app.mu - the ledger's staff shell.
//
// A header (the shell's AppSessionService template from AppShellResources:
// product name, the signed-in email, Log out, and the pending agent-approval
// badge beside it), a left navigation of sections,
// and a content region presenting LedgerShellService.Current, the active
// section's page, through the sections' implicit DataTemplates. LedgerBoot
// imports this only when there is a session; it initializes
// AppSessionService and starts LedgerShellService before mounting.

import Pragmatic from "@pragmatic-tech-ai/mural/resources/pragmatic"
import PragmaticDark from "@pragmatic-tech-ai/mural/resources/pragmatic"
import AppShellResources from "@pragmatic-tech-ai/pragmatic-app-shell"
import AppSessionService from "@pragmatic-tech-ai/pragmatic-app-shell"
import LedgerShellService from "./shell/ledger-shell-service.js"
import LedgerShellResources from "./shell/ledger-shell.resources.mu.js"
import ClientsResources from "./sections/clients/clients.resources.mu.js"
import PeopleResources from "./sections/people/people.resources.mu.js"
import PlansResources from "./sections/plans/plans.resources.mu.js"
import EntitlementsResources from "./sections/entitlements/entitlements.resources.mu.js"
import CampaignsResources from "./sections/campaigns/campaigns.resources.mu.js"
import ApprovalsResources from "./sections/approvals/approvals.resources.mu.js"
import AutomationResources from "./sections/automation/automation.resources.mu.js"
import AuditResources from "./sections/audit/audit.resources.mu.js"

Application [ Theme = Pragmatic, Scheme = PragmaticDark ] {
    .services: {
        // The signed-in session: header facts, Log out, expiry on 401.
        AppSessionService

        // The navigation and the content region's page stack.
        LedgerShellService
    }

    resources: {
        merge AppShellResources
        merge LedgerShellResources
        merge ClientsResources
        merge PeopleResources
        merge PlansResources
        merge EntitlementsResources
        merge CampaignsResources
        merge ApprovalsResources
        merge AutomationResources
        merge AuditResources

        DockPanel x:root [ DataContext = $service(LedgerShellService) ] {
            // The header: the session's bar, and beside it (a resolver's shell only)
            // the agent approvals waiting for staff, hidden at none; its click
            // brings Approvals forward.
            DockPanel [ DockPanel.Dock = Top ] {
                Border [ DockPanel.Dock = Right, DataContext = $PendingApprovals, Fill = @Bg0, Stroke = Pen [ Brush = @Border ],
                         Padding = (16,8,16,8), Visibility = $IsVisible << ToVisibility ] {
                    Button [ Variant = Secondary, Command = $OpenCommand ] {
                        TextBlock [ Text = $Text ]
                    }
                }
                ContentControl [ Content = $service(AppSessionService) ]
            }
            Border [ DockPanel.Dock = Left, Fill = @Bg0, Stroke = Pen [ Brush = @Border ], Padding = (8,12,8,12) ] {
                ListBox [ Style = @LedgerTableList, ItemsSource = $Sections, ItemTemplate = @LedgerSectionItemTemplate ]
            }
            Border [ Fill = @Bg1 ] {
                ContentControl [ Content = $Current ]
            }
        }
    }
}
