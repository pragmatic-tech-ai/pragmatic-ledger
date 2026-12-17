// clients.resources.mu - the Clients section's views.
//
// ClientsPageViewModel (the list with "New client") and
// ClientDetailPageViewModel are presented in the shell's content region and
// matched implicitly by type. Table rows use keyed templates set as each
// ListBox's ItemTemplate (a ListBox resolves implicit-by-type templates only
// for MuralBase items; the rows are Observables).

import ClientsPageViewModel from "./clients-page-view-model.js"
import ClientRowViewModel from "./clients-page-view-model.js"
import ClientDetailPageViewModel from "./client-detail-page-view-model.js"
import AdminRowViewModel from "./client-detail-page-view-model.js"
import PendingAdminRowViewModel from "./client-detail-page-view-model.js"
import PersonRowViewModel from "./client-detail-page-view-model.js"
import TenantRowViewModel from "./client-detail-page-view-model.js"
import PaymentReferenceRowViewModel from "./client-detail-page-view-model.js"
import StatementRowViewModel from "./client-detail-page-view-model.js"

resources ClientsResources {
    DataTemplate [ DataType = ClientsPageViewModel ] {
        ScrollViewer [ HorizontalScrollEnabled = false ] {
            StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
                TextBlock [ Text = "Clients", Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = "Organisations and people the ledger bills and entitles.", Style = @Body, Foreground = @Fg2,
                            TextWrapping = Wrap, Margin = (0,4,0,16) ]

                // New client.
                Border [ Style = @LedgerCard ] {
                    StackPanel [ Orientation = Vertical ] {
                        TextBlock [ Text = "New client", Style = @LedgerSectionTitle ]
                        Grid {
                            ColumnDefinitions {
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Auto ]
                            }
                            StackPanel [ Grid.Column = 0, Orientation = Vertical, Margin = (0,0,12,0) ] {
                                TextBlock [ Text = "Kind", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                                ComboBox [ ItemsSource = $Kinds, SelectedItem = $SelectedKind, HorizontalAlignment = Stretch ]
                            }
                            StackPanel [ Grid.Column = 1, Grid.ColumnSpan = 2, Orientation = Vertical, Margin = (0,0,12,0) ] {
                                TextBlock [ Text = "Name", Style = @UiCaption, Foreground = @Fg2, Margin = (0,0,0,4) ]
                                TextBox [ UsesNativeInput = true, Text = $NewName, Placeholder = "e.g. Tailspin Holdings" ]
                            }
                            Button [ Grid.Column = 3, Variant = Primary, Command = $CreateCommand, VerticalAlignment = Bottom ] {
                                TextBlock [ Text = "Create client" ]
                            }
                        }
                        TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,8,0,0),
                                    Visibility = $CommandErrorText << ToVisibility ]
                    }
                }

                TextBlock [ Text = "Loading clients...", Foreground = @Fg2, Visibility = $IsLoading << ToVisibility ]
                TextBlock [ Text = "No clients yet.", Foreground = @Fg2, Visibility = $IsEmpty << ToVisibility ]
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
                        TextBlock [ Grid.Column = 1, Text = "Kind", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 2, Text = "Tenants", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 3, Text = "Cap", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 4, Text = "State", Style = @LedgerHeader ]
                        TextBlock [ Grid.Column = 5, Text = "Created", Style = @LedgerHeader ]
                    }
                    ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $Rows, ItemTemplate = @ClientRowTemplate ]
                }
            }
        }
    }

    DataTemplate x:key="ClientRowTemplate" [ DataType = ClientRowViewModel ] {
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
                TextBlock [ Text = $Name, Style = @UiLabel ]
            }
            TextBlock [ Grid.Column = 1, Text = $KindLabel, Foreground = @Fg1, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 2, Text = $TenantCountText, Foreground = @Fg1, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 3, Text = $CapLabel, Foreground = @Fg1, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 4, Text = $StateLabel, Foreground = @Fg1, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 5, Text = $CreatedLabel, Foreground = @Fg2, VerticalAlignment = Center ]
        }
    }

    DataTemplate [ DataType = ClientDetailPageViewModel ] {
        ScrollViewer [ HorizontalScrollEnabled = false ] {
            StackPanel [ Orientation = Vertical, Margin = (24,20,24,20) ] {
                Button [ Variant = Ghost, Command = $BackCommand, HorizontalAlignment = Left, Margin = (0,0,0,8) ] {
                    TextBlock [ Text = "Back" ]
                }
                TextBlock [ Text = $Name, Style = @H3, Foreground = @Fg0 ]
                TextBlock [ Text = $ClientId, Style = @Code, Foreground = @Fg2, Margin = (0,4,0,12) ]
                TextBlock [ Text = $CommandErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Margin = (0,0,0,12),
                            Visibility = $CommandErrorText << ToVisibility ]

                TextBlock [ Text = "Loading the client...", Foreground = @Fg2, Visibility = $IsLoading << ToVisibility ]
                TextBlock [ Text = $ErrorText, Foreground = @StateDangerInk, TextWrapping = Wrap, Visibility = $IsError << ToVisibility ]

                StackPanel [ Orientation = Vertical, Visibility = $IsPopulated << ToVisibility ] {
                    // Profile.
                    Border [ Style = @LedgerCard ] {
                        Grid {
                            ColumnDefinitions {
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Star ]
                                ColumnDefinition [ Width = GridLength.Star ]
                            }
                            StackPanel [ Grid.Column = 0, Orientation = Vertical ] {
                                TextBlock [ Text = "Kind", Style = @LedgerHeader ]
                                TextBlock [ Text = $KindLabel, Foreground = @Fg0 ]
                            }
                            StackPanel [ Grid.Column = 1, Orientation = Vertical ] {
                                TextBlock [ Text = "Created", Style = @LedgerHeader ]
                                TextBlock [ Text = $CreatedLabel, Foreground = @Fg0 ]
                            }
                            StackPanel [ Grid.Column = 2, Orientation = Vertical ] {
                                TextBlock [ Text = "Campaign", Style = @LedgerHeader ]
                                TextBlock [ Text = $CampaignLabel, Foreground = @Fg0 ]
                            }
                            StackPanel [ Grid.Column = 3, Orientation = Vertical ] {
                                TextBlock [ Text = "Invitation code", Style = @LedgerHeader ]
                                TextBlock [ Text = $InvitationLabel, Style = @Code, Foreground = @Fg0 ]
                            }
                        }
                    }

                    // Administrators.
                    Border [ Style = @LedgerCard ] {
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "Administrators", Style = @LedgerSectionTitle ]
                            TextBlock [ Text = "No administrators.", Foreground = @Fg2, Visibility = $HasNoAdmins << ToVisibility ]
                            StackPanel [ Orientation = Vertical, Visibility = $HasAdmins << ToVisibility ] {
                                Grid [ Style = @LedgerColumns ] {
                                    ColumnDefinitions {
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                    }
                                    TextBlock [ Grid.Column = 0, Text = "Email", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 1, Text = "Issuer", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 2, Text = "Subject", Style = @LedgerHeader ]
                                }
                                ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $Admins, ItemTemplate = @AdminRowTemplate ]
                            }
                            StackPanel [ Orientation = Vertical, Margin = (0,8,0,0), Visibility = $HasPendingAdmins << ToVisibility ] {
                                TextBlock [ Text = "Waiting for their first sign-in", Style = @UiLabel, Foreground = @Fg1, Margin = (0,0,0,4) ]
                                Grid [ Style = @LedgerColumns ] {
                                    ColumnDefinitions {
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                    }
                                    TextBlock [ Grid.Column = 0, Text = "Email", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 1, Text = "Issuer", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 2, Text = "Added", Style = @LedgerHeader ]
                                }
                                ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $PendingAdmins, ItemTemplate = @PendingAdminRowTemplate ]
                            }
                            Grid [ Margin = (0,8,0,0) ] {
                                ColumnDefinitions {
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Auto ]
                                }
                                TextBox [ Grid.Column = 0, UsesNativeInput = true, Text = $NewAdminIssuer, Placeholder = "Issuer", Margin = (0,0,8,0) ]
                                TextBox [ Grid.Column = 1, UsesNativeInput = true, Text = $NewAdminSubject, Placeholder = "Subject (blank: bind at first sign-in)", Margin = (0,0,8,0) ]
                                TextBox [ Grid.Column = 2, UsesNativeInput = true, InputPurpose = Email, Text = $NewAdminEmail, Placeholder = "Email", Margin = (0,0,8,0) ]
                                Button [ Grid.Column = 3, Variant = Secondary, Command = $AddAdminCommand ] {
                                    TextBlock [ Text = "Add administrator" ]
                                }
                            }
                            TextBlock [ Text = $AdminSubjectHint, Style = @UiCaption, Foreground = @Fg2, TextWrapping = Wrap, Margin = (0,6,0,0) ]
                        }
                    }

                    // People.
                    Border [ Style = @LedgerCard ] {
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "People", Style = @LedgerSectionTitle ]
                            TextBlock [ Text = "No people.", Foreground = @Fg2, Visibility = $HasNoPeople << ToVisibility ]
                            StackPanel [ Orientation = Vertical, Visibility = $HasPeople << ToVisibility ] {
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
                                }
                                ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $People, ItemTemplate = @PersonRowTemplate ]
                            }
                            Grid [ Margin = (0,8,0,0) ] {
                                ColumnDefinitions {
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Auto ]
                                }
                                TextBox [ Grid.Column = 0, UsesNativeInput = true, Text = $NewPersonName, Placeholder = "Name", Margin = (0,0,8,0) ]
                                TextBox [ Grid.Column = 1, UsesNativeInput = true, InputPurpose = Email, Text = $NewPersonEmail, Placeholder = "Email", Margin = (0,0,8,0) ]
                                TextBox [ Grid.Column = 2, UsesNativeInput = true, Text = $NewPersonRole, Placeholder = "Role", Margin = (0,0,8,0) ]
                                Button [ Grid.Column = 3, Variant = Secondary, Command = $AddPersonCommand ] {
                                    TextBlock [ Text = "Add person" ]
                                }
                            }
                        }
                    }

                    // Client account: the tenants cap, the client-scope entitlement and the account-wide hold (the kill switch).
                    Border [ Style = @LedgerCard ] {
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "Client account", Style = @LedgerSectionTitle ]
                            Grid [ Margin = (0,0,0,8) ] {
                                RowDefinitions {
                                    RowDefinition [ Height = GridLength.Auto ]
                                    RowDefinition [ Height = GridLength.Auto ]
                                }
                                ColumnDefinitions {
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Star ]
                                }
                                StackPanel [ Grid.Row = 0, Grid.Column = 0, Orientation = Vertical, Margin = (0,0,0,8) ] {
                                    TextBlock [ Text = "Tenants cap", Style = @LedgerHeader ]
                                    TextBlock [ Text = $CapLabel, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Row = 0, Grid.Column = 1, Orientation = Vertical ] {
                                    TextBlock [ Text = "State", Style = @LedgerHeader ]
                                    TextBlock [ Text = $ClientStateLabel, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Row = 0, Grid.Column = 2, Orientation = Vertical ] {
                                    TextBlock [ Text = "Entitlement version", Style = @LedgerHeader ]
                                    TextBlock [ Text = $ClientVersionText, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Row = 0, Grid.Column = 3, Orientation = Vertical ] {
                                    TextBlock [ Text = "Updated", Style = @LedgerHeader ]
                                    TextBlock [ Text = $ClientUpdatedLabel, Foreground = @Fg0 ]
                                }
                                StackPanel [ Grid.Row = 1, Grid.Column = 0, Grid.ColumnSpan = 4, Orientation = Vertical ] {
                                    TextBlock [ Text = "Client limits", Style = @LedgerHeader ]
                                    TextBlock [ Text = $ClientLimitsText, Foreground = @Fg0, TextWrapping = Wrap ]
                                }
                            }
                            TextBlock [ Text = "No client entitlement yet.", Foreground = @Fg2, Visibility = $HasNoClientEntitlement << ToVisibility ]
                            TextBlock [ Text = "Account hold", Style = @UiCaption, Foreground = @Fg1, Margin = (0,8,0,4) ]
                            TextBlock [ Text = $HoldLabel, Foreground = @Fg0, TextWrapping = Wrap, Margin = (0,0,0,8) ]
                            Grid [ Visibility = $IsNotOnHold << ToVisibility ] {
                                ColumnDefinitions {
                                    ColumnDefinition [ Width = GridLength.Star ]
                                    ColumnDefinition [ Width = GridLength.Auto ]
                                }
                                TextBox [ Grid.Column = 0, UsesNativeInput = true, Text = $HoldReason, Placeholder = "Reason for the account hold", Margin = (0,0,8,0) ]
                                Button [ Grid.Column = 1, Variant = Danger, Command = $HoldCommand ] {
                                    TextBlock [ Text = "Hold account" ]
                                }
                            }
                            Button [ Variant = Secondary, Command = $ReleaseCommand, HorizontalAlignment = Left, Visibility = $IsOnHold << ToVisibility ] {
                                TextBlock [ Text = "Release account hold" ]
                            }
                        }
                    }

                    // Tenants: each with its own plan subscription, entitlement, hold and grant.
                    Border [ Style = @LedgerCard ] {
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "Tenants", Style = @LedgerSectionTitle ]
                            TextBlock [ Text = "No tenants yet.", Foreground = @Fg2, Visibility = $HasNoTenants << ToVisibility ]
                            ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $Tenants, ItemTemplate = @TenantRowTemplate, Visibility = $HasTenants << ToVisibility ]
                        }
                    }

                    // Paddle payment references (the client's shared Paddle customer).
                    Border [ Style = @LedgerCard ] {
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "Payment references", Style = @LedgerSectionTitle ]
                            TextBlock [ Text = "No payment references.", Foreground = @Fg2, Visibility = $HasNoPaymentReferences << ToVisibility ]
                            StackPanel [ Orientation = Vertical, Visibility = $HasPaymentReferences << ToVisibility ] {
                                Grid [ Style = @LedgerColumns ] {
                                    ColumnDefinitions {
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                    }
                                    TextBlock [ Grid.Column = 0, Text = "Kind", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 1, Text = "Paddle id", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 2, Text = "Event", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 3, Text = "Recorded", Style = @LedgerHeader ]
                                }
                                ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $PaymentReferences, ItemTemplate = @PaymentReferenceRowTemplate ]
                            }
                        }
                    }

                    // Account statement deliveries (client-scope statements).
                    Border [ Style = @LedgerCard ] {
                        StackPanel [ Orientation = Vertical ] {
                            TextBlock [ Text = "Account statement deliveries", Style = @LedgerSectionTitle ]
                            TextBlock [ Text = "No statements yet.", Foreground = @Fg2, Visibility = $HasNoClientStatements << ToVisibility ]
                            StackPanel [ Orientation = Vertical, Visibility = $HasClientStatements << ToVisibility ] {
                                Grid [ Style = @LedgerColumns ] {
                                    ColumnDefinitions {
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                        ColumnDefinition [ Width = GridLength.Star ]
                                    }
                                    TextBlock [ Grid.Column = 0, Text = "Version", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 1, Text = "State", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 2, Text = "Created", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 3, Text = "Delivered", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 4, Text = "Attempts", Style = @LedgerHeader ]
                                    TextBlock [ Grid.Column = 5, Text = "Last error", Style = @LedgerHeader ]
                                }
                                ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $ClientStatements, ItemTemplate = @StatementRowTemplate ]
                            }
                        }
                    }
                }
            }
        }
    }

    DataTemplate x:key="AdminRowTemplate" [ DataType = AdminRowViewModel ] {
        Grid [ Style = @LedgerColumns ] {
            ColumnDefinitions {
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
            }
            TextBlock [ Grid.Column = 0, Text = $Email, Foreground = @Fg0, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 1, Text = $Issuer, Foreground = @Fg1, VerticalAlignment = Center, TextWrapping = NoWrap, TextTrimming = CharacterEllipsis, Margin = (0,0,8,0) ]
            TextBlock [ Grid.Column = 2, Text = $Subject, Style = @Code, Foreground = @Fg1, VerticalAlignment = Center ]
            Button [ Grid.Column = 3, Variant = Text, Command = $RemoveCommand, HorizontalAlignment = Right ] {
                TextBlock [ Text = "Remove" ]
            }
        }
    }

    DataTemplate x:key="PendingAdminRowTemplate" [ DataType = PendingAdminRowViewModel ] {
        Grid [ Style = @LedgerColumns ] {
            ColumnDefinitions {
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
            }
            TextBlock [ Grid.Column = 0, Text = $Email, Foreground = @Fg0, VerticalAlignment = Center ]
            TextBlock [ Grid.Column = 1, Text = $Issuer, Foreground = @Fg1, VerticalAlignment = Center, TextWrapping = NoWrap, TextTrimming = CharacterEllipsis, Margin = (0,0,8,0) ]
            TextBlock [ Grid.Column = 2, Text = $AddedLabel, Foreground = @Fg2, VerticalAlignment = Center ]
            Button [ Grid.Column = 3, Variant = Text, Command = $RemoveCommand, HorizontalAlignment = Right ] {
                TextBlock [ Text = "Remove" ]
            }
        }
    }

    DataTemplate x:key="PersonRowTemplate" [ DataType = PersonRowViewModel ] {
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
            Button [ Grid.Column = 3, Variant = Text, Command = $RemoveCommand, HorizontalAlignment = Right ] {
                TextBlock [ Text = "Remove" ]
            }
        }
    }

    DataTemplate x:key="PaymentReferenceRowTemplate" [ DataType = PaymentReferenceRowViewModel ] {
        Grid [ Style = @LedgerColumns ] {
            ColumnDefinitions {
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
            }
            TextBlock [ Grid.Column = 0, Text = $KindLabel, Foreground = @Fg0 ]
            TextBlock [ Grid.Column = 1, Text = $PaddleId, Style = @Code, Foreground = @Fg1 ]
            TextBlock [ Grid.Column = 2, Text = $EventLabel, Foreground = @Fg1 ]
            TextBlock [ Grid.Column = 3, Text = $RecordedLabel, Foreground = @Fg2 ]
        }
    }

    DataTemplate x:key="StatementRowTemplate" [ DataType = StatementRowViewModel ] {
        Grid [ Style = @LedgerColumns ] {
            ColumnDefinitions {
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
                ColumnDefinition [ Width = GridLength.Star ]
            }
            TextBlock [ Grid.Column = 0, Text = $VersionText, Foreground = @Fg0 ]
            TextBlock [ Grid.Column = 1, Text = $State, Foreground = @Fg1 ]
            TextBlock [ Grid.Column = 2, Text = $CreatedLabel, Foreground = @Fg2 ]
            TextBlock [ Grid.Column = 3, Text = $DeliveredLabel, Foreground = @Fg2 ]
            TextBlock [ Grid.Column = 4, Text = $AttemptsText, Foreground = @Fg1 ]
            TextBlock [ Grid.Column = 5, Text = $LastErrorLabel, Foreground = @StateDangerInk, TextWrapping = Wrap ]
        }
    }

    DataTemplate x:key="TenantRowTemplate" [ DataType = TenantRowViewModel ] {
        Border [ Style = @LedgerCard ] {
            StackPanel [ Orientation = Vertical ] {
                Grid [ Margin = (0,0,0,8) ] {
                    ColumnDefinitions {
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Auto ]
                    }
                    StackPanel [ Grid.Column = 0, Orientation = Vertical ] {
                        TextBlock [ Text = $Name, Style = @UiLabel, Foreground = @Fg0 ]
                        TextBlock [ Text = $TenantId, Style = @Code, Foreground = @Fg2 ]
                    }
                    StackPanel [ Grid.Column = 1, Orientation = Vertical, HorizontalAlignment = Right ] {
                        TextBlock [ Text = "Created", Style = @LedgerHeader ]
                        TextBlock [ Text = $CreatedLabel, Foreground = @Fg1 ]
                    }
                }

                TextBlock [ Text = "Subscription", Style = @UiCaption, Foreground = @Fg1, Margin = (0,0,0,4) ]
                TextBlock [ Text = "No subscription.", Foreground = @Fg2, Visibility = $HasNoSubscription << ToVisibility ]
                Grid [ Visibility = $HasSubscription << ToVisibility, Margin = (0,0,0,8) ] {
                    RowDefinitions {
                        RowDefinition [ Height = GridLength.Auto ]
                        RowDefinition [ Height = GridLength.Auto ]
                    }
                    ColumnDefinitions {
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Star ]
                    }
                    StackPanel [ Grid.Row = 0, Grid.Column = 0, Orientation = Vertical, Margin = (0,0,0,8) ] {
                        TextBlock [ Text = "Plan", Style = @LedgerHeader ]
                        TextBlock [ Text = $SubscriptionPlan, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 0, Grid.Column = 1, Orientation = Vertical ] {
                        TextBlock [ Text = "State", Style = @LedgerHeader ]
                        TextBlock [ Text = $SubscriptionStateLabel, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 0, Grid.Column = 2, Orientation = Vertical ] {
                        TextBlock [ Text = "Current period ends", Style = @LedgerHeader ]
                        TextBlock [ Text = $CurrentPeriodEndLabel, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 0, Grid.Column = 3, Orientation = Vertical ] {
                        TextBlock [ Text = "Cancels at", Style = @LedgerHeader ]
                        TextBlock [ Text = $CancelsAtLabel, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 1, Grid.Column = 0, Orientation = Vertical ] {
                        TextBlock [ Text = "Paddle subscription", Style = @LedgerHeader ]
                        TextBlock [ Text = $PaddleSubscriptionId, Style = @Code, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 1, Grid.Column = 1, Orientation = Vertical ] {
                        TextBlock [ Text = "Paddle customer", Style = @LedgerHeader ]
                        TextBlock [ Text = $PaddleCustomerId, Style = @Code, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 1, Grid.Column = 2, Orientation = Vertical ] {
                        TextBlock [ Text = "Paddle transaction", Style = @LedgerHeader ]
                        TextBlock [ Text = $PaddleTransactionId, Style = @Code, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 1, Grid.Column = 3, Orientation = Vertical ] {
                        TextBlock [ Text = "Updated", Style = @LedgerHeader ]
                        TextBlock [ Text = $SubscriptionUpdatedLabel, Foreground = @Fg0 ]
                    }
                }

                TextBlock [ Text = "Entitlement", Style = @UiCaption, Foreground = @Fg1, Margin = (0,0,0,4) ]
                TextBlock [ Text = "No entitlement.", Foreground = @Fg2, Visibility = $HasNoEntitlement << ToVisibility ]
                Grid [ Visibility = $HasEntitlement << ToVisibility, Margin = (0,0,0,8) ] {
                    RowDefinitions {
                        RowDefinition [ Height = GridLength.Auto ]
                        RowDefinition [ Height = GridLength.Auto ]
                    }
                    ColumnDefinitions {
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Star ]
                    }
                    StackPanel [ Grid.Row = 0, Grid.Column = 0, Orientation = Vertical, Margin = (0,0,0,8) ] {
                        TextBlock [ Text = "Plan", Style = @LedgerHeader ]
                        TextBlock [ Text = $EntitlementPlan, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 0, Grid.Column = 1, Orientation = Vertical ] {
                        TextBlock [ Text = "State", Style = @LedgerHeader ]
                        TextBlock [ Text = $EntitlementStateLabel, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 0, Grid.Column = 2, Orientation = Vertical ] {
                        TextBlock [ Text = "Version", Style = @LedgerHeader ]
                        TextBlock [ Text = $EntitlementVersionText, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 0, Grid.Column = 3, Orientation = Vertical ] {
                        TextBlock [ Text = "Source", Style = @LedgerHeader ]
                        TextBlock [ Text = $GrantLabel, Foreground = @Fg0 ]
                    }
                    StackPanel [ Grid.Row = 1, Grid.Column = 0, Orientation = Vertical ] {
                        TextBlock [ Text = "Limits", Style = @LedgerHeader ]
                        TextBlock [ Text = $EntitlementLimitsText, Foreground = @Fg0, TextWrapping = Wrap ]
                    }
                    StackPanel [ Grid.Row = 1, Grid.Column = 1, Orientation = Vertical ] {
                        TextBlock [ Text = "Hold", Style = @LedgerHeader ]
                        TextBlock [ Text = $HoldLabel, Foreground = @Fg0, TextWrapping = Wrap ]
                    }
                    StackPanel [ Grid.Row = 1, Grid.Column = 2, Orientation = Vertical ] {
                        TextBlock [ Text = "Updated", Style = @LedgerHeader ]
                        TextBlock [ Text = $EntitlementUpdatedLabel, Foreground = @Fg0 ]
                    }
                }

                Grid [ Visibility = $IsNotOnHold << ToVisibility, Margin = (0,0,0,8) ] {
                    ColumnDefinitions {
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Auto ]
                    }
                    TextBox [ Grid.Column = 0, UsesNativeInput = true, Text = $HoldReason, Placeholder = "Reason for the tenant hold", Margin = (0,0,8,0) ]
                    Button [ Grid.Column = 1, Variant = Danger, Command = $HoldCommand ] {
                        TextBlock [ Text = "Hold tenant" ]
                    }
                }
                Button [ Variant = Secondary, Command = $ReleaseCommand, HorizontalAlignment = Left, Margin = (0,0,0,8),
                         Visibility = $IsOnHold << ToVisibility ] {
                    TextBlock [ Text = "Release tenant hold" ]
                }

                TextBlock [ Text = "Grant a plan that is not offered for purchase", Style = @UiCaption, Foreground = @Fg1, Margin = (0,0,0,4) ]
                TextBlock [ Text = "No grant-only plans in the catalogue.", Foreground = @Fg2, Visibility = $HasNoGrantPlans << ToVisibility ]
                Grid [ Visibility = $HasGrantPlans << ToVisibility, Margin = (0,0,0,8) ] {
                    ColumnDefinitions {
                        ColumnDefinition [ Width = GridLength.Star ]
                        ColumnDefinition [ Width = GridLength.Auto ]
                    }
                    ComboBox [ Grid.Column = 0, ItemsSource = $GrantPlans, SelectedItem = $SelectedGrantPlan, Placeholder = "Choose plan", Margin = (0,0,8,0) ]
                    Button [ Grid.Column = 1, Variant = Secondary, Command = $GrantCommand ] {
                        TextBlock [ Text = "Grant plan" ]
                    }
                }

                TextBlock [ Text = "Statement deliveries", Style = @UiCaption, Foreground = @Fg1, Margin = (0,0,0,4) ]
                TextBlock [ Text = "No statements yet.", Foreground = @Fg2, Visibility = $HasNoStatements << ToVisibility ]
                ListBox [ Style = @LedgerTableList, HorizontalAlignment = Stretch, ItemsSource = $Statements, ItemTemplate = @StatementRowTemplate, Visibility = $HasStatements << ToVisibility ]
            }
        }
    }
}
