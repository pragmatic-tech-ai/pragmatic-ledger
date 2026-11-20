// audit.resources.mu - the Audit section: the ledger's recent audit entries.

import AuditPageViewModel from "./audit-page-view-model.js"
import AuditRowViewModel from "./audit-page-view-model.js"

resources AuditResources {
    DataTemplate [ DataType = AuditPageViewModel ] {
        ScrollViewer [ HorizontalScrollEnabled = false ] {
            StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
                TextBlock [ Text = "Audit", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "Recent changes to the ledger, newest first.", Style = @Body, Foreground = @Fg2, Margin = (0,4,0,16) ]

                TextBlock [ Text = "Loading the audit log...", Foreground = @Fg2, Visibility = $IsLoading << ToVisibility ]
                TextBlock [ Text = "No audit entries yet.", Foreground = @Fg2, Visibility = $IsEmpty << ToVisibility ]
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
                        TextBlock [ Grid.Column = 0, Text = "At", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 1, Text = "Actor", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 2, Text = "Action", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 3, Text = "Target", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 4, Text = "Status", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 5, Text = "Note", Style = @LedgerHeader ]
                    }
                    ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $Rows, ItemTemplate = @AuditRowTemplate ]
                }
            }
        }
    }

    DataTemplate x:key="AuditRowTemplate" [ DataType = AuditRowViewModel ] {
        Grid [ Style = @LedgerColumns ] {
            ColumnDefinitions {
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
            }
            TextBlock [ Grid.Column = 0, Text = $AtLabel, Foreground = @Fg2 ]
            TextBlock [ Grid.Column = 1, Text = $Actor, Foreground = @Fg0 ]
            TextBlock [ Grid.Column = 2, Text = $Action, Foreground = @Fg1 ]
            TextBlock [ Grid.Column = 3, Text = $Target, Style = @Code, Foreground = @Fg1 ]
            TextBlock [ Grid.Column = 4, Text = $Status, Foreground = @Fg1 ]
            TextBlock [ Grid.Column = 5, Text = $NoteLabel, Foreground = @Fg2, TextWrapping = Wrap ]
        }
    }
}
