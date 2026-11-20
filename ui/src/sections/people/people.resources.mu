// people.resources.mu - the People section: every person across every client.
// A person's client name opens that client's detail.

import PeoplePageViewModel from "./people-page-view-model.js"
import PeopleRowViewModel from "./people-page-view-model.js"

resources PeopleResources {
    DataTemplate [ DataType = PeoplePageViewModel ] {
        ScrollViewer [ HorizontalScrollEnabled = false ] {
            StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
                TextBlock [ Text = "People", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "Everyone recorded against a client.", Style = @Body, Foreground = @Fg2, Margin = (0,4,0,16) ]

                TextBlock [ Text = "Loading people...", Foreground = @Fg2, Visibility = $IsLoading << ToVisibility ]
                TextBlock [ Text = "No people yet.", Foreground = @Fg2, Visibility = $IsEmpty << ToVisibility ]
                TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

                StackPanel [ Orientation = Vertical, Visibility = $IsPopulated << ToVisibility ] {
                    Grid [ Style = @LedgerColumns ] {
                        ColumnDefinitions {
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                        }
                        TextBlock [ Grid.Column = 0, Text = "Name", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 1, Text = "Email", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 2, Text = "Role", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 3, Text = "Client", Style = @LedgerLinkHeader ]
                    }
                    ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $Rows, ItemTemplate = @PeopleRowTemplate ]
                }
            }
        }
    }

    DataTemplate x:key="PeopleRowTemplate" [ DataType = PeopleRowViewModel ] {
        Grid [ Style = @LedgerColumns ] {
            ColumnDefinitions {
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
            }
            TextBlock [ Grid.Column = 0, Text = $Name, Foreground = @Fg0, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 1, Text = $Email, Foreground = @Fg1, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 2, Text = $Role, Foreground = @Fg1, VerticalAlignment = Center ]
            Button [ Grid.Column = 3, Variant = Ghost, Command = $OpenCommand, HorizontalAlignment = Left ] {
                TextBlock [ Text = $ClientName, Style = @UiLabel ]
            }
        }
    }
}
