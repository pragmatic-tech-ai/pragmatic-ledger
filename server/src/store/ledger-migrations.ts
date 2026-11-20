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

    public readonly Name = 'ledger.records'

    public Migrations(): readonly SqlMigration[]
    {
        return [LedgerMigrations.V1, LedgerMigrations.V2]
    }
}
