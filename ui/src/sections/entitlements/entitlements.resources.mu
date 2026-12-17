// entitlements.resources.mu - the Entitlements section: every client's
// entitlement, with whether its latest statement reached the platform admin
// console. The client name opens the client's detail.

import EntitlementsPageViewModel from "./entitlements-page-view-model.js"
import EntitlementRowViewModel from "./entitlements-page-view-model.js"

resources EntitlementsResources {
    DataTemplate [ DataType = EntitlementsPageViewModel ] {
        ScrollViewer [ HorizontalScrollEnabled = false ] {
            StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
                TextBlock [ Text = "Entitlements", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "What each client may use, and whether the platform has been told.", Style = @Body,
                            Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,4,0,16) ]

                TextBlock [ Text = "Loading entitlements...", Foreground = @Fg2, Visibility = $IsLoading << ToVisibility ]
                TextBlock [ Text = "No entitlements yet.", Foreground = @Fg2, Visibility = $IsEmpty << ToVisibility ]
                TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

                StackPanel [ Orientation = Vertical, Visibility = $IsPopulated << ToVisibility ] {
                    Grid [ Style = @LedgerColumns ] {
                        ColumnDefinitions {
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                        }
                        TextBlock [ Grid.Column = 0, Text = "Client", Style = @LedgerLinkHeader ]
                        TextBlock [ Grid.Column = 1, Text = "Tenant", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 2, Text = "Plan", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 3, Text = "State", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 4, Text = "Version", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 5, Text = "Delivered", Style = @LedgerHeader ]
                    }
                    ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $Rows, ItemTemplate = @EntitlementRowTemplate ]
                }
            }
        }
    }

    DataTemplate x:key="EntitlementRowTemplate" [ DataType = EntitlementRowViewModel ] {
        Grid [ Style = @LedgerColumns ] {
            ColumnDefinitions {
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
            }
            Button [ Grid.Column = 0, Variant = Ghost, Command = $OpenCommand, HorizontalAlignment = Left ] {
                TextBlock [ Text = $ClientName, Style = @UiLabel ]
            }
            TextBlock [ Grid.Column = 1, Text = $TenantId, Style = @Code, Foreground = @Fg1, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 2, Text = $PlanId, Foreground = @Fg1, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 3, Text = $StateLabel, Foreground = @Fg1, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 4, Text = $VersionText, Foreground = @Fg1, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 5, Text = $DeliveredLabel, Foreground = @Fg1, VerticalAlignment = Center ]
        }
    }
}
