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

/** A customer admin staff named by email only, before the ledger knows their central-login subject: bound to the
 *  subject (and then a CustomerAdminRecord) the first time a central-login account with this verified email and issuer
 *  calls the ledger. The email is kept lowercase; it names nobody in a statement while pending. */
export class PendingAdminRecord
{
    public constructor(public readonly ClientId: string, public readonly Issuer: string, public readonly Email: string, public readonly AddedAt: Date)
    {
    }

    /** The form an email is kept and compared in: trimmed and lowercased whole (the central login treats addresses
     *  case-insensitively). Binding a pending admin is the one place the ledger compares an email; a bound admin is
     *  identified by issuer + subject only, as the contract says. */
    public static NormalEmail(email: string): string
    {
        return email.trim().toLowerCase()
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
