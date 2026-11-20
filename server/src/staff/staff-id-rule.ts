import { BadRequestProblem } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { JsonFields } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ClientKinds } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { RegisterClientRequest } from '@pragmatic-tech-ai/pragmatic-ledger-contract'

/**
 * The form of an identifier staff type (a campaign or plan id, an invitation code), with the rule in words: a value
 * that does not match is refused naming the member and the rule ("body.CampaignId: use lowercase letters, ..."),
 * not the bare "is not in the expected format". The patterns are the contracts' own.
 */
export class StaffIdRule
{
    /** Campaign and plan ids: ClientKinds.IdPattern. */
    public static readonly Id = new StaffIdRule(ClientKinds.IdPattern,
        'use lowercase letters, digits and hyphens, starting and ending with a letter or digit (at most 63 characters), e.g. spring-2027')

    /** Invitation codes: RegisterClientRequest.CodePattern. */
    public static readonly InvitationCode = new StaffIdRule(RegisterClientRequest.CodePattern,
        'use letters, digits and hyphens (at most 64 characters), e.g. LAUNCH-2027')

    private static readonly PathSeparator = '.'
    private static readonly ReasonSeparator = ': '

    private constructor(private readonly pattern: RegExp, public readonly Description: string)
    {
    }

    /** The member `name` of `fields`: a string following this rule (the pattern bounds its length), or a 400 naming
     *  the member and the rule. */
    public Read(fields: JsonFields, name: string): string
    {
        const value = fields.String(name)
        if (!this.pattern.test(value))
        {
            throw new BadRequestProblem(fields.Path + StaffIdRule.PathSeparator + name + StaffIdRule.ReasonSeparator + this.Description)
        }
        return value
    }
}
