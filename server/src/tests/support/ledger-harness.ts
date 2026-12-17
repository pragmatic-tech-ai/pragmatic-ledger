import { SqlTestSessions } from '@pragmatic-tech-ai/pragmatic-realm-adapters/testing'
import { PgSession } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { CentralLoginSubject, EntitlementLimits } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { CancelWhen, SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { SqlLedgerStore } from '../../store/sql-ledger-store.js'
import { LedgerService } from '../../ledger/ledger-service.js'
import type { CheckoutStarted, IBillingProvider, IOutboxNotifier, SubscriptionUpdate } from '../../ledger/ledger-inputs.js'

/** Counts the notifications the service sends. */
export class CountingNotifier implements IOutboxNotifier
{
    public Count = 0

    public Notify(): void
    {
        this.Count++
    }
}

/** A clock tests move by hand. */
export class TestClock
{
    public Current = new Date('2026-11-20T10:00:00.000Z')

    public Now(): Date
    {
        return new Date(this.Current.getTime())
    }

    public Advance(ms: number): void
    {
        this.Current = new Date(this.Current.getTime() + ms)
    }
}

/** A payment provider that records what it was asked and answers fixed references. */
export class FakeBilling implements IBillingProvider
{
    public readonly Checkouts: string[] = []
    public readonly Cancels: [string, CancelWhen][] = []
    public Fail = false
    public NextCheckout: CheckoutStarted = { TransactionId: 'txn_01hv8wptq8987qeep44cyrewp9', CheckoutUrl: 'https://checkout.example/txn', PaddleCustomerId: null }

    public constructor(private readonly clock: TestClock)
    {
    }

    public async StartCheckout(clientId: string, tenantId: string, planId: string, priceId: string, paddleCustomerId: string | null): Promise<CheckoutStarted>
    {
        if (this.Fail)
        {
            throw new Error('billing down')
        }
        this.Checkouts.push([clientId, tenantId, planId, priceId, paddleCustomerId ?? ''].join('|'))
        return this.NextCheckout
    }

    public async Cancel(paddleSubscriptionId: string, when: CancelWhen): Promise<SubscriptionUpdate>
    {
        if (this.Fail)
        {
            throw new Error('billing down')
        }
        this.Cancels.push([paddleSubscriptionId, when])
        const immediately = when === CancelWhen.Immediately
        return LedgerFixtures.Update({ EventId: null, FromReply: true, EventType: 'cancel', OccurredAt: this.clock.Now(), PaddleSubscriptionId: paddleSubscriptionId, State: immediately ? SubscriptionState.Cancelled : SubscriptionState.Active, CancelsAt: immediately ? null : new Date('2026-12-20T10:00:00.000Z') })
    }
}

/** Fixed values the tests share. */
export class LedgerFixtures
{
    public static readonly Issuer = 'https://login.pragmatic-tech.ai/realms/central'
    public static readonly PriceId = 'pri_01hv8x29kz0t586xy6zn1a62ny'
    public static readonly SubscriptionId = 'sub_01hv8y5ehszzq0yv20ttx3166y'
    public static readonly CustomerId = 'ctm_01hv8wt8nffez4p2t6typn4a5j'
    public static readonly TransactionId = 'txn_01hv8wptq8987qeep44cyrewp9'

    public static Customer(subject = 'u1', email = 'a@acme.com'): CentralLoginSubject
    {
        return CentralLoginSubject.Of(LedgerFixtures.Issuer, subject, email)
    }

    public static Update(overrides: Partial<SubscriptionUpdate>): SubscriptionUpdate
    {
        return {
            EventId: 'evt_01hv8x2acma5gqae5bh2ksxhr1',
            EventType: 'subscription.created',
            OccurredAt: new Date('2026-11-20T10:05:00.000Z'),
            PaddleSubscriptionId: LedgerFixtures.SubscriptionId,
            State: SubscriptionState.Active,
            PaddleCustomerId: LedgerFixtures.CustomerId,
            PriceIds: [LedgerFixtures.PriceId],
            CurrentPeriodEnd: new Date('2026-12-20T10:00:00.000Z'),
            CancelsAt: null,
            ClientIdHint: null,
            TenantIdHint: null,
            PlanIdHint: null,
            TransactionId: null,
            ...overrides,
        }
    }
}

/** A ledger service over a fresh pg-mem database, with a hand clock, a counting notifier and a fake provider. */
export class LedgerHarness
{
    public readonly Billing: FakeBilling

    private constructor(public readonly Store: SqlLedgerStore, public readonly Service: LedgerService, public readonly Clock: TestClock, public readonly Notifier: CountingNotifier)
    {
        this.Billing = new FakeBilling(Clock)
    }

    public static async Create(): Promise<LedgerHarness>
    {
        const store = await SqlLedgerStore.Open(new PgSession(SqlTestSessions.MemPool()))
        const clock = new TestClock()
        const notifier = new CountingNotifier()
        return new LedgerHarness(store, new LedgerService(store, notifier, () => clock.Now()), clock, notifier)
    }

    /** The `team` plan, bought through Paddle. */
    public async WithTeamPlan(): Promise<this>
    {
        await this.Service.UpsertPlan({ PlanId: 'team', Name: 'Team', Description: 'For teams', Limits: EntitlementLimits.Of({ tenants: 1, hives: 3, 'verified-domains': 5 }), PaddlePriceId: LedgerFixtures.PriceId, Offered: true })
        return this
    }
}
