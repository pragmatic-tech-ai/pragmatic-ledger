// approvals.resources.mu - the Approvals section: the Supervised approval
// queue (pending first), a status filter, Approve and Refuse (with a reason)
// as list-row commands, and a read-only detail opened from a row or from an
// approval link (whose approval may not exist: the list then says so).

import ApprovalsPageViewModel from "./approvals-page-view-model.js"
import ApprovalRowViewModel from "./approvals-page-view-model.js"
import ApprovalDetailPageViewModel from "./approval-detail-page-view-model.js"

resources ApprovalsResources {
    DataTemplate [ DataType = ApprovalsPageViewModel ] {
        ScrollViewer [ HorizontalScrollEnabled = false ] {
            StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
                TextBlock [ Text = "Approvals", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "The agent's Supervised requests, waiting for a staff decision.", Style = @Body, Foreground = @Fg2,
                            TextWrapping = Wrap, Margin = (0,4,0,16) ]

                StackPanel [ Orientation = Horizontal, Margin = (0,0,0,12) ] {
                    TextBlock [ Text = "Status", Style = @UiLabel, Foreground = @Fg2, Margin = (0,0,8,0) ]
                    ComboBox [ ItemsSource = $StatusOptions, SelectedItem = $SelectedStatusOption, Width = 180 ]
                }

                TextBlock [ Text = $NoticeText, Foreground = @StateWarningInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                            Visibility = $HasNotice << ToVisibility ]
                TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                            Visibility = $CommandErrorText << ToVisibility ]

                TextBlock [ Text = "Loading approvals...", Foreground = @Fg2, Visibility = $IsLoading << ToVisibility ]
                TextBlock [ Text = "Nothing waiting.", Foreground = @Fg2, Visibility = $IsEmpty << ToVisibility ]
                TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

                ListBox [ Style = @LedgerPlainList, HorizontalAlignment = Stretch, ItemsSource = $Rows, ItemTemplate = @ApprovalRowTemplate,
                          Visibility = $IsPopulated << ToVisibility ]
            }
        }
    }

    DataTemplate x:key="ApprovalRowTemplate" [ DataType = ApprovalRowViewModel ] {
        Border [ Style = @LedgerCard ] {
            StackPanel [ Orientation = Vertical ] {
                StackPanel [ Orientation = Horizontal, Margin = (0,0,0,6) ] {
                    TextBlock [ Text = $ActionLabel, Style = @Code, Foreground = @Fg0, Margin = (0,0,12,0) ]
                    TextBlock [ Text = $StatusLabel, Style = @UiCaption, Foreground = @Fg2 ]
                }
                TextBlock [ Text = $MethodPathLabel, Foreground = @Fg1, Margin = (0,0,0,4) ]
                StackPanel [ Orientation = Horizontal, Margin = (0,0,0,8) ] {
                    TextBlock [ Text = "Submitted", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,6,0) ]
                    TextBlock [ Text = $SubmittedLabel, Foreground = @Fg2, Margin = (0,0,16,0) ]
                    TextBlock [ Text = "Expires", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,6,0) ]
                    TextBlock [ Text = $ExpiresLabel, Foreground = @Fg2 ]
                }
                Button [ Variant = Secondary, Command = $OpenCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                    TextBlock [ Text = "Open" ]
                }
                StackPanel [ Orientation = Vertical, Visibility = $IsPending << ToVisibility ] {
                    StackPanel [ Orientation = Horizontal, Margin = (0,0,0,6) ] {
                        Button [ Variant = Primary, Command = $ApproveCommand, Margin = (0,0,8,0) ] {
                            TextBlock [ Text = "Approve" ]
                        }
                    }
                    Grid {
                        ColumnDefinitions {
                            ColumnDefinition [ Width = GridLength.Star ]
                            ColumnDefinition [ Width = GridLength.Auto ]
                        }
                        TextBox [ Grid.Column = 0, UsesNativeInput = true, Text = $RefuseReason, Placeholder = "Reason to refuse (1-500 characters)", Margin = (0,0,8,0) ]
                        Button [ Grid.Column = 1, Variant = Secondary, Command = $RefuseCommand ] {
                            TextBlock [ Text = "Refuse" ]
                        }
                    }
                }
            }
        }
    }

    DataTemplate [ DataType = ApprovalDetailPageViewModel ] {
        ScrollViewer [ HorizontalScrollEnabled = false ] {
            StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
                Button [ Variant = Secondary, Command = $BackCommand, HorizontalAlignment = Left, Margin = (0,0,0,12) ] {
                    TextBlock [ Text = "Back" ]
                }
                TextBlock [ Text = "Loading the approval...", Foreground = @Fg2, Visibility = $IsLoading << ToVisibility ]
                TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]
                TextBlock [ Text = $ActionLabel, Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = $StatusLabel, Style = @UiCaption, Foreground = @Fg2, Margin = (0,2,0,12) ]
                TextBlock [ Text = $MethodPathLabel, Foreground = @Fg1, Margin = (0,0,0,12) ]

                TextBlock [ Text = "Request preview", Style = @LedgerSectionTitle, Margin = (0,0,0,4) ]
                Border [ Style = @LedgerCard ] {
                    TextBlock [ Text = $Preview, Style = @Code, Foreground = @Fg1, TextWrapping = Wrap ]
                }

                StackPanel [ Orientation = Horizontal, Margin = (0,12,0,0) ] {
                    TextBlock [ Text = "Submitted", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,6,0) ]
                    TextBlock [ Text = $SubmittedLabel, Foreground = @Fg2, Margin = (0,0,16,0) ]
                    TextBlock [ Text = "Expires", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,6,0) ]
                    TextBlock [ Text = $ExpiresLabel, Foreground = @Fg2 ]
                }
                StackPanel [ Orientation = Vertical, Margin = (0,12,0,0), Visibility = $IsResolved << ToVisibility ] {
                    StackPanel [ Orientation = Horizontal ] {
                        TextBlock [ Text = "Resolved by", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,6,0) ]
                        TextBlock [ Text = $ResolvedByLabel, Foreground = @Fg1, Margin = (0,0,16,0) ]
                        TextBlock [ Text = $ResolvedAtLabel, Foreground = @Fg2 ]
                    }
                    TextBlock [ Text = $ReasonLabel, Foreground = @Fg1, TextWrapping = Wrap, Margin = (0,4,0,0),
                                Visibility = $HasReason << ToVisibility ]
                }
            }
        }
    }
}
