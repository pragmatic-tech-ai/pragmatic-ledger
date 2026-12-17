import { randomUUID } from 'node:crypto'
import { CentralLoginSubject, ClientEntitlementStatement, ClientKind, EntitlementLimit, EntitlementLimits, EntitlementScope, EntitlementState, TenantEntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { ClientView, LedgerApiError, LedgerErrorCode, SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import type { RegisterClientRequest } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import type { SqlLedgerStore } from '../store/sql-ledger-store.js'
import { ClientRecord, CustomerAdminRecord, PendingAdminRecord, PersonRecord } from '../domain/client-records.js'
import { ClientIdAllocator } from '../domain/client-id-allocator.js'
import { PlanRecord } from '../domain/plan-record.js'
import { SubscriptionRecord } from '../domain/subscription-record.js'
import { EntitlementRecord, GrantRecord, HoldRecord } from '../domain/entitlement-record.js'
import { TenantRecord } from '../domain/tenant-records.js'
import { ClientCapRecord, ClientHoldRecord, ClientEntitlementRecord } from '../domain/client-scope-records.js'
import { EntitlementPolicy } from '../domain/entitlement-policy.js'
import type { EntitlementTerms } from '../domain/entitlement-policy.js'
import { CampaignRecord, InvitationCodeRecord } from '../domain/campaign-records.js'
import { PaymentReferenceKind, PaymentReferenceRecord } from '../domain/payment-reference.js'
import { OutboxState, StatementOutboxEntry } from '../domain/statement-outbox-entry.js'
import { ClientDetail, ClientSummary, EntitlementSummary, PersonSummary, TenantDetail } from './client-detail.js'
import type { CheckoutStarted, IOutboxNotifier, SubscriptionUpdate, TransactionUpdate } from './ledger-inputs.js'
import { SerialQueue } from './serial-queue.js'
import { StaffErrorCode, StaffProblem } from './staff-problem.js'

/** A plan as staff declare it. */
export interface PlanDeclaration
{
    PlanId: string
    Name: string
    Description: string
    Limits: EntitlementLimits
    PaddlePriceId: string | null
    Offered: boolean
}

/** A new invitation code. */
export interface CodeDeclaration
{
    Code: string
    MaxUses: number | null
    ExpiresAt: Date | null
}

/** The commercial scopes a change restates: tenants (their plan/sub/tenant-hold) and clients (their cap/client-hold). */
interface RestateScopes
{
    Tenants?: readonly string[]
    Clients?: readonly string[]
}

/**
 * The commercial record: clients of either kind, their customer admins and people, the tenants they own, plans,
 * subscriptions (from Paddle), grants and holds, the entitlement derived from them and the statements that carry it to
 * the platform admin console. The billable/metered unit is the **tenant** (its own plan, subscription, grant,
 * tenant-hold and tenant-scope statement); the **client** keeps the payer (one Paddle customer), the customer admins,
 * a client-wide `tenants` cap and an account-wide hold, stated at the client scope. Every change runs in one store
 * transaction, one at a time (the ledger is one process); a change that alters what a statement would say writes the
 * next statement version into the outbox in the same transaction, and the notifier is told once it committed.
 */
export class LedgerService
{
    /** The client of our own company: kept as `pragmatic` so the existing tenant and hive records keep working. */
    public static readonly PragmaticClientId = 'pragmatic'
    public static readonly PragmaticClientName = 'Pragmatic'
    /** The `pragmatic` client's own tenant. Its id equals the client id, the migration's primary-tenant convention. */
    public static readonly PragmaticTenantId = 'pragmatic'
    public static readonly InternalPlanId = 'internal'
    private static readonly InternalPlanName = 'Internal'
    private static readonly InternalPlanDescription = 'Our own use of the platform: granted, never bought.'
    /** No "unlimited" exists (D2 ruling 6): the internal plan and the pragmatic cap state a large number. */
    private static readonly InternalLimit = 1000
    /** The internal plan is a tenant plan: its limits are the per-tenant budget. The `tenants` cap is client-scope. */
    private static readonly InternalLimitNames: readonly EntitlementLimit[] = [EntitlementLimit.Hives, EntitlementLimit.VerifiedDomains]
    private static readonly PragmaticCap = 1000
    /** The tenant cap a migrated client gets when its old plan named no `tenants` limit (deny-by-default elsewhere). */
    private static readonly DefaultClientCap = 1
    private static readonly MaxIdAttempts = 1000
    private static readonly IdExhaustedMessage = 'no free client id for this name'

    private readonly queue = new SerialQueue()

    public constructor(
        private readonly store: SqlLedgerStore,
        private readonly notifier: IOutboxNotifier,
        private readonly now: () => Date = () => new Date())
    {
    }

    // --- customers (ledger internal API)

    /** Registers a client with `customer` as its first admin. */
    public RegisterClient(customer: CentralLoginSubject, request: RegisterClientRequest): Promise<ClientRecord>
    {
        return this.Change(async store =>
        {
            if (await store.ClientOfAdmin(customer) !== null)
            {
                throw new LedgerApiError(LedgerErrorCode.AlreadyRegistered)
            }
            let campaignId: string | null = null
            if (request.Code !== null)
            {
                const code = await store.Code(request.Code)
                if (code === null || !code.Accepts(this.now()) || !(await store.UseCode(code.Code)))
                {
                    throw new LedgerApiError(LedgerErrorCode.InvalidCode)
                }
                campaignId = code.CampaignId
            }
            const client = new ClientRecord(await this.FreeClientId(store, request.Name), request.Kind, request.Name, campaignId, request.Code, this.now())
            await store.InsertClient(client)
            await store.InsertAdmin(new CustomerAdminRecord(client.ClientId, customer, this.now()))
            return client
        })
    }

    /** The client `customer` administers, or null. */
    public async ClientOf(customer: CentralLoginSubject): Promise<ClientRecord | null>
    {
        const clientId = await this.store.ClientOfAdmin(customer)
        return clientId === null ? null : this.store.Client(clientId)
    }

    /** The customer's view of a client (its billed tenant's subscription; the cabinet bills the primary tenant). */
    public async ViewOf(client: ClientRecord): Promise<ClientView>
    {
        const admins = await this.store.AdminsOf(client.ClientId)
        const subscription = await this.Subscription(client.ClientId)
        return new ClientView(client.ClientId, client.Kind, client.Name, admins.map(admin => admin.Subject), subscription?.ToView() ?? null)
    }

    /** The client's subscription on its billed (primary) tenant: the one the cabinet shows and cancels. */
    public async Subscription(clientId: string): Promise<SubscriptionRecord | null>
    {
        const primary = await this.PrimaryTenantOf(this.store, clientId)
        return primary === null ? null : this.store.Subscription(primary.TenantId)
    }

    public async OfferedPlans(): Promise<readonly PlanRecord[]>
    {
        return (await this.store.Plans()).filter(plan => plan.Offered)
    }

    public Plan(planId: string): Promise<PlanRecord | null>
    {
        return this.store.Plan(planId)
    }

    /** A checkout opened at Paddle for one tenant of a client: pending until Paddle reports it. A live subscription is
     *  never overwritten (the caller refused already-subscribed before opening the checkout). The tenant must be one of
     *  the client's. */
    public RecordCheckout(clientId: string, tenantId: string, planId: string, checkout: CheckoutStarted): Promise<void>
    {
        return this.Change(async store =>
        {
            const tenant = await store.Tenant(tenantId)
            if (tenant === null || tenant.ClientId !== clientId)
            {
                throw new LedgerApiError(LedgerErrorCode.NoClient)
            }
            const existing = await store.Subscription(tenantId)
            if (existing !== null && existing.IsLive)
            {
                throw new LedgerApiError(LedgerErrorCode.AlreadySubscribed)
            }
            const at = this.now()
            await store.UpsertSubscription(new SubscriptionRecord(tenantId, clientId, planId, SubscriptionState.Pending, null, checkout.PaddleCustomerId ?? existing?.PaddleCustomerId ?? null, checkout.TransactionId, null, null, existing?.LastEventAt ?? null, at))
            await store.AddReference(new PaymentReferenceRecord(clientId, PaymentReferenceKind.Transaction, checkout.TransactionId, null, at))
            if (checkout.PaddleCustomerId !== null)
            {
                await store.AddReference(new PaymentReferenceRecord(clientId, PaymentReferenceKind.Customer, checkout.PaddleCustomerId, null, at))
            }
        }, { Tenants: [tenantId] })
    }

    // --- Paddle

    /** Applies what Paddle says about a subscription to the tenant it bills. Answers the client it applied to, or null
     *  when it was a redelivered event, an event older than the last one applied, or a subscription of no tenant of
     *  ours. The billed tenant is the subscription's own (when on record), else the tenant its checkout named in custom
     *  data, else the client's primary tenant. */
    public ApplySubscription(update: SubscriptionUpdate): Promise<string | null>
    {
        let tenantId: string | null = null
        return this.Change(async store =>
        {
            const existing = await this.SubscriptionFor(store, update)
            const clientId = existing?.ClientId ?? await this.KnownClient(store, update.ClientIdHint)
            if (update.EventId !== null && !(await store.RecordEvent(update.EventId, update.EventType, update.OccurredAt, this.now(), clientId)))
            {
                return null
            }
            if (clientId === null)
            {
                return null
            }
            if (existing !== null)
            {
                tenantId = existing.TenantId
            }
            else
            {
                tenantId = await this.BilledTenantId(store, clientId, update.TenantIdHint)
                if (tenantId === null)
                {
                    return null
                }
            }
            const current = existing ?? await store.Subscription(tenantId)
            const lastEventAt = current?.LastEventAt ?? null
            if (update.FromReply !== true && lastEventAt !== null && update.OccurredAt.getTime() < lastEventAt.getTime())
            {
                return null
            }
            const planId = await this.PlanOf(store, update, current)
            const at = this.now()
            await store.UpsertSubscription(new SubscriptionRecord(tenantId, clientId, planId, update.State, update.PaddleSubscriptionId, update.PaddleCustomerId ?? current?.PaddleCustomerId ?? null, update.TransactionId ?? current?.PaddleTransactionId ?? null, update.CurrentPeriodEnd, update.CancelsAt, update.FromReply === true ? lastEventAt : update.OccurredAt, at))
            await store.AddReference(new PaymentReferenceRecord(clientId, PaymentReferenceKind.Subscription, update.PaddleSubscriptionId, update.EventType, at))
            if (update.PaddleCustomerId !== null)
            {
                await store.AddReference(new PaymentReferenceRecord(clientId, PaymentReferenceKind.Customer, update.PaddleCustomerId, update.EventType, at))
            }
            for (const priceId of update.PriceIds)
            {
                await store.AddReference(new PaymentReferenceRecord(clientId, PaymentReferenceKind.Price, priceId, update.EventType, at))
            }
            return clientId
        }, () => ({ Tenants: tenantId === null ? [] : [tenantId] }))
    }

    /** Keeps the reference of a transaction Paddle reports (paid, completed). Answers the client, or null. */
    public ApplyTransaction(update: TransactionUpdate): Promise<string | null>
    {
        return this.Change(async store =>
        {
            const bySubscription = update.PaddleSubscriptionId === null ? null : await store.SubscriptionByPaddleId(update.PaddleSubscriptionId)
            const byTransaction = bySubscription ?? await store.SubscriptionByTransaction(update.TransactionId)
            const clientId = byTransaction?.ClientId ?? await this.KnownClient(store, update.ClientIdHint)
            if (!(await store.RecordEvent(update.EventId, update.EventType, update.OccurredAt, this.now(), clientId)) || clientId === null)
            {
                return null
            }
            await store.AddReference(new PaymentReferenceRecord(clientId, PaymentReferenceKind.Transaction, update.TransactionId, update.EventType, this.now()))
            return clientId
        })
    }

    // --- staff

    public async Summaries(): Promise<readonly ClientSummary[]>
    {
        const summaries: ClientSummary[] = []
        for (const client of await this.store.Clients())
        {
            summaries.push(new ClientSummary(client, await this.store.ClientCap(client.ClientId), await this.store.ClientEntitlement(client.ClientId), (await this.store.TenantsOf(client.ClientId)).length))
        }
        return summaries
    }

    public async Detail(clientId: string): Promise<ClientDetail>
    {
        const store = this.store
        const client = await this.RequireClient(store, clientId)
        const tenants: TenantDetail[] = []
        for (const tenant of await store.TenantsOf(clientId))
        {
            tenants.push(new TenantDetail(
                tenant,
                await store.Subscription(tenant.TenantId),
                await store.Entitlement(tenant.TenantId),
                await store.Grant(tenant.TenantId),
                await store.Hold(tenant.TenantId),
                await store.StatementsOf(EntitlementScope.Tenant, tenant.TenantId)))
        }
        return new ClientDetail(
            client,
            await store.AdminsOf(clientId),
            await store.PendingAdminsOf(clientId),
            await store.PeopleOf(clientId),
            await store.ClientCap(clientId),
            await store.ClientHold(clientId),
            await store.ClientEntitlement(clientId),
            await store.StatementsOf(EntitlementScope.Client, clientId),
            tenants,
            await store.ReferencesOf(clientId))
    }

    public CreateClient(kind: ClientKind, name: string): Promise<ClientRecord>
    {
        return this.Change(async store =>
        {
            const client = new ClientRecord(await this.FreeClientId(store, name), kind, name, null, null, this.now())
            await store.InsertClient(client)
            return client
        })
    }

    /** Opens a tenant's commercial record on the client's behalf (D1): the console creates the operational tenant,
     *  then calls this. Idempotent for the same client; a tenant id already registered to another client is refused.
     *  A freshly registered tenant has no plan, so it issues no statement until one is granted or subscribed. */
    public RegisterTenant(clientId: string, tenantId: string, name: string): Promise<TenantRecord>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            const existing = await store.Tenant(tenantId)
            if (existing !== null)
            {
                if (existing.ClientId !== clientId)
                {
                    throw new StaffProblem(StaffErrorCode.TenantTaken)
                }
                return existing
            }
            const tenant = new TenantRecord(tenantId, clientId, name, this.now())
            await store.InsertTenant(tenant)
            return tenant
        }, { Tenants: [tenantId] })
    }

    public AddAdmin(clientId: string, subject: CentralLoginSubject): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            if (await store.ClientOfAdmin(subject) !== null)
            {
                throw new StaffProblem(StaffErrorCode.AdminTaken)
            }
            await store.InsertAdmin(new CustomerAdminRecord(clientId, subject, this.now()))
            await store.DeletePendingAdminAnywhere(subject.Issuer, PendingAdminRecord.NormalEmail(subject.Email))
        }, store => this.ClientAndTenants(store, clientId))
    }

    public RemoveAdmin(clientId: string, issuer: string, subject: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            if (!(await store.DeleteAdmin(clientId, issuer, subject)))
            {
                throw new StaffProblem(StaffErrorCode.UnknownAdmin)
            }
        }, store => this.ClientAndTenants(store, clientId))
    }

    /** Names `email` (at `issuer`) a customer admin of the client before the ledger knows their subject: pending until
     *  that account first calls the ledger with the email verified (BindPendingAdmin). One client per pending email. */
    public AddPendingAdmin(clientId: string, issuer: string, email: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            const normal = PendingAdminRecord.NormalEmail(email)
            if (await store.ClientOfAdminEmail(issuer, normal) !== null)
            {
                throw new StaffProblem(StaffErrorCode.AdminTaken)
            }
            if (await store.PendingAdmin(issuer, normal) !== null)
            {
                throw new StaffProblem(StaffErrorCode.AdminPending)
            }
            await store.InsertPendingAdmin(new PendingAdminRecord(clientId, issuer, normal, this.now()))
        })
    }

    public RemovePendingAdmin(clientId: string, issuer: string, email: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            if (!(await store.DeletePendingAdmin(clientId, issuer, PendingAdminRecord.NormalEmail(email))))
            {
                throw new StaffProblem(StaffErrorCode.UnknownPendingAdmin)
            }
        })
    }

    /**
     * Binds the pending admin named by `subject`'s issuer and email (the caller verified that the account owns the
     * email): it becomes a customer admin of its client, which restates the client and its tenants (their first
     * statements may follow). An account that already administers that client just clears the pending entry; one that
     * administers another client stays pending there (one client per admin). Answers the client bound, or null. The
     * common cases (nobody pending under this email, or an account that already administers a client) are reads
     * outside the change queue.
     */
    public async BindPendingAdmin(subject: CentralLoginSubject): Promise<string | null>
    {
        const email = PendingAdminRecord.NormalEmail(subject.Email)
        const waiting = await this.store.PendingAdmin(subject.Issuer, email)
        if (waiting === null)
        {
            return null
        }
        const administered = await this.store.ClientOfAdmin(subject)
        if (administered !== null && administered !== waiting.ClientId)
        {
            return null
        }
        let bound: string | null = null
        return this.Change(async store =>
        {
            const pending = await store.PendingAdmin(subject.Issuer, email)
            if (pending === null)
            {
                return null
            }
            const current = await store.ClientOfAdmin(subject)
            if (current === pending.ClientId)
            {
                await store.DeletePendingAdmin(pending.ClientId, pending.Issuer, pending.Email)
                return null
            }
            if (current !== null)
            {
                return null
            }
            await store.DeletePendingAdmin(pending.ClientId, pending.Issuer, pending.Email)
            await store.InsertAdmin(new CustomerAdminRecord(pending.ClientId, subject, this.now()))
            bound = pending.ClientId
            return pending.ClientId
        }, store => bound === null ? {} : this.ClientAndTenants(store, bound))
    }

    public AddPerson(clientId: string, name: string, email: string, role: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            await store.InsertPerson(new PersonRecord(randomUUID(), clientId, name, email, role, this.now()))
        })
    }

    public RemovePerson(clientId: string, personId: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            if (!(await store.DeletePerson(clientId, personId)))
            {
                throw new StaffProblem(StaffErrorCode.UnknownPerson)
            }
        })
    }

    public async People(): Promise<readonly PersonSummary[]>
    {
        const names = new Map((await this.store.Clients()).map(client => [client.ClientId, client.Name]))
        return (await this.store.People()).map(person => new PersonSummary(person, names.get(person.ClientId) ?? person.ClientId))
    }

    public Plans(): Promise<readonly PlanRecord[]>
    {
        return this.store.Plans()
    }

    /** Creates or updates a plan; the tenants on it are restated with its new limits. */
    public UpsertPlan(declaration: PlanDeclaration): Promise<PlanRecord>
    {
        return this.Change(async store =>
        {
            const plan = new PlanRecord(declaration.PlanId, declaration.Name, declaration.Description, declaration.Limits, declaration.PaddlePriceId, declaration.Offered, this.now())
            await store.UpsertPlan(plan)
            return plan
        }, async store => ({ Tenants: await store.TenantsOnPlan(declaration.PlanId) }))
    }

    /** Grants a plan to a tenant without Paddle (a plan with no price: internal, later free). */
    public GrantPlan(tenantId: string, planId: string): Promise<void>
    {
        return this.Change(async store =>
        {
            const tenant = await this.RequireTenant(store, tenantId)
            const plan = await store.Plan(planId)
            if (plan === null)
            {
                throw new StaffProblem(StaffErrorCode.UnknownPlan)
            }
            if (plan.Purchasable)
            {
                throw new StaffProblem(StaffErrorCode.PlanPurchasable)
            }
            await store.UpsertGrant(new GrantRecord(tenantId, tenant.ClientId, planId, this.now()))
        }, { Tenants: [tenantId] })
    }

    /** Sets the client-wide `tenants` cap (D2), which gates create-tenant at the client scope. */
    public SetCap(clientId: string, tenants: number): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            await store.UpsertClientCap(new ClientCapRecord(clientId, tenants, this.now()))
        }, { Clients: [clientId] })
    }

    /** Holds the whole client (D4): the account-wide kill switch. Suspends the client scope; the console cascades it
     *  to every tenant. */
    public Hold(clientId: string, reason: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            await store.UpsertClientHold(new ClientHoldRecord(clientId, reason, this.now()))
        }, { Clients: [clientId] })
    }

    public Release(clientId: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            await store.DeleteClientHold(clientId)
        }, { Clients: [clientId] })
    }

    /** Holds one tenant: suspends that tenant alone, whatever its plan says, until released. */
    public HoldTenant(tenantId: string, reason: string): Promise<void>
    {
        return this.Change(async store =>
        {
            const tenant = await this.RequireTenant(store, tenantId)
            await store.UpsertHold(new HoldRecord(tenantId, tenant.ClientId, reason, this.now()))
        }, { Tenants: [tenantId] })
    }

    public ReleaseTenant(tenantId: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireTenant(store, tenantId)
            await store.DeleteHold(tenantId)
        }, { Tenants: [tenantId] })
    }

    public async Entitlements(): Promise<readonly EntitlementSummary[]>
    {
        const names = new Map((await this.store.Clients()).map(client => [client.ClientId, client.Name]))
        const summaries: EntitlementSummary[] = []
        for (const entitlement of await this.store.Entitlements())
        {
            const newest = (await this.store.StatementsOf(EntitlementScope.Tenant, entitlement.TenantId))[0]
            const delivered = newest !== undefined && newest.Version === entitlement.Version && newest.State === OutboxState.Delivered
            summaries.push(new EntitlementSummary(entitlement, names.get(entitlement.ClientId) ?? entitlement.ClientId, delivered))
        }
        return summaries
    }

    public async Campaigns(): Promise<readonly [CampaignRecord, readonly InvitationCodeRecord[]][]>
    {
        const campaigns: [CampaignRecord, readonly InvitationCodeRecord[]][] = []
        for (const campaign of await this.store.Campaigns())
        {
            campaigns.push([campaign, await this.store.CodesOf(campaign.CampaignId)])
        }
        return campaigns
    }

    public CreateCampaign(campaignId: string, name: string): Promise<void>
    {
        return this.Change(async store =>
        {
            if (await store.Campaign(campaignId) !== null)
            {
                throw new StaffProblem(StaffErrorCode.CampaignTaken)
            }
            await store.InsertCampaign(new CampaignRecord(campaignId, name, this.now()))
        })
    }

    public AddCode(campaignId: string, declaration: CodeDeclaration): Promise<void>
    {
        return this.Change(async store =>
        {
            if (await store.Campaign(campaignId) === null)
            {
                throw new StaffProblem(StaffErrorCode.UnknownCampaign)
            }
            if (await store.Code(declaration.Code) !== null)
            {
                throw new StaffProblem(StaffErrorCode.CodeTaken)
            }
            await store.InsertCode(new InvitationCodeRecord(declaration.Code, campaignId, declaration.MaxUses, 0, declaration.ExpiresAt, this.now()))
        })
    }

    public Campaign(campaignId: string): Promise<CampaignRecord | null>
    {
        return this.store.Campaign(campaignId)
    }

    public CodesOf(campaignId: string): Promise<readonly InvitationCodeRecord[]>
    {
        return this.store.CodesOf(campaignId)
    }

    // --- seed and backfill

    /** Pragmatic bootstraps like a customer, once: the `pragmatic` client (an organisation) with one tenant on the
     *  internal plan granted, no Paddle subscription, and a client-wide cap. Its first statements go out once staff add
     *  its customer admin. Idempotent. */
    public Seed(): Promise<void>
    {
        return this.Change(async store =>
        {
            if (await store.Plan(LedgerService.InternalPlanId) === null)
            {
                const limits: Record<string, number> = {}
                for (const name of LedgerService.InternalLimitNames)
                {
                    limits[name] = LedgerService.InternalLimit
                }
                await store.UpsertPlan(new PlanRecord(LedgerService.InternalPlanId, LedgerService.InternalPlanName, LedgerService.InternalPlanDescription, EntitlementLimits.Of(limits), null, false, this.now()))
            }
            if (await store.Client(LedgerService.PragmaticClientId) === null)
            {
                await store.InsertClient(new ClientRecord(LedgerService.PragmaticClientId, ClientKind.Organisation, LedgerService.PragmaticClientName, null, null, this.now()))
            }
            if (await store.Tenant(LedgerService.PragmaticTenantId) === null)
            {
                await store.InsertTenant(new TenantRecord(LedgerService.PragmaticTenantId, LedgerService.PragmaticClientId, LedgerService.PragmaticClientName, this.now()))
                await store.UpsertGrant(new GrantRecord(LedgerService.PragmaticTenantId, LedgerService.PragmaticClientId, LedgerService.InternalPlanId, this.now()))
            }
            if (await store.ClientCap(LedgerService.PragmaticClientId) === null)
            {
                await store.UpsertClientCap(new ClientCapRecord(LedgerService.PragmaticClientId, LedgerService.PragmaticCap, this.now()))
            }
        }, { Tenants: [LedgerService.PragmaticTenantId], Clients: [LedgerService.PragmaticClientId] })
    }

    /** Gives every client that has no cap yet one (D5): from its primary tenant's stated `tenants` limit (the old
     *  pooled plan's cap, carried onto the primary tenant by the re-key), else a default. Idempotent; run once at
     *  start after Seed. Answers how many caps it set. */
    public BackfillClientCaps(): Promise<number>
    {
        return this.Change(async store =>
        {
            const withCap = new Set(await store.ClientsWithCap())
            let count = 0
            for (const client of await store.Clients())
            {
                if (withCap.has(client.ClientId))
                {
                    continue
                }
                const primary = (await store.TenantsOf(client.ClientId))[0] ?? null
                const entitlement = primary === null ? null : await store.Entitlement(primary.TenantId)
                const tenants = entitlement?.Limits.Get(EntitlementLimit.Tenants) ?? LedgerService.DefaultClientCap
                await store.UpsertClientCap(new ClientCapRecord(client.ClientId, tenants, this.now()))
                count++
            }
            return count
        }, async store => ({ Clients: (await store.Clients()).map(client => client.ClientId) }))
    }

    // --- the mechanics

    /**
     * Runs one change: queued behind the others, in one transaction; then restates the affected scopes (`affected`:
     * the tenant and client ids to restate, or a function finding them) and tells the notifier when a statement was
     * queued.
     */
    private Change<T>(work: (store: SqlLedgerStore) => Promise<T>, affected?: RestateScopes | ((store: SqlLedgerStore, value: T) => Promise<RestateScopes> | RestateScopes)): Promise<T>
    {
        return this.queue.Run(async () =>
        {
            let queued = false
            const result = await this.store.Transaction(async store =>
            {
                const value = await work(store)
                const scopes = affected === undefined ? {} : typeof affected === 'function' ? await affected(store, value) : affected
                for (const tenantId of scopes.Tenants ?? [])
                {
                    queued = (await this.RestateTenant(store, tenantId)) || queued
                }
                for (const clientId of scopes.Clients ?? [])
                {
                    queued = (await this.RestateClient(store, clientId)) || queued
                }
                return value
            })
            if (queued)
            {
                this.notifier.Notify()
            }
            return result
        })
    }

    /** The client id and all its tenant ids: the scopes to restate when the client's admins change (admins appear in
     *  both the client-scope and every tenant-scope statement). */
    private async ClientAndTenants(store: SqlLedgerStore, clientId: string): Promise<RestateScopes>
    {
        return { Clients: [clientId], Tenants: (await store.TenantsOf(clientId)).map(tenant => tenant.TenantId) }
    }

    /** Derives a tenant's entitlement from its grant ∧ subscription ∧ tenant-hold; when what its statement would say
     *  changed, writes the next version and (when the client has a customer admin to name) queues a tenant-scope
     *  statement. Answers whether a statement was queued. The console cascades a client-hold on top of this. */
    private async RestateTenant(store: SqlLedgerStore, tenantId: string): Promise<boolean>
    {
        const tenant = await store.Tenant(tenantId)
        if (tenant === null)
        {
            return false
        }
        const client = await store.Client(tenant.ClientId)
        if (client === null)
        {
            return false
        }
        const current = await store.Entitlement(tenantId)
        const grant = await store.Grant(tenantId)
        const subscription = await store.Subscription(tenantId)
        const terms = EntitlementPolicy.Derive({
            Grant: grant === null ? null : await store.Plan(grant.PlanId),
            Subscription: subscription,
            SubscriptionPlan: subscription === null ? null : await store.Plan(subscription.PlanId),
            Held: (await store.Hold(tenantId)) !== null,
            Current: current,
        })
        if (terms === null)
        {
            return false
        }
        const admins = (await store.AdminsOf(client.ClientId)).map(admin => admin.Subject)
        const key = LedgerService.TenantContentKey(client, tenant, admins, terms)
        if (current !== null && current.ContentKey === key)
        {
            return false
        }
        const at = this.now()
        const version = (current?.Version ?? 0) + 1
        await store.UpsertEntitlement(new EntitlementRecord(tenantId, client.ClientId, terms.PlanId, terms.State, terms.Limits, version, key, at))
        if (admins.length === 0)
        {
            return false
        }
        const statement = TenantEntitlementStatement.Create({ TenantId: tenantId, ClientId: client.ClientId, PlanId: terms.PlanId, ClientKind: client.Kind, ClientName: client.Name, Admins: admins, Limits: terms.Limits, State: terms.State, Version: version, IssuedAt: at })
        await store.InsertStatement(new StatementOutboxEntry(EntitlementScope.Tenant, tenantId, version, JSON.stringify(statement.ToJson()), OutboxState.Pending, at, null, 0, null))
        await store.SupersedeBefore(EntitlementScope.Tenant, tenantId, version)
        return true
    }

    /** Derives a client's state (suspended by a client-hold, else active) and its `tenants` cap; when what its
     *  client-scope statement would say changed, writes the next version and (when the client has a customer admin to
     *  name) queues a client-scope statement. Answers whether a statement was queued. States nothing for a client with
     *  no cap, no hold and no prior statement (deny-by-default create-tenant until staff set a cap). */
    private async RestateClient(store: SqlLedgerStore, clientId: string): Promise<boolean>
    {
        const client = await store.Client(clientId)
        if (client === null)
        {
            return false
        }
        const current = await store.ClientEntitlement(clientId)
        const cap = await store.ClientCap(clientId)
        const held = (await store.ClientHold(clientId)) !== null
        if (cap === null && !held && current === null)
        {
            return false
        }
        const state = held ? EntitlementState.Suspended : EntitlementState.Active
        const limits = EntitlementLimits.Of({ [EntitlementLimit.Tenants]: cap?.Tenants ?? 0 })
        const admins = (await store.AdminsOf(clientId)).map(admin => admin.Subject)
        const key = LedgerService.ClientContentKey(client, admins, state, limits)
        if (current !== null && current.ContentKey === key)
        {
            return false
        }
        const at = this.now()
        const version = (current?.Version ?? 0) + 1
        await store.UpsertClientEntitlement(new ClientEntitlementRecord(clientId, state, limits, version, key, at))
        if (admins.length === 0)
        {
            return false
        }
        const statement = ClientEntitlementStatement.Create({ ClientId: clientId, ClientKind: client.Kind, ClientName: client.Name, Admins: admins, Limits: limits, State: state, Version: version, IssuedAt: at })
        await store.InsertStatement(new StatementOutboxEntry(EntitlementScope.Client, clientId, version, JSON.stringify(statement.ToJson()), OutboxState.Pending, at, null, 0, null))
        await store.SupersedeBefore(EntitlementScope.Client, clientId, version)
        return true
    }

    /** Everything a tenant-scope statement says besides its version and time, canonically. */
    private static TenantContentKey(client: ClientRecord, tenant: TenantRecord, admins: readonly CentralLoginSubject[], terms: EntitlementTerms): string
    {
        const sortedAdmins = admins.map(admin => [admin.Issuer, admin.Subject, admin.Email]).sort((a, b) => (a.join('\n') < b.join('\n') ? -1 : 1))
        const limits = Object.entries(terms.Limits.ToJson()).sort(([a], [b]) => (a < b ? -1 : 1))
        return JSON.stringify([client.Kind, client.Name, tenant.TenantId, sortedAdmins, terms.PlanId, limits, terms.State])
    }

    /** Everything a client-scope statement says besides its version and time, canonically. */
    private static ClientContentKey(client: ClientRecord, admins: readonly CentralLoginSubject[], state: EntitlementState, limits: EntitlementLimits): string
    {
        const sortedAdmins = admins.map(admin => [admin.Issuer, admin.Subject, admin.Email]).sort((a, b) => (a.join('\n') < b.join('\n') ? -1 : 1))
        const sortedLimits = Object.entries(limits.ToJson()).sort(([a], [b]) => (a < b ? -1 : 1))
        return JSON.stringify([client.Kind, client.Name, sortedAdmins, sortedLimits, state])
    }

    private async FreeClientId(store: SqlLedgerStore, name: string): Promise<string>
    {
        const base = ClientIdAllocator.Base(name)
        for (let attempt = 1; attempt <= LedgerService.MaxIdAttempts; attempt++)
        {
            const candidate = ClientIdAllocator.Candidate(base, attempt)
            if (await store.Client(candidate) === null)
            {
                return candidate
            }
        }
        throw new Error(LedgerService.IdExhaustedMessage)
    }

    private async RequireClient(store: SqlLedgerStore, clientId: string): Promise<ClientRecord>
    {
        const client = await store.Client(clientId)
        if (client === null)
        {
            throw new StaffProblem(StaffErrorCode.UnknownClient)
        }
        return client
    }

    private async RequireTenant(store: SqlLedgerStore, tenantId: string): Promise<TenantRecord>
    {
        const tenant = await store.Tenant(tenantId)
        if (tenant === null)
        {
            throw new StaffProblem(StaffErrorCode.UnknownTenant)
        }
        return tenant
    }

    private async PrimaryTenantOf(store: SqlLedgerStore, clientId: string): Promise<TenantRecord | null>
    {
        return (await store.TenantsOf(clientId))[0] ?? null
    }

    /** The tenant a cabinet checkout bills for a client: its primary (oldest) tenant. The cabinet does not yet select a
     *  tenant, so a client's checkout bills its primary tenant; the console drives per-tenant billing (a later phase). */
    public BilledTenant(clientId: string): Promise<TenantRecord | null>
    {
        return this.PrimaryTenantOf(this.store, clientId)
    }

    /** The tenant a subscription with no record yet bills: the one its checkout named in custom data, when it is a
     *  tenant of this client, else the client's primary tenant. Null when the client has no tenant. */
    private async BilledTenantId(store: SqlLedgerStore, clientId: string, tenantIdHint: string | null): Promise<string | null>
    {
        if (tenantIdHint !== null)
        {
            const hinted = await store.Tenant(tenantIdHint)
            if (hinted !== null && hinted.ClientId === clientId)
            {
                return hinted.TenantId
            }
        }
        return (await this.PrimaryTenantOf(store, clientId))?.TenantId ?? null
    }

    private async KnownClient(store: SqlLedgerStore, clientId: string | null): Promise<string | null>
    {
        return clientId !== null && await store.Client(clientId) !== null ? clientId : null
    }

    private async SubscriptionFor(store: SqlLedgerStore, update: SubscriptionUpdate): Promise<SubscriptionRecord | null>
    {
        const byId = await store.SubscriptionByPaddleId(update.PaddleSubscriptionId)
        if (byId !== null || update.TransactionId === null)
        {
            return byId
        }
        return store.SubscriptionByTransaction(update.TransactionId)
    }

    /** The plan whose Paddle price the subscription bills; else the plan the checkout named; else the one on record. */
    private async PlanOf(store: SqlLedgerStore, update: SubscriptionUpdate, current: SubscriptionRecord | null): Promise<string>
    {
        for (const priceId of update.PriceIds)
        {
            const plan = await store.PlanByPrice(priceId)
            if (plan !== null)
            {
                return plan.PlanId
            }
        }
        if (update.PlanIdHint !== null && await store.Plan(update.PlanIdHint) !== null)
        {
            return update.PlanIdHint
        }
        return current?.PlanId ?? update.PlanIdHint ?? update.PriceIds[0] ?? LedgerService.InternalPlanId
    }
}
