import { PaddleReference } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import type { PaddleApiKey } from '../auth/paddle-api-key.js'
import { PaddleApiError, PaddleErrorCode } from '../errors/paddle-api-error.js'
import { PaddleDataError } from '../errors/paddle-event-error.js'
import { FetchPaddleHttp } from '../http/fetch-paddle-http.js'
import { PaddleHttpMethod } from '../http/paddle-http.js'
import type { IPaddleHttp, PaddleHttpRequest, PaddleHttpResponse } from '../http/paddle-http.js'
import { PaddleFields } from '../model/paddle-fields.js'
import { PaddleProduct } from '../model/paddle-product.js'
import { PaddleSubscription } from '../model/paddle-subscription.js'
import { PaddleTransaction } from '../model/paddle-transaction.js'
import type { PaddleEffectiveFrom, PaddleTransactionRequest } from './paddle-transaction-request.js'

/**
 * The ledger's client for the Paddle Billing API. Every failure is a PaddleApiError: Paddle's own `error.code`, or
 * `unavailable` (no answer), `invalid-response` (an answer that is not Paddle's shape) or `invalid-request` (refused
 * before sending). Ids put into a path are checked first, so no input can change the path.
 */
export class PaddleClient
{
    private static readonly AuthorizationHeader = 'Authorization'
    private static readonly ContentTypeHeader = 'Content-Type'
    private static readonly JsonContentType = 'application/json'
    private static readonly HttpsProtocol = 'https:'
    private static readonly HttpProtocol = 'http:'
    private static readonly LoopbackHosts: readonly string[] = ['127.0.0.1', 'localhost', '[::1]']
    private static readonly InvalidBaseUrlText = 'The Paddle base url must be an https url without query or fragment (http only on the loopback host)'
    private static readonly TrailingSlashes = /\/+$/
    private static readonly TransactionsPath = '/transactions'
    private static readonly SubscriptionsPath = '/subscriptions/'
    private static readonly CancelPath = '/cancel'
    private static readonly ProductsPath = '/products'
    private static readonly AutomaticCollection = 'automatic'
    private static readonly DefaultQuantity = 1
    private static readonly DataField = 'data'
    private static readonly ErrorField = 'error'
    private static readonly CodeField = 'code'
    private static readonly PaddleCodePattern = /^[a-z0-9_]{1,64}$/
    private static readonly Body = {
        Items: 'items',
        PriceId: 'price_id',
        Quantity: 'quantity',
        CustomData: 'custom_data',
        CustomerId: 'customer_id',
        CollectionMode: 'collection_mode',
        EffectiveFrom: 'effective_from',
    } as const

    private readonly baseUrl: string

    public constructor(baseUrl: string, private readonly key: PaddleApiKey, private readonly http: IPaddleHttp = new FetchPaddleHttp())
    {
        this.baseUrl = PaddleClient.CheckBaseUrl(baseUrl)
    }

    public async CreateTransaction(request: PaddleTransactionRequest): Promise<PaddleTransaction>
    {
        const B = PaddleClient.Body
        const quantity = request.Quantity ?? PaddleClient.DefaultQuantity
        if (!PaddleClient.IsId(request.PriceId) || !Number.isSafeInteger(quantity) || quantity < 1)
        {
            throw new PaddleApiError(0, PaddleErrorCode.InvalidRequest)
        }
        const customerId = request.CustomerId ?? null
        if (customerId !== null && !PaddleClient.IsId(customerId))
        {
            throw new PaddleApiError(0, PaddleErrorCode.InvalidRequest)
        }
        const body: Record<string, unknown> = {
            [B.Items]: [{ [B.PriceId]: request.PriceId, [B.Quantity]: quantity }],
            [B.CustomData]: { ...request.CustomData },
        }
        if (customerId !== null)
        {
            body[B.CustomerId] = customerId
        }
        body[B.CollectionMode] = PaddleClient.AutomaticCollection
        return this.Call(PaddleHttpMethod.Post, PaddleClient.TransactionsPath, body, data => PaddleTransaction.Parse(data))
    }

    public async GetSubscription(id: string): Promise<PaddleSubscription>
    {
        return this.Call(PaddleHttpMethod.Get, PaddleClient.SubscriptionPath(id), undefined, data => PaddleSubscription.Parse(data))
    }

    public async CancelSubscription(id: string, effectiveFrom: PaddleEffectiveFrom): Promise<PaddleSubscription>
    {
        const body = { [PaddleClient.Body.EffectiveFrom]: effectiveFrom }
        return this.Call(PaddleHttpMethod.Post, PaddleClient.SubscriptionPath(id) + PaddleClient.CancelPath, body, data => PaddleSubscription.Parse(data))
    }

    /** The first page of products (Paddle's default page size). */
    public async ListProducts(): Promise<readonly PaddleProduct[]>
    {
        return this.Call(PaddleHttpMethod.Get, PaddleClient.ProductsPath, undefined, data =>
        {
            if (!Array.isArray(data))
            {
                throw new PaddleDataError(PaddleClient.DataField)
            }
            return data.map((item: unknown) => PaddleProduct.Parse(item))
        })
    }

    private async Call<T>(method: PaddleHttpMethod, path: string, body: unknown, parse: (data: unknown) => T): Promise<T>
    {
        const request: PaddleHttpRequest = {
            Method: method,
            Url: this.baseUrl + path,
            Headers: {
                [PaddleClient.AuthorizationHeader]: this.key.AuthorizationValue(),
                [PaddleClient.ContentTypeHeader]: PaddleClient.JsonContentType,
            },
        }
        if (body !== undefined)
        {
            request.Body = JSON.stringify(body)
        }
        const reply = await this.Send(request)
        const json = PaddleClient.JsonOf(reply.Body)
        if (reply.Status < 200 || reply.Status > 299)
        {
            throw new PaddleApiError(reply.Status, PaddleClient.ErrorCodeOf(json))
        }
        try
        {
            if (!PaddleFields.IsObject(json) || !(PaddleClient.DataField in json))
            {
                throw new PaddleDataError(PaddleClient.DataField)
            }
            return parse(json[PaddleClient.DataField])
        }
        catch (err)
        {
            if (err instanceof PaddleDataError)
            {
                throw new PaddleApiError(reply.Status, PaddleErrorCode.InvalidResponse)
            }
            throw err
        }
    }

    private async Send(request: PaddleHttpRequest): Promise<PaddleHttpResponse>
    {
        try
        {
            return await this.http.Send(request)
        }
        catch (err)
        {
            throw err instanceof PaddleApiError ? err : new PaddleApiError(0, PaddleErrorCode.Unavailable)
        }
    }

    private static JsonOf(body: string): unknown
    {
        try
        {
            return JSON.parse(body) as unknown
        }
        catch
        {
            return undefined
        }
    }

    /** Paddle's `error.code` from its envelope, when it is a plain code; otherwise `invalid-response`. */
    private static ErrorCodeOf(json: unknown): string
    {
        const error = PaddleFields.IsObject(json) ? json[PaddleClient.ErrorField] : undefined
        const code = PaddleFields.IsObject(error) ? error[PaddleClient.CodeField] : undefined
        return typeof code === 'string' && PaddleClient.PaddleCodePattern.test(code) ? code : PaddleErrorCode.InvalidResponse
    }

    private static SubscriptionPath(id: string): string
    {
        if (!PaddleClient.IsId(id))
        {
            throw new PaddleApiError(0, PaddleErrorCode.InvalidRequest)
        }
        return PaddleClient.SubscriptionsPath + id
    }

    private static IsId(value: unknown): value is string
    {
        return typeof value === 'string' && PaddleReference.IdPattern.test(value)
    }

    private static CheckBaseUrl(baseUrl: string): string
    {
        let url: URL
        try
        {
            url = new URL(baseUrl)
        }
        catch
        {
            throw new Error(PaddleClient.InvalidBaseUrlText)
        }
        const secure = url.protocol === PaddleClient.HttpsProtocol
        const loopback = url.protocol === PaddleClient.HttpProtocol && PaddleClient.LoopbackHosts.includes(url.hostname)
        if ((!secure && !loopback) || url.search.length > 0 || url.hash.length > 0 || url.username.length > 0 || url.password.length > 0)
        {
            throw new Error(PaddleClient.InvalidBaseUrlText)
        }
        return (url.origin + url.pathname).replace(PaddleClient.TrailingSlashes, '')
    }
}
