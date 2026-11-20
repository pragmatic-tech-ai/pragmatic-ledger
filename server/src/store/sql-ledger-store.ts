import { SqlMigrationRunner } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import type { ISqlSession, SqlRow } from '@pragmatic-tech-ai/todl'
import { CentralLoginSubject, ClientKinds, EntitlementLimits, EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { ClientKind } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { LedgerMigrations } from './ledger-migrations.js'
import { ClientRecord, CustomerAdminRecord, PendingAdminRecord, PersonRecord } from '../domain/client-records.js'
import { PlanRecord } from '../domain/plan-record.js'
import { SubscriptionRecord } from '../domain/subscription-record.js'
import { EntitlementRecord, GrantRecord, HoldRecord } from '../domain/entitlement-record.js'
import { CampaignRecord, InvitationCodeRecord } from '../domain/campaign-records.js'
import { PaymentReferenceKind, PaymentReferenceRecord } from '../domain/payment-reference.js'
import { OutboxState, StatementOutboxEntry } from '../domain/statement-outbox-entry.js'

/** A stored value that is not one the code writes (a hand-edited row): refused rather than coerced. */
export class LedgerStoreCorruptionError extends Error
{
    private static readonly MessagePrefix = 'ledger store holds an unreadable value in '

    public constructor(column: string)
    {
        super(LedgerStoreCorruptionError.MessagePrefix + column)
    }
}

/**
 * The ledger's records in its own Postgres database (tables `ledger_*`, schema by LedgerMigrations). One instance per
 * session; `Transaction` hands the work a store bound to one transaction.
 */
export class SqlLedgerStore
{
    private static readonly Sql = {
        InsertClient: 'INSERT INTO ledger_clients (client_id, kind, name, campaign_id, invitation_code, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
        Client: 'SELECT * FROM ledger_clients WHERE client_id = $1',
        Clients: 'SELECT * FROM ledger_clients ORDER BY name, client_id',
        InsertAdmin: 'INSERT INTO ledger_client_admins (issuer, subject, client_id, email, added_at) VALUES ($1, $2, $3, $4, $5)',
        AdminsOf: 'SELECT * FROM ledger_client_admins WHERE client_id = $1 ORDER BY added_at, issuer, subject',
        ClientOfAdmin: 'SELECT client_id FROM ledger_client_admins WHERE issuer = $1 AND subject = $2',
        DeleteAdmin: 'DELETE FROM ledger_client_admins WHERE client_id = $1 AND issuer = $2 AND subject = $3',
        InsertPendingAdmin: 'INSERT INTO ledger_pending_admins (issuer, email, client_id, added_at) VALUES ($1, $2, $3, $4)',
        PendingAdminsOf: 'SELECT * FROM ledger_pending_admins WHERE client_id = $1 ORDER BY added_at, issuer, email',
        PendingAdmin: 'SELECT * FROM ledger_pending_admins WHERE issuer = $1 AND email = $2',
        DeletePendingAdmin: 'DELETE FROM ledger_pending_admins WHERE client_id = $1 AND issuer = $2 AND email = $3',
        DeletePendingAdminAnywhere: 'DELETE FROM ledger_pending_admins WHERE issuer = $1 AND email = $2',
        ClientOfAdminEmail: 'SELECT client_id FROM ledger_client_admins WHERE issuer = $1 AND lower(email) = $2',
        InsertPerson: 'INSERT INTO ledger_people (person_id, client_id, name, email, role, added_at) VALUES ($1, $2, $3, $4, $5, $6)',
        PeopleOf: 'SELECT * FROM ledger_people WHERE client_id = $1 ORDER BY name, person_id',
        People: 'SELECT * FROM ledger_people ORDER BY name, person_id',
        DeletePerson: 'DELETE FROM ledger_people WHERE client_id = $1 AND person_id = $2',
        UpsertPlan: 'INSERT INTO ledger_plans (plan_id, name, description, limits, paddle_price_id, offered, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (plan_id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, limits = EXCLUDED.limits, paddle_price_id = EXCLUDED.paddle_price_id, offered = EXCLUDED.offered, updated_at = EXCLUDED.updated_at',
        Plan: 'SELECT * FROM ledger_plans WHERE plan_id = $1',
        Plans: 'SELECT * FROM ledger_plans ORDER BY plan_id',
        PlanByPrice: 'SELECT * FROM ledger_plans WHERE paddle_price_id = $1 ORDER BY plan_id',
        UpsertSubscription: 'INSERT INTO ledger_subscriptions (client_id, plan_id, state, paddle_subscription_id, paddle_customer_id, paddle_transaction_id, current_period_end, cancels_at, last_event_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (client_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, state = EXCLUDED.state, paddle_subscription_id = EXCLUDED.paddle_subscription_id, paddle_customer_id = EXCLUDED.paddle_customer_id, paddle_transaction_id = EXCLUDED.paddle_transaction_id, current_period_end = EXCLUDED.current_period_end, cancels_at = EXCLUDED.cancels_at, last_event_at = EXCLUDED.last_event_at, updated_at = EXCLUDED.updated_at',
        Subscription: 'SELECT * FROM ledger_subscriptions WHERE client_id = $1',
        SubscriptionByPaddleId: 'SELECT * FROM ledger_subscriptions WHERE paddle_subscription_id = $1',
        SubscriptionByTransaction: 'SELECT * FROM ledger_subscriptions WHERE paddle_transaction_id = $1',
        UpsertGrant: 'INSERT INTO ledger_grants (client_id, plan_id, granted_at) VALUES ($1, $2, $3) ON CONFLICT (client_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, granted_at = EXCLUDED.granted_at',
        Grant: 'SELECT * FROM ledger_grants WHERE client_id = $1',
        UpsertHold: 'INSERT INTO ledger_holds (client_id, reason, held_at) VALUES ($1, $2, $3) ON CONFLICT (client_id) DO UPDATE SET reason = EXCLUDED.reason, held_at = EXCLUDED.held_at',
        Hold: 'SELECT * FROM ledger_holds WHERE client_id = $1',
        DeleteHold: 'DELETE FROM ledger_holds WHERE client_id = $1',
        GrantClientsOnPlan: 'SELECT client_id FROM ledger_grants WHERE plan_id = $1',
        SubscriptionClientsOnPlan: 'SELECT client_id FROM ledger_subscriptions WHERE plan_id = $1',
        UpsertEntitlement: 'INSERT INTO ledger_entitlements (client_id, plan_id, state, limits, version, content_key, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (client_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, state = EXCLUDED.state, limits = EXCLUDED.limits, version = EXCLUDED.version, content_key = EXCLUDED.content_key, updated_at = EXCLUDED.updated_at',
        Entitlement: 'SELECT * FROM ledger_entitlements WHERE client_id = $1',
        Entitlements: 'SELECT * FROM ledger_entitlements ORDER BY client_id',
        InsertStatement: 'INSERT INTO ledger_statement_outbox (client_id, version, statement, state, created_at, delivered_at, attempts, last_error) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        StatementsOf: 'SELECT * FROM ledger_statement_outbox WHERE client_id = $1 ORDER BY version DESC',
        PendingStatements: 'SELECT * FROM ledger_statement_outbox WHERE state = $1 ORDER BY client_id, version',
        SupersedeBefore: 'UPDATE ledger_statement_outbox SET state = $1 WHERE client_id = $2 AND version < $3 AND state = $4',
        RecordAttempt: 'UPDATE ledger_statement_outbox SET attempts = attempts + 1, last_error = $3 WHERE client_id = $1 AND version = $2',
        MarkDelivered: 'UPDATE ledger_statement_outbox SET state = $3, delivered_at = $4, attempts = attempts + 1 WHERE client_id = $1 AND version = $2',
        InsertCampaign: 'INSERT INTO ledger_campaigns (campaign_id, name, created_at) VALUES ($1, $2, $3)',
        Campaign: 'SELECT * FROM ledger_campaigns WHERE campaign_id = $1',
        Campaigns: 'SELECT * FROM ledger_campaigns ORDER BY created_at DESC, campaign_id',
        InsertCode: 'INSERT INTO ledger_invitation_codes (code, campaign_id, max_uses, uses, expires_at, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
        Code: 'SELECT * FROM ledger_invitation_codes WHERE code = $1',
        CodesOf: 'SELECT * FROM ledger_invitation_codes WHERE campaign_id = $1 ORDER BY created_at, code',
        UseCode: 'UPDATE ledger_invitation_codes SET uses = uses + 1 WHERE code = $1 AND (max_uses IS NULL OR uses < max_uses)',
        AddReference: 'INSERT INTO ledger_payment_references (client_id, kind, paddle_id, event_type, recorded_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (client_id, kind, paddle_id) DO NOTHING',
        ReferencesOf: 'SELECT * FROM ledger_payment_references WHERE client_id = $1 ORDER BY recorded_at DESC, kind, paddle_id',
        EventKnown: 'SELECT event_id FROM ledger_paddle_events WHERE event_id = $1',
        RecordEvent: 'INSERT INTO ledger_paddle_events (event_id, event_type, occurred_at, received_at, client_id) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (event_id) DO NOTHING',
    } as const

    private static readonly Column = {
        ClientId: 'client_id', Kind: 'kind', Name: 'name', CampaignId: 'campaign_id', InvitationCode: 'invitation_code', CreatedAt: 'created_at',
        Issuer: 'issuer', Subject: 'subject', Email: 'email', AddedAt: 'added_at', PersonId: 'person_id', Role: 'role',
        PlanId: 'plan_id', Description: 'description', Limits: 'limits', PaddlePriceId: 'paddle_price_id', Offered: 'offered', UpdatedAt: 'updated_at',
        State: 'state', PaddleSubscriptionId: 'paddle_subscription_id', PaddleCustomerId: 'paddle_customer_id', PaddleTransactionId: 'paddle_transaction_id',
        CurrentPeriodEnd: 'current_period_end', CancelsAt: 'cancels_at', LastEventAt: 'last_event_at', GrantedAt: 'granted_at', Reason: 'reason', HeldAt: 'held_at',
        Version: 'version', ContentKey: 'content_key', Statement: 'statement', DeliveredAt: 'delivered_at', Attempts: 'attempts', LastError: 'last_error',
        Code: 'code', MaxUses: 'max_uses', Uses: 'uses', ExpiresAt: 'expires_at', PaddleId: 'paddle_id', EventType: 'event_type', RecordedAt: 'recorded_at',
    } as const

    private static readonly NoTransactionsMessage = 'the ledger store needs a session with transactions'
    private static readonly SubscriptionStates: readonly SubscriptionState[] = Object.values(SubscriptionState)
    private static readonly EntitlementStates: readonly EntitlementState[] = Object.values(EntitlementState)

    private constructor(private readonly session: ISqlSession)
    {
    }

    /** The store over `session`, its schema migrated first. */
    public static async Open(session: ISqlSession): Promise<SqlLedgerStore>
    {
        await SqlMigrationRunner.Run(session, new LedgerMigrations())
        return new SqlLedgerStore(session)
    }

    public Transaction<T>(work: (store: SqlLedgerStore) => Promise<T>): Promise<T>
    {
        if (this.session.Transaction === undefined)
        {
            throw new Error(SqlLedgerStore.NoTransactionsMessage)
        }
        return this.session.Transaction(tx => work(new SqlLedgerStore(tx)))
    }

    // --- clients, admins, people

    public async InsertClient(client: ClientRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.InsertClient, [client.ClientId, client.Kind, client.Name, client.CampaignId, client.InvitationCode, client.CreatedAt])
    }

    public async Client(clientId: string): Promise<ClientRecord | null>
    {
        return this.One(SqlLedgerStore.Sql.Client, [clientId], row => SqlLedgerStore.ClientOf(row))
    }

    public async Clients(): Promise<readonly ClientRecord[]>
    {
        return this.Many(SqlLedgerStore.Sql.Clients, [], row => SqlLedgerStore.ClientOf(row))
    }

    public async InsertAdmin(admin: CustomerAdminRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.InsertAdmin, [admin.Subject.Issuer, admin.Subject.Subject, admin.ClientId, admin.Subject.Email, admin.AddedAt])
    }

    public async AdminsOf(clientId: string): Promise<readonly CustomerAdminRecord[]>
    {
        const C = SqlLedgerStore.Column
        return this.Many(SqlLedgerStore.Sql.AdminsOf, [clientId], row => new CustomerAdminRecord(
            SqlLedgerStore.Text(row, C.ClientId),
            CentralLoginSubject.Of(SqlLedgerStore.Text(row, C.Issuer), SqlLedgerStore.Text(row, C.Subject), SqlLedgerStore.Text(row, C.Email)),
            SqlLedgerStore.Time(row, C.AddedAt)))
    }

    /** The client `subject` administers, or null. */
    public async ClientOfAdmin(subject: CentralLoginSubject): Promise<string | null>
    {
        return this.One(SqlLedgerStore.Sql.ClientOfAdmin, [subject.Issuer, subject.Subject], row => SqlLedgerStore.Text(row, SqlLedgerStore.Column.ClientId))
    }

    public async DeleteAdmin(clientId: string, issuer: string, subject: string): Promise<boolean>
    {
        return (await this.session.Execute(SqlLedgerStore.Sql.DeleteAdmin, [clientId, issuer, subject])) > 0
    }

    public async InsertPendingAdmin(pending: PendingAdminRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.InsertPendingAdmin, [pending.Issuer, pending.Email, pending.ClientId, pending.AddedAt])
    }

    public async PendingAdminsOf(clientId: string): Promise<readonly PendingAdminRecord[]>
    {
        return this.Many(SqlLedgerStore.Sql.PendingAdminsOf, [clientId], row => SqlLedgerStore.PendingAdminOf(row))
    }

    /** The pending admin of `issuer` with `email` (already normal), or null. */
    public async PendingAdmin(issuer: string, email: string): Promise<PendingAdminRecord | null>
    {
        return this.One(SqlLedgerStore.Sql.PendingAdmin, [issuer, email], row => SqlLedgerStore.PendingAdminOf(row))
    }

    public async DeletePendingAdmin(clientId: string, issuer: string, email: string): Promise<boolean>
    {
        return (await this.session.Execute(SqlLedgerStore.Sql.DeletePendingAdmin, [clientId, issuer, email])) > 0
    }

    /** Drops the pending admin of `issuer` with `email` (already normal) at whichever client it waits. */
    public async DeletePendingAdminAnywhere(issuer: string, email: string): Promise<boolean>
    {
        return (await this.session.Execute(SqlLedgerStore.Sql.DeletePendingAdminAnywhere, [issuer, email])) > 0
    }

    /** The client an admin of `issuer` whose email is `email` (already normal) administers, or null. */
    public async ClientOfAdminEmail(issuer: string, email: string): Promise<string | null>
    {
        return this.One(SqlLedgerStore.Sql.ClientOfAdminEmail, [issuer, email], row => SqlLedgerStore.Text(row, SqlLedgerStore.Column.ClientId))
    }

    public async InsertPerson(person: PersonRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.InsertPerson, [person.PersonId, person.ClientId, person.Name, person.Email, person.Role, person.AddedAt])
    }

    public async PeopleOf(clientId: string): Promise<readonly PersonRecord[]>
    {
        return this.Many(SqlLedgerStore.Sql.PeopleOf, [clientId], row => SqlLedgerStore.PersonOf(row))
    }

    public async People(): Promise<readonly PersonRecord[]>
    {
        return this.Many(SqlLedgerStore.Sql.People, [], row => SqlLedgerStore.PersonOf(row))
    }

    public async DeletePerson(clientId: string, personId: string): Promise<boolean>
    {
        return (await this.session.Execute(SqlLedgerStore.Sql.DeletePerson, [clientId, personId])) > 0
    }

    // --- plans

    public async UpsertPlan(plan: PlanRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.UpsertPlan, [plan.PlanId, plan.Name, plan.Description, JSON.stringify(plan.Limits.ToJson()), plan.PaddlePriceId, plan.Offered, plan.UpdatedAt])
    }

    public async Plan(planId: string): Promise<PlanRecord | null>
    {
        return this.One(SqlLedgerStore.Sql.Plan, [planId], row => SqlLedgerStore.PlanOf(row))
    }

    public async Plans(): Promise<readonly PlanRecord[]>
    {
        return this.Many(SqlLedgerStore.Sql.Plans, [], row => SqlLedgerStore.PlanOf(row))
    }

    public async PlanByPrice(paddlePriceId: string): Promise<PlanRecord | null>
    {
        return this.One(SqlLedgerStore.Sql.PlanByPrice, [paddlePriceId], row => SqlLedgerStore.PlanOf(row))
    }

    // --- subscriptions, grants, holds, entitlements

    public async UpsertSubscription(s: SubscriptionRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.UpsertSubscription, [s.ClientId, s.PlanId, s.State, s.PaddleSubscriptionId, s.PaddleCustomerId, s.PaddleTransactionId, s.CurrentPeriodEnd, s.CancelsAt, s.LastEventAt, s.UpdatedAt])
    }

    public async Subscription(clientId: string): Promise<SubscriptionRecord | null>
    {
        return this.One(SqlLedgerStore.Sql.Subscription, [clientId], row => SqlLedgerStore.SubscriptionOf(row))
    }

    public async SubscriptionByPaddleId(paddleSubscriptionId: string): Promise<SubscriptionRecord | null>
    {
        return this.One(SqlLedgerStore.Sql.SubscriptionByPaddleId, [paddleSubscriptionId], row => SqlLedgerStore.SubscriptionOf(row))
    }

    public async SubscriptionByTransaction(paddleTransactionId: string): Promise<SubscriptionRecord | null>
    {
        return this.One(SqlLedgerStore.Sql.SubscriptionByTransaction, [paddleTransactionId], row => SqlLedgerStore.SubscriptionOf(row))
    }

    public async UpsertGrant(grant: GrantRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.UpsertGrant, [grant.ClientId, grant.PlanId, grant.GrantedAt])
    }

    public async Grant(clientId: string): Promise<GrantRecord | null>
    {
        const C = SqlLedgerStore.Column
        return this.One(SqlLedgerStore.Sql.Grant, [clientId], row => new GrantRecord(SqlLedgerStore.Text(row, C.ClientId), SqlLedgerStore.Text(row, C.PlanId), SqlLedgerStore.Time(row, C.GrantedAt)))
    }

    public async UpsertHold(hold: HoldRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.UpsertHold, [hold.ClientId, hold.Reason, hold.HeldAt])
    }

    public async Hold(clientId: string): Promise<HoldRecord | null>
    {
        const C = SqlLedgerStore.Column
        return this.One(SqlLedgerStore.Sql.Hold, [clientId], row => new HoldRecord(SqlLedgerStore.Text(row, C.ClientId), SqlLedgerStore.Text(row, C.Reason), SqlLedgerStore.Time(row, C.HeldAt)))
    }

    public async DeleteHold(clientId: string): Promise<boolean>
    {
        return (await this.session.Execute(SqlLedgerStore.Sql.DeleteHold, [clientId])) > 0
    }

    /** The clients whose grant or subscription is on `planId`. */
    public async ClientsOnPlan(planId: string): Promise<readonly string[]>
    {
        const id = (row: SqlRow): string => SqlLedgerStore.Text(row, SqlLedgerStore.Column.ClientId)
        const granted = await this.Many(SqlLedgerStore.Sql.GrantClientsOnPlan, [planId], id)
        const subscribed = await this.Many(SqlLedgerStore.Sql.SubscriptionClientsOnPlan, [planId], id)
        return [...new Set([...granted, ...subscribed])].sort()
    }

    public async UpsertEntitlement(e: EntitlementRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.UpsertEntitlement, [e.ClientId, e.PlanId, e.State, JSON.stringify(e.Limits.ToJson()), e.Version, e.ContentKey, e.UpdatedAt])
    }

    public async Entitlement(clientId: string): Promise<EntitlementRecord | null>
    {
        return this.One(SqlLedgerStore.Sql.Entitlement, [clientId], row => SqlLedgerStore.EntitlementOf(row))
    }

    public async Entitlements(): Promise<readonly EntitlementRecord[]>
    {
        return this.Many(SqlLedgerStore.Sql.Entitlements, [], row => SqlLedgerStore.EntitlementOf(row))
    }

    // --- statement outbox

    public async InsertStatement(entry: StatementOutboxEntry): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.InsertStatement, [entry.ClientId, entry.Version, entry.StatementJson, entry.State, entry.CreatedAt, entry.DeliveredAt, entry.Attempts, entry.LastError])
    }

    /** A client's statements, newest first. */
    public async StatementsOf(clientId: string): Promise<readonly StatementOutboxEntry[]>
    {
        return this.Many(SqlLedgerStore.Sql.StatementsOf, [clientId], row => SqlLedgerStore.StatementOf(row))
    }

    public async PendingStatements(): Promise<readonly StatementOutboxEntry[]>
    {
        return this.Many(SqlLedgerStore.Sql.PendingStatements, [OutboxState.Pending], row => SqlLedgerStore.StatementOf(row))
    }

    /** Marks the client's pending statements older than `version` superseded; answers how many. */
    public async SupersedeBefore(clientId: string, version: number): Promise<number>
    {
        return this.session.Execute(SqlLedgerStore.Sql.SupersedeBefore, [OutboxState.Superseded, clientId, version, OutboxState.Pending])
    }

    public async RecordAttempt(clientId: string, version: number, error: string): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.RecordAttempt, [clientId, version, error])
    }

    public async MarkDelivered(clientId: string, version: number, at: Date): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.MarkDelivered, [clientId, version, OutboxState.Delivered, at])
    }

    // --- campaigns and codes

    public async InsertCampaign(campaign: CampaignRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.InsertCampaign, [campaign.CampaignId, campaign.Name, campaign.CreatedAt])
    }

    public async Campaign(campaignId: string): Promise<CampaignRecord | null>
    {
        return this.One(SqlLedgerStore.Sql.Campaign, [campaignId], row => SqlLedgerStore.CampaignOf(row))
    }

    public async Campaigns(): Promise<readonly CampaignRecord[]>
    {
        return this.Many(SqlLedgerStore.Sql.Campaigns, [], row => SqlLedgerStore.CampaignOf(row))
    }

    public async InsertCode(code: InvitationCodeRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.InsertCode, [code.Code, code.CampaignId, code.MaxUses, code.Uses, code.ExpiresAt, code.CreatedAt])
    }

    public async Code(code: string): Promise<InvitationCodeRecord | null>
    {
        return this.One(SqlLedgerStore.Sql.Code, [code], row => SqlLedgerStore.CodeOf(row))
    }

    public async CodesOf(campaignId: string): Promise<readonly InvitationCodeRecord[]>
    {
        return this.Many(SqlLedgerStore.Sql.CodesOf, [campaignId], row => SqlLedgerStore.CodeOf(row))
    }

    /** Counts one use of the code unless it is used up (the check and the count are one statement). */
    public async UseCode(code: string): Promise<boolean>
    {
        return (await this.session.Execute(SqlLedgerStore.Sql.UseCode, [code])) > 0
    }

    // --- payment references and Paddle events

    public async AddReference(reference: PaymentReferenceRecord): Promise<void>
    {
        await this.session.Execute(SqlLedgerStore.Sql.AddReference, [reference.ClientId, reference.Kind, reference.PaddleId, reference.EventType, reference.RecordedAt])
    }

    public async ReferencesOf(clientId: string): Promise<readonly PaymentReferenceRecord[]>
    {
        const C = SqlLedgerStore.Column
        return this.Many(SqlLedgerStore.Sql.ReferencesOf, [clientId], row => new PaymentReferenceRecord(
            SqlLedgerStore.Text(row, C.ClientId),
            SqlLedgerStore.Enum(row, C.Kind, PaymentReferenceRecord.Kinds),
            SqlLedgerStore.Text(row, C.PaddleId),
            SqlLedgerStore.NullableText(row, C.EventType),
            SqlLedgerStore.Time(row, C.RecordedAt)))
    }

    /** Records a Paddle event once; false when it was already recorded (a redelivery). The webhook applies events one
     *  at a time, so the look-up and the insert do not race; the insert still ignores a conflict. */
    public async RecordEvent(eventId: string, eventType: string, occurredAt: Date, receivedAt: Date, clientId: string | null): Promise<boolean>
    {
        if ((await this.session.Query(SqlLedgerStore.Sql.EventKnown, [eventId])).length > 0)
        {
            return false
        }
        await this.session.Execute(SqlLedgerStore.Sql.RecordEvent, [eventId, eventType, occurredAt, receivedAt, clientId])
        return true
    }

    // --- reading rows

    private async One<T>(sql: string, params: readonly unknown[], read: (row: SqlRow) => T): Promise<T | null>
    {
        const rows = await this.session.Query(sql, params)
        const first = rows[0]
        return first === undefined ? null : read(first)
    }

    private async Many<T>(sql: string, params: readonly unknown[], read: (row: SqlRow) => T): Promise<T[]>
    {
        return (await this.session.Query(sql, params)).map(row => read(row))
    }

    private static ClientOf(row: SqlRow): ClientRecord
    {
        const C = SqlLedgerStore.Column
        return new ClientRecord(
            SqlLedgerStore.Text(row, C.ClientId),
            SqlLedgerStore.Enum<ClientKind>(row, C.Kind, ClientKinds.All),
            SqlLedgerStore.Text(row, C.Name),
            SqlLedgerStore.NullableText(row, C.CampaignId),
            SqlLedgerStore.NullableText(row, C.InvitationCode),
            SqlLedgerStore.Time(row, C.CreatedAt))
    }

    private static PersonOf(row: SqlRow): PersonRecord
    {
        const C = SqlLedgerStore.Column
        return new PersonRecord(SqlLedgerStore.Text(row, C.PersonId), SqlLedgerStore.Text(row, C.ClientId), SqlLedgerStore.Text(row, C.Name), SqlLedgerStore.Text(row, C.Email), SqlLedgerStore.Text(row, C.Role), SqlLedgerStore.Time(row, C.AddedAt))
    }

    private static PlanOf(row: SqlRow): PlanRecord
    {
        const C = SqlLedgerStore.Column
        return new PlanRecord(
            SqlLedgerStore.Text(row, C.PlanId),
            SqlLedgerStore.Text(row, C.Name),
            SqlLedgerStore.Text(row, C.Description),
            SqlLedgerStore.LimitsOf(row),
            SqlLedgerStore.NullableText(row, C.PaddlePriceId),
            SqlLedgerStore.Bool(row, C.Offered),
            SqlLedgerStore.Time(row, C.UpdatedAt))
    }

    private static SubscriptionOf(row: SqlRow): SubscriptionRecord
    {
        const C = SqlLedgerStore.Column
        return new SubscriptionRecord(
            SqlLedgerStore.Text(row, C.ClientId),
            SqlLedgerStore.Text(row, C.PlanId),
            SqlLedgerStore.Enum(row, C.State, SqlLedgerStore.SubscriptionStates),
            SqlLedgerStore.NullableText(row, C.PaddleSubscriptionId),
            SqlLedgerStore.NullableText(row, C.PaddleCustomerId),
            SqlLedgerStore.NullableText(row, C.PaddleTransactionId),
            SqlLedgerStore.NullableTime(row, C.CurrentPeriodEnd),
            SqlLedgerStore.NullableTime(row, C.CancelsAt),
            SqlLedgerStore.NullableTime(row, C.LastEventAt),
            SqlLedgerStore.Time(row, C.UpdatedAt))
    }

    private static EntitlementOf(row: SqlRow): EntitlementRecord
    {
        const C = SqlLedgerStore.Column
        return new EntitlementRecord(
            SqlLedgerStore.Text(row, C.ClientId),
            SqlLedgerStore.Text(row, C.PlanId),
            SqlLedgerStore.Enum(row, C.State, SqlLedgerStore.EntitlementStates),
            SqlLedgerStore.LimitsOf(row),
            SqlLedgerStore.Int(row, C.Version),
            SqlLedgerStore.Text(row, C.ContentKey),
            SqlLedgerStore.Time(row, C.UpdatedAt))
    }

    private static StatementOf(row: SqlRow): StatementOutboxEntry
    {
        const C = SqlLedgerStore.Column
        return new StatementOutboxEntry(
            SqlLedgerStore.Text(row, C.ClientId),
            SqlLedgerStore.Int(row, C.Version),
            SqlLedgerStore.Text(row, C.Statement),
            SqlLedgerStore.Enum(row, C.State, StatementOutboxEntry.States),
            SqlLedgerStore.Time(row, C.CreatedAt),
            SqlLedgerStore.NullableTime(row, C.DeliveredAt),
            SqlLedgerStore.Int(row, C.Attempts),
            SqlLedgerStore.NullableText(row, C.LastError))
    }

    private static PendingAdminOf(row: SqlRow): PendingAdminRecord
    {
        const C = SqlLedgerStore.Column
        return new PendingAdminRecord(SqlLedgerStore.Text(row, C.ClientId), SqlLedgerStore.Text(row, C.Issuer), SqlLedgerStore.Text(row, C.Email), SqlLedgerStore.Time(row, C.AddedAt))
    }

    private static CampaignOf(row: SqlRow): CampaignRecord
    {
        const C = SqlLedgerStore.Column
        return new CampaignRecord(SqlLedgerStore.Text(row, C.CampaignId), SqlLedgerStore.Text(row, C.Name), SqlLedgerStore.Time(row, C.CreatedAt))
    }

    private static CodeOf(row: SqlRow): InvitationCodeRecord
    {
        const C = SqlLedgerStore.Column
        const max = row[C.MaxUses]
        return new InvitationCodeRecord(
            SqlLedgerStore.Text(row, C.Code),
            SqlLedgerStore.Text(row, C.CampaignId),
            max === null || max === undefined ? null : SqlLedgerStore.Int(row, C.MaxUses),
            SqlLedgerStore.Int(row, C.Uses),
            SqlLedgerStore.NullableTime(row, C.ExpiresAt),
            SqlLedgerStore.Time(row, C.CreatedAt))
    }

    private static LimitsOf(row: SqlRow): EntitlementLimits
    {
        const column = SqlLedgerStore.Column.Limits
        try
        {
            return EntitlementLimits.Of(JSON.parse(SqlLedgerStore.Text(row, column)) as Record<string, number>)
        }
        catch
        {
            throw new LedgerStoreCorruptionError(column)
        }
    }

    private static Text(row: SqlRow, column: string): string
    {
        const value = row[column]
        if (typeof value !== 'string')
        {
            throw new LedgerStoreCorruptionError(column)
        }
        return value
    }

    private static NullableText(row: SqlRow, column: string): string | null
    {
        const value = row[column]
        return value === null || value === undefined ? null : SqlLedgerStore.Text(row, column)
    }

    private static Int(row: SqlRow, column: string): number
    {
        const value = Number(row[column])
        if (!Number.isSafeInteger(value))
        {
            throw new LedgerStoreCorruptionError(column)
        }
        return value
    }

    private static Bool(row: SqlRow, column: string): boolean
    {
        const value = row[column]
        if (typeof value !== 'boolean')
        {
            throw new LedgerStoreCorruptionError(column)
        }
        return value
    }

    private static Time(row: SqlRow, column: string): Date
    {
        const value = row[column]
        const time = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null
        if (time === null || Number.isNaN(time.getTime()))
        {
            throw new LedgerStoreCorruptionError(column)
        }
        return time
    }

    private static NullableTime(row: SqlRow, column: string): Date | null
    {
        const value = row[column]
        return value === null || value === undefined ? null : SqlLedgerStore.Time(row, column)
    }

    private static Enum<T extends string>(row: SqlRow, column: string, allowed: readonly T[]): T
    {
        const value = SqlLedgerStore.Text(row, column)
        const known = allowed.find(candidate => candidate === value)
        if (known === undefined)
        {
            throw new LedgerStoreCorruptionError(column)
        }
        return known
    }
}
