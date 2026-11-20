import { SectionItemViewModel } from "./section-item-view-model.js";
import { Border, ContentPresenter, ControlTemplate, DataTemplate, Dock, DockPanel, Grid, ItemsPresenter, TargetedSetter, TemplatePropertyTrigger, TextBlock } from "@pragmatic-tech-ai/mural/basic";
import { Button, ButtonVariant } from "@pragmatic-tech-ai/mural/framework/buttons/button.js";
import { ListBox, ListBoxItem } from "@pragmatic-tech-ai/mural/framework/list/list-box.js";
import { ScrollViewer } from "@pragmatic-tech-ai/mural/framework/surfaces/scroll-viewer.js";
import { Application, Color, DataContextBinding, DynamicResource, HorizontalAlignment, ResourceDictionary, Setter, SetterFactory, Style, Thickness, ToVisibility } from "@pragmatic-tech-ai/mural/runtime";
import { Pen, SolidColorBrush } from "@pragmatic-tech-ai/mural/visual-engine";


const _gate_LedgerShellResources = Symbol("LedgerShellResources.ctor");
export class LedgerShellResources extends ResourceDictionary {
    constructor(_g) {
        super();
        if (_g !== _gate_LedgerShellResources) {
            throw new Error("LedgerShellResources is private — use LedgerShellResources.Clone()");
        }
    }
    static Clone() {
        const t = new LedgerShellResources(_gate_LedgerShellResources);
        const _tmpl0 = new ControlTemplate((_templatedParent) => {
            const _scrollViewer1 = new ScrollViewer();
            _scrollViewer1.Name = "PART_Scroll";
            _scrollViewer1.set_property_value(ScrollViewer.HorizontalScrollEnabledKey, false);
            _scrollViewer1.set_property_value(ScrollViewer.VerticalScrollEnabledKey, false);
            const _itemsPresenter2 = new ItemsPresenter();
            _scrollViewer1.Content = _itemsPresenter2;
            return _scrollViewer1;
        });
        t.Set("LedgerTable", _tmpl0);
        const _tmpl3 = (() => {
            const _factory = (_templatedParent) => {
                let _border4, _border5, _border6, _contentPresenter7;
                _border4 = new Border();
                _border4.Name = "PART_FocusRing";
                _border4.set_property_value(Border.FillKey, new SolidColorBrush(Color.FromHex('#00000000')));
                _border4.set_property_value(Border.CornerRadiusKey, DynamicResource(_border4, "RadiusMd"));
                _border5 = new Border();
                _border5.Name = "PART_Border";
                _border5.set_property_value(Border.FillKey, new SolidColorBrush(Color.FromHex('#00000000')));
                _border5.set_property_value(Border.CornerRadiusKey, DynamicResource(_border5, "RadiusMd"));
                _border6 = new Border();
                _border6.Name = "PART_Selected";
                _border6.set_property_value(Border.FillKey, new SolidColorBrush(Color.FromHex('#00000000')));
                _border6.set_property_value(Border.CornerRadiusKey, DynamicResource(_border6, "RadiusMd"));
                _contentPresenter7 = new ContentPresenter();
                _contentPresenter7.Name = "PART_HeadlineSlot";
                _contentPresenter7.set_property_value(ContentPresenter.HorizontalAlignmentKey, HorizontalAlignment.Stretch);
                _border6.SetChild(_contentPresenter7);
                _border5.SetChild(_border6);
                _border4.SetChild(_border5);
                return _border4;
            };
            const _tplSet8 = [new TargetedSetter(Border, "Fill", new SetterFactory((_t) => DynamicResource(_t, "SurfaceSelected")), "PART_Selected")];
            const _tplTrig9 = new TemplatePropertyTrigger(ListBoxItem, "IsSelected", true, _tplSet8, undefined);
            const _tplSet10 = [new TargetedSetter(Border, "Fill", new SetterFactory((_t) => DynamicResource(_t, "RowHoverFill")), "PART_Border")];
            const _tplTrig11 = new TemplatePropertyTrigger(ListBoxItem, "IsMouseOver", true, _tplSet10, undefined);
            const _tplSet12 = [new TargetedSetter(Border, "Stroke", ((_e) => { _e.Brush = DynamicResource(_e, "BorderFocus"); _e.Thickness = 2; return _e; })(new Pen()), "PART_FocusRing")];
            const _tplTrig13 = new TemplatePropertyTrigger(ListBoxItem, "IsFocused", true, _tplSet12, undefined);
            return new ControlTemplate(_factory, [_tplTrig9, _tplTrig11, _tplTrig13]);
        })();
        t.Set("LedgerTableRowTemplate", _tmpl3);
        const _setter14 = new Setter(ListBoxItem, "Template", _tmpl3);
        const _setter15 = new Setter(TextBlock, "Foreground", new SetterFactory((_t) => DynamicResource(_t, "Fg1")));
        const _style16 = new Style(ListBoxItem, [_setter14, _setter15], undefined, [], []);
        t.Set("LedgerTableRow", _style16);
        const _setter17 = new Setter(ListBox, "Template", _tmpl0);
        const _setter18 = new Setter(ListBox, "ItemContainerStyle", _style16);
        const _style19 = new Style(ListBox, [_setter17, _setter18], undefined, [], []);
        t.Set("LedgerTableList", _style19);
        const _tmpl20 = new ControlTemplate((_templatedParent) => {
            const _contentPresenter21 = new ContentPresenter();
            _contentPresenter21.Name = "PART_HeadlineSlot";
            _contentPresenter21.set_property_value(ContentPresenter.HorizontalAlignmentKey, HorizontalAlignment.Stretch);
            return _contentPresenter21;
        });
        t.Set("LedgerPlainRowTemplate", _tmpl20);
        const _setter22 = new Setter(ListBoxItem, "Template", _tmpl20);
        const _style23 = new Style(ListBoxItem, [_setter22], undefined, [], []);
        t.Set("LedgerPlainRow", _style23);
        const _setter24 = new Setter(ListBox, "Template", _tmpl0);
        const _setter25 = new Setter(ListBox, "ItemContainerStyle", _style23);
        const _style26 = new Style(ListBox, [_setter24, _setter25], undefined, [], []);
        t.Set("LedgerPlainList", _style26);
        const _setter27 = new Setter(Grid, "Margin", new Thickness(8, 4, 8, 4));
        const _style28 = new Style(Grid, [_setter27], undefined, [], []);
        t.Set("LedgerColumns", _style28);
        const _setter29 = new Setter(TextBlock, "Foreground", new SetterFactory((_t) => DynamicResource(_t, "Fg2")));
        const _style30 = new Style(TextBlock, [_setter29], () => Application.current?.Resources.Resolve("UiCaption"), [], []);
        t.Set("LedgerHeader", _style30);
        const _setter31 = new Setter(TextBlock, "Margin", new Thickness(18, 0, 0, 0));
        const _style32 = new Style(TextBlock, [_setter31], _style30, [], []);
        t.Set("LedgerLinkHeader", _style32);
        const _setter33 = new Setter(TextBlock, "Foreground", new SetterFactory((_t) => DynamicResource(_t, "Fg0")));
        const _setter34 = new Setter(TextBlock, "Margin", new Thickness(0, 0, 0, 8));
        const _style35 = new Style(TextBlock, [_setter33, _setter34], () => Application.current?.Resources.Resolve("UiLabel"), [], []);
        t.Set("LedgerSectionTitle", _style35);
        const _setter36 = new Setter(Border, "Fill", new SetterFactory((_t) => DynamicResource(_t, "Bg1")));
        const _setter37 = new Setter(Border, "Stroke", ((_e) => { _e.Brush = DynamicResource(_e, "Border"); return _e; })(new Pen()));
        const _setter38 = new Setter(Border, "Padding", new Thickness(12, 10, 12, 10));
        const _setter39 = new Setter(Border, "Margin", new Thickness(0, 0, 0, 16));
        const _style40 = new Style(Border, [_setter36, _setter37, _setter38, _setter39], undefined, [], []);
        t.Set("LedgerCard", _style40);
        const _tmpl41 = new DataTemplate((_data) => {
            const _dockPanel42 = new DockPanel();
            const _border43 = new Border();
            _border43.set_property_value(DockPanel.DockKey, Dock.Left);
            _border43.set_property_value(Border.FillKey, DynamicResource(_border43, "BorderFocus"));
            _border43.set_property_value(Border.PaddingKey, new Thickness(2, 0, 0, 0));
            _border43.set_property_value(Border.MarginKey, new Thickness(0, 4, 6, 4));
            _border43.set_property_value(Border.VisibilityKey, DataContextBinding(_border43, "IsSelected", ToVisibility));
            _dockPanel42.AddChild(_border43);
            const _button44 = new Button();
            _button44.set_property_value(Button.VariantKey, ButtonVariant.Ghost);
            _button44.set_property_value(Button.CommandKey, DataContextBinding(_button44, "SelectCommand"));
            _button44.set_property_value(Button.HorizontalAlignmentKey, HorizontalAlignment.Stretch);
            const _textBlock45 = new TextBlock();
            _textBlock45.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock45, "Label"));
            _textBlock45.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock45, "UiLabel"));
            _button44.Content = _textBlock45;
            _dockPanel42.AddChild(_button44);
            return _dockPanel42;
        }, SectionItemViewModel);
        t.Set("LedgerSectionItemTemplate", _tmpl41);
        return t;
    }
    get LedgerTable() { return this.Resolve("LedgerTable"); }
    set LedgerTable(v) { this.Set("LedgerTable", v); }
    get LedgerTableRowTemplate() { return this.Resolve("LedgerTableRowTemplate"); }
    set LedgerTableRowTemplate(v) { this.Set("LedgerTableRowTemplate", v); }
    get LedgerTableRow() { return this.Resolve("LedgerTableRow"); }
    set LedgerTableRow(v) { this.Set("LedgerTableRow", v); }
    get LedgerTableList() { return this.Resolve("LedgerTableList"); }
    set LedgerTableList(v) { this.Set("LedgerTableList", v); }
    get LedgerPlainRowTemplate() { return this.Resolve("LedgerPlainRowTemplate"); }
    set LedgerPlainRowTemplate(v) { this.Set("LedgerPlainRowTemplate", v); }
    get LedgerPlainRow() { return this.Resolve("LedgerPlainRow"); }
    set LedgerPlainRow(v) { this.Set("LedgerPlainRow", v); }
    get LedgerPlainList() { return this.Resolve("LedgerPlainList"); }
    set LedgerPlainList(v) { this.Set("LedgerPlainList", v); }
    get LedgerColumns() { return this.Resolve("LedgerColumns"); }
    set LedgerColumns(v) { this.Set("LedgerColumns", v); }
    get LedgerHeader() { return this.Resolve("LedgerHeader"); }
    set LedgerHeader(v) { this.Set("LedgerHeader", v); }
    get LedgerLinkHeader() { return this.Resolve("LedgerLinkHeader"); }
    set LedgerLinkHeader(v) { this.Set("LedgerLinkHeader", v); }
    get LedgerSectionTitle() { return this.Resolve("LedgerSectionTitle"); }
    set LedgerSectionTitle(v) { this.Set("LedgerSectionTitle", v); }
    get LedgerCard() { return this.Resolve("LedgerCard"); }
    set LedgerCard(v) { this.Set("LedgerCard", v); }
    get LedgerSectionItemTemplate() { return this.Resolve("LedgerSectionItemTemplate"); }
    set LedgerSectionItemTemplate(v) { this.Set("LedgerSectionItemTemplate", v); }
}
