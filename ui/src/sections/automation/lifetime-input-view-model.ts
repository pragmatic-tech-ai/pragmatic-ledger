import { Observable, ObservableCollection } from '@pragmatic-tech-ai/mural/runtime'
import { Disposable, type IDisposable } from '@pragmatic-tech-ai/todl-runtime'
import { OptionViewModel } from '../../shell/option-view-model.js'

// A lifetime edited as a whole number and a unit (minutes, hours or days), validated to a millisecond range. Ms is the
// value the policy document carries; IsValid is true only for a positive whole number whose milliseconds fall in range.
export class LifetimeInputViewModel extends Observable
{
    public static readonly Minutes = 'minutes'
    public static readonly Hours = 'hours'
    public static readonly Days = 'days'
    private static readonly ValueProperty = 'Value'
    private static readonly ValueTextProperty = 'ValueText'
    private static readonly UnitProperty = 'Unit'
    private static readonly SelectedUnitOptionProperty = 'SelectedUnitOption'
    private static readonly MinutesLabel = 'minutes'
    private static readonly HoursLabel = 'hours'
    private static readonly DaysLabel = 'days'
    private static readonly MinuteMs = 60 * 1000
    private static readonly HourMs = 60 * 60 * 1000
    private static readonly DayMs = 24 * 60 * 60 * 1000
    private static readonly EmptyText = ''
    private static readonly PerUnitMs: ReadonlyMap<string, number> = new Map([
        [LifetimeInputViewModel.Minutes, LifetimeInputViewModel.MinuteMs],
        [LifetimeInputViewModel.Hours, LifetimeInputViewModel.HourMs],
        [LifetimeInputViewModel.Days, LifetimeInputViewModel.DayMs],
    ])
    // Largest first, so FromMs prefers days, then hours, then minutes.
    private static readonly UnitsLargestFirst: readonly string[] = [LifetimeInputViewModel.Days, LifetimeInputViewModel.Hours, LifetimeInputViewModel.Minutes]

    private readonly units = new ObservableCollection<OptionViewModel<string>>()
    private value: number
    private unit: string

    public constructor(private readonly minMs: number, private readonly maxMs: number, value: number = 1, unit: string = LifetimeInputViewModel.Hours)
    {
        super()
        this.value = value
        this.unit = unit
        this.units.Add(new OptionViewModel(LifetimeInputViewModel.Minutes, LifetimeInputViewModel.MinutesLabel))
        this.units.Add(new OptionViewModel(LifetimeInputViewModel.Hours, LifetimeInputViewModel.HoursLabel))
        this.units.Add(new OptionViewModel(LifetimeInputViewModel.Days, LifetimeInputViewModel.DaysLabel))
    }

    // Builds an input from a millisecond lifetime, choosing the largest unit it divides evenly into.
    public static FromMs(minMs: number, maxMs: number, ms: number): LifetimeInputViewModel
    {
        for (const unit of LifetimeInputViewModel.UnitsLargestFirst)
        {
            const perUnit = LifetimeInputViewModel.PerUnitMs.get(unit) as number
            if (ms % perUnit === 0)
            {
                return new LifetimeInputViewModel(minMs, maxMs, ms / perUnit, unit)
            }
        }
        return new LifetimeInputViewModel(minMs, maxMs, ms / LifetimeInputViewModel.MinuteMs, LifetimeInputViewModel.Minutes)
    }

    public get Value(): number
    {
        return this.value
    }

    public set Value(next: number)
    {
        const old = this.value
        if (old === next)
        {
            return
        }
        const oldText = this.ValueText
        this.value = next
        this.RaisePropertyChanged(LifetimeInputViewModel.ValueProperty, old, next)
        this.RaisePropertyChanged(LifetimeInputViewModel.ValueTextProperty, oldText, this.ValueText)
    }

    // The value as the text box edits it: a blank or non-numeric entry parses to NaN, which IsValid rejects.
    public get ValueText(): string
    {
        return Number.isNaN(this.value) ? LifetimeInputViewModel.EmptyText : String(this.value)
    }

    public set ValueText(text: string)
    {
        this.Value = text.trim() === LifetimeInputViewModel.EmptyText ? Number.NaN : Number(text)
    }

    public get Unit(): string
    {
        return this.unit
    }

    public set Unit(next: string)
    {
        const old = this.unit
        if (old === next)
        {
            return
        }
        const oldOption = this.SelectedUnitOption
        this.unit = next
        this.RaisePropertyChanged(LifetimeInputViewModel.UnitProperty, old, next)
        this.RaisePropertyChanged(LifetimeInputViewModel.SelectedUnitOptionProperty, oldOption, this.SelectedUnitOption)
    }

    public get Units(): ObservableCollection<OptionViewModel<string>>
    {
        return this.units
    }

    public get SelectedUnitOption(): OptionViewModel<string> | undefined
    {
        return this.units.ToArray().find(option => option.Value === this.unit)
    }

    public set SelectedUnitOption(value: OptionViewModel<string> | undefined)
    {
        if (value !== undefined)
        {
            this.Unit = value.Value
        }
    }

    public get Ms(): number
    {
        return this.value * (LifetimeInputViewModel.PerUnitMs.get(this.unit) ?? 0)
    }

    public get IsValid(): boolean
    {
        return Number.isInteger(this.value) && this.value > 0 && this.Ms >= this.minMs && this.Ms <= this.maxMs
    }

    // Notifies when the value or the unit changes (so a page can re-evaluate a guard such as CanSave as the operator
    // types); disposing the handle releases both subscriptions.
    public OnChanged(listener: () => void): IDisposable
    {
        const value = this.PropertyChanged(LifetimeInputViewModel.ValueProperty).subscribe(listener)
        const unit = this.PropertyChanged(LifetimeInputViewModel.UnitProperty).subscribe(listener)
        return new Disposable(() => { value.dispose(); unit.dispose() })
    }
}
