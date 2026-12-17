import type { ClientRecord, CustomerAdminRecord, PendingAdminRecord, PersonRecord } from '../domain/client-records.js'
import type { TenantRecord } from '../domain/tenant-records.js'
import type { SubscriptionRecord } from '../domain/subscription-record.js'
import type { EntitlementRecord, GrantRecord, HoldRecord } from '../domain/entitlement-record.js'
import type { ClientCapRecord, ClientEntitlementRecord, ClientHoldRecord } from '../domain/client-scope-records.js'
import type { StatementOutboxEntry } from '../domain/statement-outbox-entry.js'
import type { PaymentReferenceRecord } from '../domain/payment-reference.js'

/** Everything the ledger holds about one tenant's commercial record, for staff. */
export class TenantDetail
{
    public constructor(
        public readonly Tenant: TenantRecord,
        public readonly Subscription: SubscriptionRecord | null,
        public readonly Entitlement: EntitlementRecord | null,
        public readonly Grant: GrantRecord | null,
        public readonly Hold: HoldRecord | null,
        public readonly Statements: readonly StatementOutboxEntry[])
    {
    }
}

/** Everything the ledger holds about one client, for staff: the client identity and admins, the client-scope cap,
 *  hold, entitlement and statements, and one TenantDetail per tenant the client owns. */
export class ClientDetail
{
    public constructor(
        public readonly Client: ClientRecord,
        public readonly Admins: readonly CustomerAdminRecord[],
        public readonly PendingAdmins: readonly PendingAdminRecord[],
        public readonly People: readonly PersonRecord[],
        public readonly Cap: ClientCapRecord | null,
        public readonly ClientHold: ClientHoldRecord | null,
        public readonly ClientEntitlement: ClientEntitlementRecord | null,
        public readonly ClientStatements: readonly StatementOutboxEntry[],
        public readonly Tenants: readonly TenantDetail[],
        public readonly References: readonly PaymentReferenceRecord[])
    {
    }
}

/** One row of the clients list: the client, its cap and client-scope entitlement, and how many tenants it owns. */
export class ClientSummary
{
    public constructor(
        public readonly Client: ClientRecord,
        public readonly Cap: ClientCapRecord | null,
        public readonly ClientEntitlement: ClientEntitlementRecord | null,
        public readonly TenantCount: number)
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

/** A tenant entitlement with its client's name and whether its newest statement reached the platform. */
export class EntitlementSummary
{
    public constructor(public readonly Entitlement: EntitlementRecord, public readonly ClientName: string, public readonly Delivered: boolean)
    {
    }
}
