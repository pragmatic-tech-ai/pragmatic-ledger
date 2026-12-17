import type { CentralLoginSubject } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { CheckoutReference, LedgerApiError, LedgerErrorCode, TenantView } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import type { CancelSubscriptionRequest, ClientView, ILedgerApiService, PlanView, RegisterClientRequest, RegisterTenantRequest, StartCheckoutRequest, SubscriptionView } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import type { ClientRecord } from '../domain/client-records.js'
import { StaffErrorCode, StaffProblem } from './staff-problem.js'
import type { IBillingProvider } from './ledger-inputs.js'
import type { LedgerService } from './ledger-service.js'

/**
 * The ledger's side of its internal API (the personal cabinet calls it for a signed-in customer, whose central-login
 * subject the routes verified). Checkout and cancel go to the payment provider; a provider failure answers
 * `unavailable` (the ledger cannot reach Paddle) and changes nothing.
 */
export class LedgerApiService implements ILedgerApiService
{
    /** The tenant domain refuses with StaffProblem (RequireClient and RegisterTenant are the staff layer's); the mesh
     *  API answers in its own codes, so each is mapped to the LedgerErrorCode the caller parses. */
    private static readonly TenantErrors: ReadonlyMap<StaffErrorCode, LedgerErrorCode> = new Map<StaffErrorCode, LedgerErrorCode>([
        [StaffErrorCode.UnknownClient, LedgerErrorCode.UnknownClient],
        [StaffErrorCode.TenantTaken, LedgerErrorCode.TenantTaken],
    ])

    public constructor(private readonly ledger: LedgerService, private readonly billing: IBillingProvider)
    {
    }

    public async RegisterClient(customer: CentralLoginSubject, request: RegisterClientRequest): Promise<ClientView>
    {
        return this.ledger.ViewOf(await this.ledger.RegisterClient(customer, request))
    }

    public async RegisterTenant(request: RegisterTenantRequest): Promise<TenantView>
    {
        try
        {
            const tenant = await this.ledger.RegisterTenant(request.ClientId, request.TenantId, request.Name)
            return new TenantView(tenant.TenantId, tenant.ClientId, tenant.Name)
        }
        catch (err)
        {
            throw LedgerApiService.MeshErrorOf(err)
        }
    }

    public async MyClient(customer: CentralLoginSubject): Promise<ClientView | null>
    {
        const client = await this.ledger.ClientOf(customer)
        return client === null ? null : this.ledger.ViewOf(client)
    }

    public async ListPlans(): Promise<readonly PlanView[]>
    {
        return (await this.ledger.OfferedPlans()).map(plan => plan.ToView())
    }

    public async StartCheckout(customer: CentralLoginSubject, request: StartCheckoutRequest): Promise<CheckoutReference>
    {
        const client = await this.RequireClient(customer)
        const plan = await this.ledger.Plan(request.PlanId)
        if (plan === null || !plan.Offered)
        {
            throw new LedgerApiError(LedgerErrorCode.UnknownPlan)
        }
        if (plan.PaddlePriceId === null)
        {
            throw new LedgerApiError(LedgerErrorCode.PlanNotPurchasable)
        }
        const tenant = await this.ledger.BilledTenant(client.ClientId)
        if (tenant === null)
        {
            throw new LedgerApiError(LedgerErrorCode.NoClient)
        }
        const existing = await this.ledger.Subscription(client.ClientId)
        if (existing !== null && existing.IsLive)
        {
            throw new LedgerApiError(LedgerErrorCode.AlreadySubscribed)
        }
        const checkout = await this.Provider(() => this.billing.StartCheckout(client.ClientId, tenant.TenantId, plan.PlanId, plan.PaddlePriceId as string, existing?.PaddleCustomerId ?? null))
        await this.ledger.RecordCheckout(client.ClientId, tenant.TenantId, plan.PlanId, checkout)
        return new CheckoutReference(checkout.TransactionId, checkout.CheckoutUrl)
    }

    public async CancelSubscription(customer: CentralLoginSubject, request: CancelSubscriptionRequest): Promise<SubscriptionView>
    {
        const client = await this.RequireClient(customer)
        const subscription = await this.ledger.Subscription(client.ClientId)
        if (subscription === null || subscription.PaddleSubscriptionId === null || !subscription.IsLive)
        {
            throw new LedgerApiError(LedgerErrorCode.NoSubscription)
        }
        const paddleId = subscription.PaddleSubscriptionId
        const update = await this.Provider(() => this.billing.Cancel(paddleId, request.When))
        await this.ledger.ApplySubscription(update)
        const after = await this.ledger.Subscription(client.ClientId)
        return (after ?? subscription).ToView()
    }

    private async RequireClient(customer: CentralLoginSubject): Promise<ClientRecord>
    {
        const client = await this.ledger.ClientOf(customer)
        if (client === null)
        {
            throw new LedgerApiError(LedgerErrorCode.NoClient)
        }
        return client
    }

    private async Provider<T>(call: () => Promise<T>): Promise<T>
    {
        try
        {
            return await call()
        }
        catch
        {
            throw new LedgerApiError(LedgerErrorCode.Unavailable)
        }
    }

    /** A tenant-domain StaffProblem becomes its mesh LedgerApiError; any other error is passed through unchanged. */
    private static MeshErrorOf(err: unknown): unknown
    {
        const code = err instanceof StaffProblem ? LedgerApiService.TenantErrors.get(err.StaffCode) : undefined
        return code === undefined ? err : new LedgerApiError(code)
    }
}
