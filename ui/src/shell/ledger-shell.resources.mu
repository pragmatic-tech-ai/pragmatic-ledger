// ledger-shell.resources.mu - the staff shell's own views and shared styles.
//
// The navigation item: one Text button per section, with an accent bar beside
// the active one. Table styles every section shares: LedgerTableList (the
// ListBox style tables set) uses a template that does not scroll by itself
// (the page's ScrollViewer scrolls header and rows together, so star-sized
// row Grids span the table and line up with the header Grid above them) and
// a row container without the stock row's content padding; LedgerPlainList
// is the same without row chrome, for lists of cards; LedgerColumns is
// the one cell inset both header and row Grids use; LedgerHeader is a
// column caption; LedgerSectionTitle heads a block of a detail page;
// LedgerCard frames a block.

import SectionItemViewModel from "./section-item-view-model.js"

resources LedgerShellResources {
    Template x:key="LedgerTable" [ TargetType = ListBox ] {
        ScrollViewer x:name="PART_Scroll" [ HorizontalScrollEnabled = false, VerticalScrollEnabled = false ] {
            ItemsPresenter
        }
    }

    Template x:key="LedgerTableRowTemplate" [ TargetType = ListBoxItem ] {
        Border x:name="PART_FocusRing" [ Fill = #00000000, CornerRadius = @RadiusMd ] {
            Border x:name="PART_Border" [ Fill = #00000000, CornerRadius = @RadiusMd ] {
                Border x:name="PART_Selected" [ Fill = #00000000, CornerRadius = @RadiusMd ] {
                    ContentPresenter x:name="PART_HeadlineSlot" [ HorizontalAlignment = Stretch ]
                }
            }
        }
        when ( IsSelected ) { PART_Selected.Fill = @SurfaceSelected; }
        when ( IsMouseOver ) { PART_Border.Fill = @RowHoverFill; }
        when ( IsFocused ) { PART_FocusRing.Stroke = Pen [ Brush = @BorderFocus, Thickness = 2 ]; }
    }

    Style x:key="LedgerTableRow" [ TargetType = ListBoxItem ] {
        Template = @LedgerTableRowTemplate;
        TextBlock.Foreground = @Fg1;
    }

    Style x:key="LedgerTableList" [ TargetType = ListBox ] {
        Template = @LedgerTable;
        ItemContainerStyle = @LedgerTableRow;
    }

    // A list of cards (each holding its own inputs): rows without hover or
    // selection chrome.
    Template x:key="LedgerPlainRowTemplate" [ TargetType = ListBoxItem ] {
        ContentPresenter x:name="PART_HeadlineSlot" [ HorizontalAlignment = Stretch ]
    }

    Style x:key="LedgerPlainRow" [ TargetType = ListBoxItem ] {
        Template = @LedgerPlainRowTemplate;
    }

    Style x:key="LedgerPlainList" [ TargetType = ListBox ] {
        Template = @LedgerTable;
        ItemContainerStyle = @LedgerPlainRow;
    }

    Style x:key="LedgerColumns" [ TargetType = Grid ] {
        Margin = (8,4,8,4);
    }

    Style x:key="LedgerHeader" [ TargetType = TextBlock, BasedOn = @UiCaption ] {
        Foreground = @Fg2;
    }

    // The caption over a column of Ghost link buttons: inset by the button's
    // text padding (16) plus its focus-ring offset (2), so it lines up.
    Style x:key="LedgerLinkHeader" [ TargetType = TextBlock, BasedOn = @LedgerHeader ] {
        Margin = (18,0,0,0);
    }

    Style x:key="LedgerSectionTitle" [ TargetType = TextBlock, BasedOn = @UiLabel ] {
        Foreground = @Fg0;
        Margin = (0,0,0,8);
    }

    Style x:key="LedgerCard" [ TargetType = Border ] {
        Fill = @Bg1;
        Stroke = Pen [ Brush = @Border ];
        Padding = (12,10,12,10);
        Margin = (0,0,0,16);
    }

    // A navigation entry.
    DataTemplate x:key="LedgerSectionItemTemplate" [ DataType = SectionItemViewModel ] {
        DockPanel {
            Border [ DockPanel.Dock = Left, Fill = @BorderFocus, Padding = (2,0,0,0), Margin = (0,4,6,4),
                     Visibility = $IsSelected << ToVisibility ] { }
            Button [ Variant = Ghost, Command = $SelectCommand, HorizontalAlignment = Stretch ] {
                TextBlock [ Text = $Label, Style = @UiLabel ]
            }
        }
    }
}
