import { randomUUID } from 'node:crypto'
import { CentralLoginSubject, ClientKind, EntitlementLimits, EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { ClientView, LedgerApiError, LedgerErrorCode, SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import type { RegisterClientRequest } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import type { SqlLedgerStore } from '../store/sql-ledger-store.js'
import { ClientRecord, CustomerAdminRecord, PendingAdminRecord, PersonRecord } from '../domain/client-records.js'
import { ClientIdAllocator } from '../domain/client-id-allocator.js'
import { PlanRecord } from '../domain/plan-record.js'
import { SubscriptionRecord } from '../domain/subscription-record.js'
import { EntitlementRecord, GrantRecord, HoldRecord } from '../domain/entitlement-record.js'
import { EntitlementPolicy } from '../domain/entitlement-policy.js'
import type { EntitlementTerms } from '../domain/entitlement-policy.js'
import { CampaignRecord, InvitationCodeRecord } from '../domain/campaign-records.js'
import { PaymentReferenceKind, PaymentReferenceRecord } from '../domain/payment-reference.js'
import { OutboxState, StatementOutboxEntry } from '../domain/statement-outbox-entry.js'
import { ClientDetail, ClientSummary, EntitlementSummary, PersonSummary } from './client-detail.js'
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

/**
 * The commercial record: clients of either kind, their customer admins and people, plans, subscriptions (from Paddle),
 * grants and holds, the entitlement derived from them and the statements that carry it to the platform admin console.
 * Every change runs in one store transaction, one at a time (the ledger is one process); a change that alters what a
 * client is entitled to writes the next statement version into the outbox in the same transaction, and the notifier
 * is told once it committed.
 */
export class LedgerService
{
    /** The client of our own company: kept as `pragmatic` so the existing tenant and hive records keep working. */
    public static readonly PragmaticClientId = 'pragmatic'
    public static readonly PragmaticClientName = 'Pragmatic'
    public static readonly InternalPlanId = 'internal'
    private static readonly InternalPlanName = 'Internal'
    private static readonly InternalPlanDescription = 'Our own use of the platform: granted, never bought.'
    /** No "unlimited" exists (D2 ruling 6): the internal plan states a large number. */
    private static readonly InternalLimit = 1000
    private static readonly InternalLimitNames: readonly string[] = ['tenants', 'hives', 'verified-domains']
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

    /** The customer's view of a client. */
    public async ViewOf(client: ClientRecord): Promise<ClientView>
    {
        const admins = await this.store.AdminsOf(client.ClientId)
        const subscription = await this.store.Subscription(client.ClientId)
        return new ClientView(client.ClientId, client.Kind, client.Name, admins.map(admin => admin.Subject), subscription?.ToView() ?? null)
    }

    public Subscription(clientId: string): Promise<SubscriptionRecord | null>
    {
        return this.store.Subscription(clientId)
    }

    public async OfferedPlans(): Promise<readonly PlanRecord[]>
    {
        return (await this.store.Plans()).filter(plan => plan.Offered)
    }

    public Plan(planId: string): Promise<PlanRecord | null>
    {
        return this.store.Plan(planId)
    }

    /** A checkout opened at Paddle: the subscription is pending until Paddle reports it. A live subscription is never
     *  overwritten (the caller refused already-subscribed before opening the checkout). */
    public RecordCheckout(clientId: string, planId: string, checkout: CheckoutStarted): Promise<void>
    {
        return this.Change(async store =>
        {
            const existing = await store.Subscription(clientId)
            if (existing !== null && existing.IsLive)
            {
                throw new LedgerApiError(LedgerErrorCode.AlreadySubscribed)
            }
            const at = this.now()
            await store.UpsertSubscription(new SubscriptionRecord(clientId, planId, SubscriptionState.Pending, null, checkout.PaddleCustomerId ?? existing?.PaddleCustomerId ?? null, checkout.TransactionId, null, null, existing?.LastEventAt ?? null, at))
            await store.AddReference(new PaymentReferenceRecord(clientId, PaymentReferenceKind.Transaction, checkout.TransactionId, null, at))
            if (checkout.PaddleCustomerId !== null)
            {
                await store.AddReference(new PaymentReferenceRecord(clientId, PaymentReferenceKind.Customer, checkout.PaddleCustomerId, null, at))
            }
        })
    }

    // --- Paddle

    /** Applies what Paddle says about a subscription. Answers the client it applied to, or null when it was a
     *  redelivered event, an event older than the last one applied, or a subscription of no client of ours. */
    public ApplySubscription(update: SubscriptionUpdate): Promise<string | null>
    {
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
            const current = existing ?? await store.Subscription(clientId)
            const lastEventAt = current?.LastEventAt ?? null
            if (update.FromReply !== true && lastEventAt !== null && update.OccurredAt.getTime() < lastEventAt.getTime())
            {
                return null
            }
            const planId = await this.PlanOf(store, update, current)
            const at = this.now()
            await store.UpsertSubscription(new SubscriptionRecord(clientId, planId, update.State, update.PaddleSubscriptionId, update.PaddleCustomerId ?? current?.PaddleCustomerId ?? null, update.TransactionId ?? current?.PaddleTransactionId ?? null, update.CurrentPeriodEnd, update.CancelsAt, update.FromReply === true ? lastEventAt : update.OccurredAt, at))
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
        })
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
            summaries.push(new ClientSummary(client, await this.store.Subscription(client.ClientId), await this.store.Entitlement(client.ClientId)))
        }
        return summaries
    }

    public async Detail(clientId: string): Promise<ClientDetail>
    {
        const store = this.store
        const client = await this.RequireClient(store, clientId)
        return new ClientDetail(
            client,
            await store.AdminsOf(clientId),
            await store.PendingAdminsOf(clientId),
            await store.PeopleOf(clientId),
            await store.Subscription(clientId),
            await store.Entitlement(clientId),
            await store.Grant(clientId),
            await store.Hold(clientId),
            await store.StatementsOf(clientId),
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
            await store.DeletePendingAdmin(clientId, subject.Issuer, PendingAdminRecord.NormalEmail(subject.Email))
        }, clientId)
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
        }, clientId)
    }

    /** Names `email` (at `issuer`) a customer admin of the client before the ledger knows their subject: pending until
     *  that account first calls the ledger with the email verified (BindPendingAdmin). One client per pending email. */
    public AddPendingAdmin(clientId: string, issuer: string, email: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            const normal = PendingAdminRecord.NormalEmail(email)
            if ((await store.AdminsOf(clientId)).some(admin => admin.Subject.Issuer === issuer && PendingAdminRecord.NormalEmail(admin.Subject.Email) === normal))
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
     * email): it becomes a customer admin of its client, which restates the client (its first statement may follow).
     * An account that already administers that client just clears the pending entry; one that administers another
     * client stays pending there (one client per admin). Answers the client bound, or null. The common cases (nobody
     * pending under this email, or an account that already administers a client) are reads outside the change queue.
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
            return pending.ClientId
        })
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

    /** Creates or updates a plan; the clients on it are restated with its new limits. */
    public UpsertPlan(declaration: PlanDeclaration): Promise<PlanRecord>
    {
        return this.Change(async store =>
        {
            const plan = new PlanRecord(declaration.PlanId, declaration.Name, declaration.Description, declaration.Limits, declaration.PaddlePriceId, declaration.Offered, this.now())
            await store.UpsertPlan(plan)
            return plan
        }, async store => store.ClientsOnPlan(declaration.PlanId))
    }

    /** Grants a plan without Paddle (a plan with no price: internal, later free). */
    public GrantPlan(clientId: string, planId: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            const plan = await store.Plan(planId)
            if (plan === null)
            {
                throw new StaffProblem(StaffErrorCode.UnknownPlan)
            }
            if (plan.Purchasable)
            {
                throw new StaffProblem(StaffErrorCode.PlanPurchasable)
            }
            await store.UpsertGrant(new GrantRecord(clientId, planId, this.now()))
        }, clientId)
    }

    public Hold(clientId: string, reason: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            await store.UpsertHold(new HoldRecord(clientId, reason, this.now()))
        }, clientId)
    }

    public Release(clientId: string): Promise<void>
    {
        return this.Change(async store =>
        {
            await this.RequireClient(store, clientId)
            await store.DeleteHold(clientId)
        }, clientId)
    }

    public async Entitlements(): Promise<readonly EntitlementSummary[]>
    {
        const names = new Map((await this.store.Clients()).map(client => [client.ClientId, client.Name]))
        const summaries: EntitlementSummary[] = []
        for (const entitlement of await this.store.Entitlements())
        {
            const newest = (await this.store.StatementsOf(entitlement.ClientId))[0]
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

    // --- seed

    /** Pragmatic bootstraps like a customer, once: the `pragmatic` client (an organisation) with the internal plan
     *  granted, no Paddle subscription. Its first statement goes out once staff add its customer admin. Idempotent. */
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
                await store.UpsertGrant(new GrantRecord(LedgerService.PragmaticClientId, LedgerService.InternalPlanId, this.now()))
            }
        }, LedgerService.PragmaticClientId)
    }

    // --- the mechanics

    /**
     * Runs one change: queued behind the others, in one transaction; then restates the affected clients (`affected`:
     * one id, a function finding them, or the client the work returned) and tells the notifier when a statement was
     * queued.
     */
    private Change<T>(work: (store: SqlLedgerStore) => Promise<T>, affected?: string | ((store: SqlLedgerStore) => Promise<readonly string[]>)): Promise<T>
    {
        return this.queue.Run(async () =>
        {
            let queued = false
            const result = await this.store.Transaction(async store =>
            {
                const value = await work(store)
                const clients = typeof affected === 'string' ? [affected] : affected !== undefined ? await affected(store) : typeof value === 'string' ? [value] : []
                for (const clientId of clients)
                {
                    queued = (await this.Restate(store, clientId)) || queued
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

    /** Derives the client's entitlement; when what a statement would say changed, writes the next version and (when
     *  the client has a customer admin to name) queues its statement. Answers whether a statement was queued. */
    private async Restate(store: SqlLedgerStore, clientId: string): Promise<boolean>
    {
        const client = await store.Client(clientId)
        if (client === null)
        {
            return false
        }
        const current = await store.Entitlement(clientId)
        const grant = await store.Grant(clientId)
        const subscription = await store.Subscription(clientId)
        const terms = EntitlementPolicy.Derive({
            Grant: grant === null ? null : await store.Plan(grant.PlanId),
            Subscription: subscription,
            SubscriptionPlan: subscription === null ? null : await store.Plan(subscription.PlanId),
            Held: (await store.Hold(clientId)) !== null,
            Current: current,
        })
        if (terms === null)
        {
            return false
        }
        const admins = (await store.AdminsOf(clientId)).map(admin => admin.Subject)
        const key = LedgerService.ContentKey(client, admins, terms)
        if (current !== null && current.ContentKey === key)
        {
            return false
        }
        const at = this.now()
        const version = (current?.Version ?? 0) + 1
        await store.UpsertEntitlement(new EntitlementRecord(clientId, terms.PlanId, terms.State, terms.Limits, version, key, at))
        if (admins.length === 0)
        {
            return false
        }
        const statement = EntitlementStatement.Create({ ClientId: clientId, ClientKind: client.Kind, ClientName: client.Name, Admins: admins, PlanId: terms.PlanId, Limits: terms.Limits, State: terms.State, Version: version, IssuedAt: at })
        await store.InsertStatement(new StatementOutboxEntry(clientId, version, JSON.stringify(statement.ToJson()), OutboxState.Pending, at, null, 0, null))
        await store.SupersedeBefore(clientId, version)
        return true
    }

    /** Everything a statement says besides its version and time, canonically. */
    private static ContentKey(client: ClientRecord, admins: readonly CentralLoginSubject[], terms: EntitlementTerms): string
    {
        const sortedAdmins = admins.map(admin => [admin.Issuer, admin.Subject, admin.Email]).sort((a, b) => (a.join('\n') < b.join('\n') ? -1 : 1))
        const limits = Object.entries(terms.Limits.ToJson()).sort(([a], [b]) => (a < b ? -1 : 1))
        return JSON.stringify([client.Kind, client.Name, sortedAdmins, terms.PlanId, limits, terms.State])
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
