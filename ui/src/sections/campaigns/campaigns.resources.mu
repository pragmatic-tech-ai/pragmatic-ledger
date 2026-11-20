// campaigns.resources.mu - the Campaigns section: create a campaign; each
// campaign lists its invitation codes (uses against the cap, expiry) and has
// its own add-code form.

import CampaignsPageViewModel from "./campaigns-page-view-model.js"
import CampaignViewModel from "./campaigns-page-view-model.js"
import InvitationCodeRowViewModel from "./campaigns-page-view-model.js"

resources CampaignsResources {
    DataTemplate [ DataType = CampaignsPageViewModel ] {
        ScrollViewer [ HorizontalScrollEnabled = false ] {
            StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
                TextBlock [ Text = "Campaigns", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "Campaigns and the invitation codes clients sign up with.", Style = @Body, Foreground = @Fg2,
                            TextWrapping = Wrap, Margin = (0,4,0,16) ]

                Border [ Style = @LedgerCard ] {
                    StackPanel [ Orientation = Vertical ] {
                        TextBlock [ Text = "New campaign", Style = @LedgerSectionTitle ]
                        Grid {
                            ColumnDefinitions {
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Auto ]
                            }
                            TextBox [ Grid.Column = 0, UsesNativeInput = true, Text = $NewCampaignId, Placeholder = "Campaign id, e.g. spring-2027", Margin = (0,0,8,0) ]
                            TextBox [ Grid.Column = 1, UsesNativeInput = true, Text = $NewCampaignName, Placeholder = "Name", Margin = (0,0,8,0) ]
                            Button [ Grid.Column = 2, Variant = Primary, Command = $CreateCommand ] {
                                TextBlock [ Text = "Create campaign" ]
                            }
                        }
                        TextBlock [ Text = $CampaignIdHint, Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,6,0,0) ]
                    }
                }
                TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                            Visibility = $CommandErrorText << ToVisibility ]

                TextBlock [ Text = "Loading campaigns...", Foreground = @Fg2, Visibility = $IsLoading << ToVisibility ]
                TextBlock [ Text = "No campaigns yet.", Foreground = @Fg2, Visibility = $IsEmpty << ToVisibility ]
                TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

                ListBox [ Style = @LedgerPlainList, HorizontalAlignment = Stretch, ItemsSource = $Campaigns, ItemTemplate = @CampaignTemplate,
                          Visibility = $IsPopulated << ToVisibility ]
            }
        }
    }

    DataTemplate x:key="CampaignTemplate" [ DataType = CampaignViewModel ] {
        Border [ Style = @LedgerCard ] {
            StackPanel [ Orientation = Vertical ] {
                StackPanel [ Orientation = Horizontal, Margin = (0,0,0,8) ] {
                    TextBlock [ Text = $Name, Style = @UiLabel, Foreground = @Fg0, Margin = (0,0,12,0) ]
                    TextBlock [ Text = $CampaignId, Style = @Code, Foreground = @Fg2, Margin = (0,0,12,0) ]
                    TextBlock [ Text = $CreatedLabel, Style = @UiCaption, Foreground = @Fg2 ]
                }
                TextBlock [ Text = "No invitation codes yet.", Foreground = @Fg2, Visibility = $HasNoCodes << ToVisibility ]
                StackPanel [ Orientation = Vertical, Visibility = $HasCodes << ToVisibility ] {
                    Grid [ Style = @LedgerColumns ] {
                        ColumnDefinitions {
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Star ]
                        }
                        TextBlock [ Grid.Column = 0, Text = "Code", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 1, Text = "Uses", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 2, Text = "Expires", Style = @LedgerHeader ]
                    }
                    ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $Codes, ItemTemplate = @InvitationCodeRowTemplate ]
                }
                Grid [ Margin = (0,8,0,0) ] {
                    ColumnDefinitions {
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Auto ]
                    }
                    TextBox [ Grid.Column = 0, UsesNativeInput = true, Text = $NewCode, Placeholder = "Code, e.g. LAUNCH-2027", Margin = (0,0,8,0) ]
                    TextBox [ Grid.Column = 1, UsesNativeInput = true, Text = $NewMaxUses, Placeholder = "Max uses (blank: no cap)", Margin = (0,0,8,0) ]
                    TextBox [ Grid.Column = 2, UsesNativeInput = true, Text = $NewExpiresAt, Placeholder = "Expires (e.g. 2026-12-31)", Margin = (0,0,8,0) ]
                    Button [ Grid.Column = 3, Variant = Secondary, Command = $AddCodeCommand ] {
                        TextBlock [ Text = "Add code" ]
                    }
                }
                TextBlock [ Text = $CodeHint, Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,6,0,0) ]
            }
        }
    }

    DataTemplate x:key="InvitationCodeRowTemplate" [ DataType = InvitationCodeRowViewModel ] {
        Grid [ Style = @LedgerColumns ] {
            ColumnDefinitions {
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
            }
            TextBlock [ Grid.Column = 0, Text = $Code, Style = @Code, Foreground = @Fg0 ]
            TextBlock [ Grid.Column = 1, Text = $UsesText, Foreground = @Fg1 ]
            TextBlock [ Grid.Column = 2, Text = $ExpiresLabel, Foreground = @Fg2 ]
        }
    }
}
