import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PaddleHttpMethod } from '../../http/paddle-http.js'
import type { IPaddleHttp, PaddleHttpRequest, PaddleHttpResponse } from '../../http/paddle-http.js'

/** One expected request and the reply recorded for it. `Body` is compared as parsed JSON; `Headers` must match exactly. */
export interface RecordedExchange
{
    Method: PaddleHttpMethod
    Url: string
    Headers?: Record<string, string>
    Body?: unknown
    Reply: PaddleHttpResponse
}

/** The test double behind the HTTP seam: answers each request with the next recorded reply after asserting it is the
 *  request expected (method, url, headers, JSON body). Never touches the network. */
export class RecordedPaddleHttp implements IPaddleHttp
{
    private readonly sent: PaddleHttpRequest[] = []
    private next = 0

    public constructor(private readonly exchanges: readonly RecordedExchange[])
    {
    }

    public get Sent(): readonly PaddleHttpRequest[]
    {
        return this.sent
    }

    public async Send(request: PaddleHttpRequest): Promise<PaddleHttpResponse>
    {
        this.sent.push(request)
        const exchange = this.exchanges[this.next]
        assert.ok(exchange, 'an unexpected request was sent')
        this.next++
        assert.equal(request.Method, exchange.Method)
        assert.equal(request.Url, exchange.Url)
        if (exchange.Headers !== undefined)
        {
            assert.deepEqual(request.Headers, exchange.Headers)
        }
        if (exchange.Body === undefined)
        {
            assert.equal(request.Body, undefined)
        }
        else
        {
            assert.equal(typeof request.Body, 'string')
            assert.deepEqual(JSON.parse(request.Body as string), exchange.Body)
        }
        return exchange.Reply
    }

    public AssertDone(): void
    {
        assert.equal(this.next, this.exchanges.length, 'not every recorded request was sent')
    }
}

/** A transport that always fails the way a dead network does. */
export class FailingPaddleHttp implements IPaddleHttp
{
    public constructor(private readonly error: Error)
    {
    }

    public async Send(): Promise<PaddleHttpResponse>
    {
        throw this.error
    }
}

/** Reads the recorded fixtures next to the tests. */
export class Fixtures
{
    private static readonly Folder = new URL('../fixtures/', import.meta.url)
    private static readonly Extension = '.json'

    public static async Text(name: string): Promise<string>
    {
        return readFile(new URL(name + Fixtures.Extension, Fixtures.Folder), 'utf8')
    }

    public static async Json(name: string): Promise<Record<string, unknown>>
    {
        return JSON.parse(await Fixtures.Text(name)) as Record<string, unknown>
    }

    public static async Data(name: string): Promise<unknown>
    {
        return (await Fixtures.Json(name)).data
    }
}
