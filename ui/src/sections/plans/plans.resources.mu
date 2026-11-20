// plans.resources.mu - the Plans section: the catalogue, and the editor that
// creates a plan or updates the one with the same plan id. A row's Edit loads
// it into the editor; New clears it.

import PlansPageViewModel from "./plans-page-view-model.js"
import PlanRowViewModel from "./plans-page-view-model.js"

resources PlansResources {
    DataTemplate [ DataType = PlansPageViewModel ] {
        ScrollViewer [ HorizontalScrollEnabled = false ] {
            StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
                TextBlock [ Text = "Plans", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "The plan catalogue. Offered plans can be bought; the others are granted by staff.", Style = @Body,
                            Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,4,0,16) ]

                TextBlock [ Text = "Loading plans...", Foreground = @Fg2, Visibility = $IsLoading << ToVisibility ]
                TextBlock [ Text = "No plans yet.", Foreground = @Fg2, Visibility = $IsEmpty << ToVisibility ]
                TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

                StackPanel [ Orientation = Vertical, Margin = (0,0,0,16), Visibility = $IsPopulated << ToVisibility ] {
                    Grid [ Style = @LedgerColumns ] {
                        ColumnDefinitions {
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                        }
                        TextBlock [ Grid.Column = 0, Text = "Plan", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 1, Text = "Name", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 2, Text = "Limits", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 3, Text = "Paddle price", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 4, Text = "Availability", Style = @LedgerHeader ]
                    }
                    ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $Rows, ItemTemplate = @PlanRowTemplate ]
                }

                // The editor.
                Border [ Style = @LedgerCard ] {
                    StackPanel [ Orientation = Vertical ] {
                        DockPanel [ Margin = (0,0,0,8) ] {
                            Button [ DockPanel.Dock = Right, Variant = Text, Command = $NewCommand ] {
                                TextBlock [ Text = "New plan" ]
                            }
                            TextBlock [ Text = "Create or update a plan", Style = @LedgerSectionTitle, VerticalAlignment = Center ]
                        }
                        TextBlock [ Text = "Plan id", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                        TextBox [ UsesNativeInput = true, Text = $PlanId, Placeholder = "e.g. team", Margin = (0,0,0,4) ]
                        TextBlock [ Text = $PlanIdHint, Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,0,0,12) ]
                        TextBlock [ Text = "Name", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                        TextBox [ UsesNativeInput = true, Text = $Name, Placeholder = "e.g. Team", Margin = (0,0,0,12) ]
                        TextBlock [ Text = "Description", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                        TextBox [ UsesNativeInput = true, Text = $Description, Margin = (0,0,0,12) ]
                        TextBlock [ Text = "Limits (one name=integer per line)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                        TextBox [ AcceptsReturn = true, Text = $Limits, Placeholder = "seats=5", Margin = (0,0,0,12) ]
                        TextBlock [ Text = "Paddle price id (optional)", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                        TextBox [ UsesNativeInput = true, Text = $PaddlePriceId, Placeholder = "pri_...", Margin = (0,0,0,12) ]
                        StackPanel [ Orientation = Horizontal, Margin = (0,0,0,12) ] {
                            Checkbox [ IsChecked = $Offered, VerticalAlignment = Center, Margin = (0,0,8,0) ]
                            TextBlock [ Text = "Offered for purchase", Foreground = @Fg0, VerticalAlignment = Center ]
                        }
                        TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,8),
                                    Visibility = $CommandErrorText << ToVisibility ]
                        TextBlock [ Text = $SavedNotice, Foreground = @StateSuccessInk, Margin = (0,0,0,8),
                                    Visibility = $SavedNotice << ToVisibility ]
                        Button [ Variant = Primary, Command = $SaveCommand, HorizontalAlignment = Left ] {
                            TextBlock [ Text = "Save plan" ]
                        }
                    }
                }
            }
        }
    }

    DataTemplate x:key="PlanRowTemplate" [ DataType = PlanRowViewModel ] {
        Grid [ Style = @LedgerColumns ] {
            ColumnDefinitions {
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
            }
            StackPanel [ Grid.Column = 0, Orientation = Vertical ] {
                TextBlock [ Text = $PlanId, Style = @Code, Foreground = @Fg0 ]
            }
            StackPanel [ Grid.Column = 1, Orientation = Vertical ] {
                TextBlock [ Text = $Name, Foreground = @Fg0 ]
                TextBlock [ Text = $Description, Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap ]
            }
            TextBlock [ Grid.Column = 2, Text = $LimitsText, Foreground = @Fg1, TextWrapping = Wrap ]
            TextBlock [ Grid.Column = 3, Text = $PaddlePriceLabel, Style = @Code, Foreground = @Fg1 ]
            TextBlock [ Grid.Column = 4, Text = $OfferedLabel, Foreground = @Fg1 ]
            Button [ Grid.Column = 5, Variant = Text, Command = $EditCommand, HorizontalAlignment = Right ] {
                TextBlock [ Text = "Edit" ]
            }
        }
    }
}
