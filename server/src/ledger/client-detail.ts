import type { ClientRecord, CustomerAdminRecord, PendingAdminRecord, PersonRecord } from '../domain/client-records.js'
import type { SubscriptionRecord } from '../domain/subscription-record.js'
import type { EntitlementRecord, GrantRecord, HoldRecord } from '../domain/entitlement-record.js'
import type { StatementOutboxEntry } from '../domain/statement-outbox-entry.js'
import type { PaymentReferenceRecord } from '../domain/payment-reference.js'

/** Everything the ledger holds about one client, for staff. */
export class ClientDetail
{
    public constructor(
        public readonly Client: ClientRecord,
        public readonly Admins: readonly CustomerAdminRecord[],
        public readonly PendingAdmins: readonly PendingAdminRecord[],
        public readonly People: readonly PersonRecord[],
        public readonly Subscription: SubscriptionRecord | null,
        public readonly Entitlement: EntitlementRecord | null,
        public readonly Grant: GrantRecord | null,
        public readonly Hold: HoldRecord | null,
        public readonly Statements: readonly StatementOutboxEntry[],
        public readonly References: readonly PaymentReferenceRecord[])
    {
    }
}

/** One row of the clients list. */
export class ClientSummary
{
    public constructor(
        public readonly Client: ClientRecord,
        public readonly Subscription: SubscriptionRecord | null,
        public readonly Entitlement: EntitlementRecord | null)
    {
    }
}

/** A person with the name of their client. */
export class PersonSummary
{
    public constructor(public readonly Person: PersonRecord, public readonly ClientName: string)
    {
    }
}

/** An entitlement with its client's name and whether its newest statement reached the platform. */
export class EntitlementSummary
{
    public constructor(public readonly Entitlement: EntitlementRecord, public readonly ClientName: string, public readonly Delivered: boolean)
    {
    }
}
