import { HttpMethod, HttpProblem, JsonApi, RouteAuth } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { RequestContext, RouteDefinition, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { PaddleEvent, PaddleEventError, PaddleEventType, PaddleSubscription, PaddleTransactionSummary, PaddleWebhookSignature } from '@pragmatic-tech-ai/pragmatic-commerce-paddle'
import type { LedgerService } from '../ledger/ledger-service.js'
import { PaddleUpdates } from './paddle-updates.js'

/** What became of one delivered event. */
export enum WebhookOutcome
{
    Applied = 'applied',
    /** Redelivered, older than what was applied, of no client of ours, or a kind the ledger does not keep. */
    Ignored = 'ignored',
}

/**
 * Paddle's webhooks: the one public route of the ledger (on its own listener). The raw body is checked against the
 * `Paddle-Signature` header (HMAC-SHA256 with the endpoint secret, within the tolerance window) before it is parsed;
 * a bad signature is 401 `invalid-signature`, a signed body that is not an event is 400 `invalid-event`, anything
 * else is 200 (applied or ignored), so Paddle stops retrying. Subscription events update the subscription (and so
 * the entitlement); transaction events keep the transaction's reference.
 */
export class PaddleWebhookEndpoint
{
    public static readonly Path = '/webhooks/paddle'
    public static readonly BodyLimit = 256 * 1024
    private static readonly StatusOk = 200
    private static readonly StatusUnauthorized = 401
    private static readonly StatusBadRequest = 400
    private static readonly InvalidSignatureMessage = 'Invalid signature'
    private static readonly InvalidSignatureCode = 'invalid-signature'
    private static readonly InvalidEventMessage = 'Invalid event'
    private static readonly InvalidEventCode = 'invalid-event'
    private static readonly SignatureHeader = PaddleWebhookSignature.HeaderName.toLowerCase()
    private static readonly OutcomeField = 'Outcome'
    /** The transaction events whose reference the ledger keeps (a payment happened). */
    private static readonly KeptTransactionEvents: ReadonlySet<string> = new Set([PaddleEventType.TransactionCompleted, PaddleEventType.TransactionPaid])

    public constructor(private readonly signature: PaddleWebhookSignature, private readonly ledger: LedgerService)
    {
    }

    public Route(): RouteDefinition
    {
        return {
            Method: HttpMethod.Post,
            Pattern: PaddleWebhookEndpoint.Path,
            Auth: RouteAuth.Public,
            BodyLimit: PaddleWebhookEndpoint.BodyLimit,
            Handler: (context: RequestContext) => this.Handle(context),
        }
    }

    public MountOn(table: RouteTable): RouteTable
    {
        return table.Add(this.Route())
    }

    /** Transport-free: the signature header and the raw body. */
    public async Receive(signatureHeader: string | undefined, rawBody: string): Promise<WebhookOutcome>
    {
        if (!this.signature.Verify(signatureHeader, rawBody))
        {
            throw new HttpProblem(PaddleWebhookEndpoint.StatusUnauthorized, PaddleWebhookEndpoint.InvalidSignatureMessage, PaddleWebhookEndpoint.InvalidSignatureCode)
        }
        try
        {
            return await this.Apply(PaddleEvent.Parse(rawBody))
        }
        catch (err)
        {
            if (err instanceof PaddleEventError)
            {
                throw new HttpProblem(PaddleWebhookEndpoint.StatusBadRequest, PaddleWebhookEndpoint.InvalidEventMessage, PaddleWebhookEndpoint.InvalidEventCode)
            }
            throw err
        }
    }

    private async Handle(context: RequestContext): Promise<void>
    {
        const header = context.Request.headers[PaddleWebhookEndpoint.SignatureHeader]
        const raw = await JsonApi.ReadText(context.Request, context.BodyLimit)
        const outcome = await this.Receive(typeof header === 'string' ? header : undefined, raw)
        context.WriteJson(PaddleWebhookEndpoint.StatusOk, { [PaddleWebhookEndpoint.OutcomeField]: outcome })
    }

    private async Apply(event: PaddleEvent): Promise<WebhookOutcome>
    {
        let clientId: string | null = null
        if (event.IsSubscriptionEvent)
        {
            clientId = await this.ledger.ApplySubscription(PaddleUpdates.FromSubscription(PaddleSubscription.Parse(event.Data), event.EventId, event.EventType, event.OccurredAt))
        }
        else if (PaddleWebhookEndpoint.KeptTransactionEvents.has(event.EventType))
        {
            clientId = await this.ledger.ApplyTransaction(PaddleUpdates.FromTransaction(PaddleTransactionSummary.Parse(event.Data), event.EventId, event.EventType, event.OccurredAt))
        }
        return clientId === null ? WebhookOutcome.Ignored : WebhookOutcome.Applied
    }
}
