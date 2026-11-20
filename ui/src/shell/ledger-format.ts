import type { PlanLimits } from '../api/ledger-wire.js'

// How the pages print wire values: ISO timestamps as UTC "YYYY-MM-DD HH:MM",
// absent values as a dash, plan limits as "name=value" pairs.
export class LedgerFormat
{
    public static readonly None = '-'

    private static readonly DateTimeSeparator = 'T'
    private static readonly Space = ' '
    private static readonly MinuteEnd = 16
    private static readonly LimitSeparator = '='
    private static readonly PairSeparator = ', '
    private static readonly LineSeparator = '\n'
    private static readonly YesText = 'yes'
    private static readonly NoText = 'no'

    // An ISO timestamp as "2026-11-20 14:03" (UTC); an unreadable one as sent; null as a dash.
    public static Timestamp(iso: string | null): string
    {
        if (iso === null || iso.length === 0)
        {
            return LedgerFormat.None
        }
        const at = new Date(iso)
        if (Number.isNaN(at.getTime()))
        {
            return iso
        }
        return at.toISOString().slice(0, LedgerFormat.MinuteEnd).replace(LedgerFormat.DateTimeSeparator, LedgerFormat.Space)
    }

    public static OrNone(value: string | null | undefined): string
    {
        return value === null || value === undefined || value.length === 0 ? LedgerFormat.None : value
    }

    public static YesNo(value: boolean): string
    {
        return value ? LedgerFormat.YesText : LedgerFormat.NoText
    }

    // "seats=5, projects=10"; a dash when there are none.
    public static LimitsInline(limits: PlanLimits): string
    {
        const pairs = LedgerFormat.Pairs(limits)
        return pairs.length === 0 ? LedgerFormat.None : pairs.join(LedgerFormat.PairSeparator)
    }

    // One "name=value" per line, the plan editor's text.
    public static LimitsLines(limits: PlanLimits): string
    {
        return LedgerFormat.Pairs(limits).join(LedgerFormat.LineSeparator)
    }

    private static Pairs(limits: PlanLimits): string[]
    {
        return Object.keys(limits).sort().map(name => name + LedgerFormat.LimitSeparator + limits[name])
    }
}
