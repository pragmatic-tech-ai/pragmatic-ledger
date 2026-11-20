/** A campaign registrations are attributed to (promotions reuse invitations). */
export class CampaignRecord
{
    public constructor(public readonly CampaignId: string, public readonly Name: string, public readonly CreatedAt: Date)
    {
    }
}

/** An invitation code of a campaign: optionally capped in uses and expiring. */
export class InvitationCodeRecord
{
    public constructor(
        public readonly Code: string,
        public readonly CampaignId: string,
        public readonly MaxUses: number | null,
        public readonly Uses: number,
        public readonly ExpiresAt: Date | null,
        public readonly CreatedAt: Date)
    {
    }

    /** Whether a registration at `now` may use the code. */
    public Accepts(now: Date): boolean
    {
        const usable = this.MaxUses === null || this.Uses < this.MaxUses
        const current = this.ExpiresAt === null || now.getTime() < this.ExpiresAt.getTime()
        return usable && current
    }
}
