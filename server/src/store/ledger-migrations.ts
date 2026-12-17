import { SqlMigration, SqlMigrationModule } from '@pragmatic-tech-ai/pragmatic-realm-adapters'

/** The ledger's schema (module `ledger.records`), applied by SqlMigrationRunner at start. Applied steps are never
 *  edited; a change is a new step. */
export class LedgerMigrations extends SqlMigrationModule
{
    private static readonly V1 = new SqlMigration(1, [
        'CREATE TABLE ledger_clients (client_id text PRIMARY KEY, kind text NOT NULL, name text NOT NULL, campaign_id text NULL, invitation_code text NULL, created_at timestamptz NOT NULL)',
        // One client per customer admin (D2 ruling 9): the subject is the key.
        'CREATE TABLE ledger_client_admins (issuer text NOT NULL, subject text NOT NULL, client_id text NOT NULL, email text NOT NULL, added_at timestamptz NOT NULL, PRIMARY KEY (issuer, subject))',
        'CREATE INDEX ledger_client_admins_client ON ledger_client_admins (client_id)',
        'CREATE TABLE ledger_people (person_id text PRIMARY KEY, client_id text NOT NULL, name text NOT NULL, email text NOT NULL, role text NOT NULL, added_at timestamptz NOT NULL)',
        'CREATE INDEX ledger_people_client ON ledger_people (client_id)',
        'CREATE TABLE ledger_plans (plan_id text PRIMARY KEY, name text NOT NULL, description text NOT NULL, limits text NOT NULL, paddle_price_id text NULL, offered boolean NOT NULL, updated_at timestamptz NOT NULL)',
        'CREATE TABLE ledger_subscriptions (client_id text PRIMARY KEY, plan_id text NOT NULL, state text NOT NULL, paddle_subscription_id text NULL, paddle_customer_id text NULL, paddle_transaction_id text NULL, current_period_end timestamptz NULL, cancels_at timestamptz NULL, last_event_at timestamptz NULL, updated_at timestamptz NOT NULL)',
        'CREATE TABLE ledger_grants (client_id text PRIMARY KEY, plan_id text NOT NULL, granted_at timestamptz NOT NULL)',
        'CREATE TABLE ledger_holds (client_id text PRIMARY KEY, reason text NOT NULL, held_at timestamptz NOT NULL)',
        'CREATE TABLE ledger_entitlements (client_id text PRIMARY KEY, plan_id text NOT NULL, state text NOT NULL, limits text NOT NULL, version integer NOT NULL, content_key text NOT NULL, updated_at timestamptz NOT NULL)',
        'CREATE TABLE ledger_statement_outbox (client_id text NOT NULL, version integer NOT NULL, statement text NOT NULL, state text NOT NULL, created_at timestamptz NOT NULL, delivered_at timestamptz NULL, attempts integer NOT NULL, last_error text NULL, PRIMARY KEY (client_id, version))',
        'CREATE TABLE ledger_campaigns (campaign_id text PRIMARY KEY, name text NOT NULL, created_at timestamptz NOT NULL)',
        'CREATE TABLE ledger_invitation_codes (code text PRIMARY KEY, campaign_id text NOT NULL, max_uses integer NULL, uses integer NOT NULL, expires_at timestamptz NULL, created_at timestamptz NOT NULL)',
        'CREATE TABLE ledger_payment_references (client_id text NOT NULL, kind text NOT NULL, paddle_id text NOT NULL, event_type text NULL, recorded_at timestamptz NOT NULL, PRIMARY KEY (client_id, kind, paddle_id))',
        'CREATE TABLE ledger_paddle_events (event_id text PRIMARY KEY, event_type text NOT NULL, occurred_at timestamptz NOT NULL, received_at timestamptz NOT NULL, client_id text NULL)',
    ])

    // Customer admins named by email, bound to their central-login subject at first sign-in (one client per email).
    private static readonly V2 = new SqlMigration(2, [
        'CREATE TABLE ledger_pending_admins (issuer text NOT NULL, email text NOT NULL, client_id text NOT NULL, added_at timestamptz NOT NULL, PRIMARY KEY (issuer, email))',
        'CREATE INDEX ledger_pending_admins_client ON ledger_pending_admins (client_id)',
        // An admin found by email (refusing a pending admin whose email already administers a client).
        'CREATE INDEX ledger_client_admins_email ON ledger_client_admins (issuer, lower(email))',
    ])

    // Per-tenant billing (per-tenant-ledger-billing P1): the billable/metered unit moves from the client to the
    // tenant. Each existing client's commercial record maps to one synthesized primary tenant whose id equals the
    // client id (D5); the console later registers its real tenants through RegisterTenant, and P5 reconciles. The
    // commercial tables (subscriptions, grants, holds, entitlements) re-key from client_id to tenant_id — each keeping
    // client_id for the payer — via a copy-swap so the step runs on pg-mem and Postgres alike. New client-scope
    // tables hold the client's tenant cap (D2), its account-wide hold (D4) and its last-stated client entitlement.
    // The statement outbox is re-keyed by (scope, scope_id) so one queue carries both client-scope and tenant-scope
    // statements; old client-keyed rows become tenant-scope rows of the primary tenant (P5 drains any still pending
    // before cutover). The tenant cap is backfilled in code (LedgerService.BackfillClientCaps), where the plan's
    // limits are readable as JSON.
    private static readonly V3 = new SqlMigration(3, [
        'CREATE TABLE ledger_tenants (tenant_id text PRIMARY KEY, client_id text NOT NULL, name text NOT NULL, created_at timestamptz NOT NULL)',
        'CREATE INDEX ledger_tenants_client ON ledger_tenants (client_id)',
        'INSERT INTO ledger_tenants (tenant_id, client_id, name, created_at) SELECT client_id, client_id, name, created_at FROM ledger_clients',
        'CREATE TABLE ledger_client_caps (client_id text PRIMARY KEY, tenants integer NOT NULL, updated_at timestamptz NOT NULL)',
        'CREATE TABLE ledger_client_holds (client_id text PRIMARY KEY, reason text NOT NULL, held_at timestamptz NOT NULL)',
        'CREATE TABLE ledger_client_entitlements (client_id text PRIMARY KEY, state text NOT NULL, limits text NOT NULL, version integer NOT NULL, content_key text NOT NULL, updated_at timestamptz NOT NULL)',
        // subscriptions: client_id PK -> tenant_id PK (+ client_id)
        'CREATE TABLE ledger_subscriptions_v3 (tenant_id text PRIMARY KEY, client_id text NOT NULL, plan_id text NOT NULL, state text NOT NULL, paddle_subscription_id text NULL, paddle_customer_id text NULL, paddle_transaction_id text NULL, current_period_end timestamptz NULL, cancels_at timestamptz NULL, last_event_at timestamptz NULL, updated_at timestamptz NOT NULL)',
        'INSERT INTO ledger_subscriptions_v3 (tenant_id, client_id, plan_id, state, paddle_subscription_id, paddle_customer_id, paddle_transaction_id, current_period_end, cancels_at, last_event_at, updated_at) SELECT client_id, client_id, plan_id, state, paddle_subscription_id, paddle_customer_id, paddle_transaction_id, current_period_end, cancels_at, last_event_at, updated_at FROM ledger_subscriptions',
        'DROP TABLE ledger_subscriptions',
        'ALTER TABLE ledger_subscriptions_v3 RENAME TO ledger_subscriptions',
        'CREATE INDEX ledger_subscriptions_client ON ledger_subscriptions (client_id)',
        // grants: client_id PK -> tenant_id PK (+ client_id)
        'CREATE TABLE ledger_grants_v3 (tenant_id text PRIMARY KEY, client_id text NOT NULL, plan_id text NOT NULL, granted_at timestamptz NOT NULL)',
        'INSERT INTO ledger_grants_v3 (tenant_id, client_id, plan_id, granted_at) SELECT client_id, client_id, plan_id, granted_at FROM ledger_grants',
        'DROP TABLE ledger_grants',
        'ALTER TABLE ledger_grants_v3 RENAME TO ledger_grants',
        'CREATE INDEX ledger_grants_client ON ledger_grants (client_id)',
        // holds (tenant-hold): client_id PK -> tenant_id PK (+ client_id)
        'CREATE TABLE ledger_holds_v3 (tenant_id text PRIMARY KEY, client_id text NOT NULL, reason text NOT NULL, held_at timestamptz NOT NULL)',
        'INSERT INTO ledger_holds_v3 (tenant_id, client_id, reason, held_at) SELECT client_id, client_id, reason, held_at FROM ledger_holds',
        'DROP TABLE ledger_holds',
        'ALTER TABLE ledger_holds_v3 RENAME TO ledger_holds',
        'CREATE INDEX ledger_holds_client ON ledger_holds (client_id)',
        // entitlements (tenant-scope): client_id PK -> tenant_id PK (+ client_id)
        'CREATE TABLE ledger_entitlements_v3 (tenant_id text PRIMARY KEY, client_id text NOT NULL, plan_id text NOT NULL, state text NOT NULL, limits text NOT NULL, version integer NOT NULL, content_key text NOT NULL, updated_at timestamptz NOT NULL)',
        'INSERT INTO ledger_entitlements_v3 (tenant_id, client_id, plan_id, state, limits, version, content_key, updated_at) SELECT client_id, client_id, plan_id, state, limits, version, content_key, updated_at FROM ledger_entitlements',
        'DROP TABLE ledger_entitlements',
        'ALTER TABLE ledger_entitlements_v3 RENAME TO ledger_entitlements',
        'CREATE INDEX ledger_entitlements_client ON ledger_entitlements (client_id)',
        // outbox: (client_id, version) PK -> (scope, scope_id, version) PK; old rows become tenant-scope primary-tenant rows
        'CREATE TABLE ledger_statement_outbox_v3 (scope text NOT NULL, scope_id text NOT NULL, version integer NOT NULL, statement text NOT NULL, state text NOT NULL, created_at timestamptz NOT NULL, delivered_at timestamptz NULL, attempts integer NOT NULL, last_error text NULL, PRIMARY KEY (scope, scope_id, version))',
        "INSERT INTO ledger_statement_outbox_v3 (scope, scope_id, version, statement, state, created_at, delivered_at, attempts, last_error) SELECT 'tenant', client_id, version, statement, state, created_at, delivered_at, attempts, last_error FROM ledger_statement_outbox",
        'DROP TABLE ledger_statement_outbox',
        'ALTER TABLE ledger_statement_outbox_v3 RENAME TO ledger_statement_outbox',
    ])

    public readonly Name = 'ledger.records'

    public Migrations(): readonly SqlMigration[]
    {
        return [LedgerMigrations.V1, LedgerMigrations.V2, LedgerMigrations.V3]
    }
}
