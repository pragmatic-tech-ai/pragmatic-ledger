import type { CentralLoginSubject, ClientKind } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'

/** One client of the ledger: an organisation or a person, one model for both (the kind matters only for paying, which
 *  Paddle handles). It came through a campaign or invitation code when it registered with one. */
export class ClientRecord
{
    public constructor(
        public readonly ClientId: string,
        public readonly Kind: ClientKind,
        public readonly Name: string,
        public readonly CampaignId: string | null,
        public readonly InvitationCode: string | null,
        public readonly CreatedAt: Date)
    {
    }
}

/** A customer admin of a client: a central-login subject (issuer + subject; the email is informational). */
export class CustomerAdminRecord
{
    public constructor(public readonly ClientId: string, public readonly Subject: CentralLoginSubject, public readonly AddedAt: Date)
    {
    }
}

/** A person our staff keep on record for a client (a contact; not a sign-in). */
export class PersonRecord
{
    public constructor(
        public readonly PersonId: string,
        public readonly ClientId: string,
        public readonly Name: string,
        public readonly Email: string,
        public readonly Role: string,
        public readonly AddedAt: Date)
    {
    }
}
