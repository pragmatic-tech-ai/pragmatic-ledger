import type { PlanLimits } from '../../api/ledger-wire.js'

// The plan editor's limits text: one "name=integer" per line; blank lines are
// skipped. Parse throws naming the first line it cannot read.
export class PlanLimitsText
{
    private static readonly LinePattern = /^([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(-?\d+)$/
    private static readonly LineBreak = /\r?\n/
    private static readonly LinePrefix = 'Limits line '
    private static readonly BadLine = ': expected name=integer, got "'
    private static readonly Duplicate = ': duplicate limit "'
    private static readonly Quote = '"'

    public static Parse(text: string): PlanLimits
    {
        const limits: Record<string, number> = {}
        const lines = text.split(PlanLimitsText.LineBreak)
        for (let i = 0; i < lines.length; i++)
        {
            const line = lines[i].trim()
            if (line.length === 0)
            {
                continue
            }
            const match = PlanLimitsText.LinePattern.exec(line)
            if (match === null)
            {
                throw new Error(PlanLimitsText.LinePrefix + (i + 1) + PlanLimitsText.BadLine + line + PlanLimitsText.Quote)
            }
            const name = match[1]
            if (Object.hasOwn(limits, name))
            {
                throw new Error(PlanLimitsText.LinePrefix + (i + 1) + PlanLimitsText.Duplicate + name + PlanLimitsText.Quote)
            }
            limits[name] = Number.parseInt(match[2], 10)
        }
        return limits
    }
}
