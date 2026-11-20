// The form of an identifier staff type, with the rule in words: the hint a
// form shows under the field, and the error a bad value gets before it is
// sent. The patterns are the server's (the contracts' ClientKinds.IdPattern
// and RegisterClientRequest.CodePattern), copied because the UI does not
// depend on the contracts; tests/id-rules.test.ts keeps them equal.
export class LedgerIdRule
{
    // Campaign and plan ids.
    public static readonly Id = new LedgerIdRule(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, 'Ids',
        'use lowercase letters, digits and hyphens, starting and ending with a letter or digit (at most 63 characters), e.g. spring-2027')

    // Invitation codes.
    public static readonly InvitationCode = new LedgerIdRule(/^[A-Za-z0-9-]{1,64}$/, 'Codes',
        'use letters, digits and hyphens (at most 64 characters), e.g. LAUNCH-2027')

    private static readonly LabelSeparator = ': '
    private static readonly Period = '.'
    private static readonly Space = ' '

    // `noun` names what the hint is about ("Ids", "Codes").
    private constructor(public readonly Pattern: RegExp, private readonly noun: string, public readonly Description: string)
    {
    }

    // The hint shown with a field: "Ids use lowercase letters, ...".
    public get Hint(): string
    {
        return this.noun + LedgerIdRule.Space + this.Description + LedgerIdRule.Period
    }

    // `value` (trimmed) when it follows the rule; else throws "<label>: <rule>.".
    public Check(label: string, value: string): string
    {
        const trimmed = value.trim()
        if (!this.Pattern.test(trimmed))
        {
            throw new Error(label + LedgerIdRule.LabelSeparator + this.Description + LedgerIdRule.Period)
        }
        return trimmed
    }
}
