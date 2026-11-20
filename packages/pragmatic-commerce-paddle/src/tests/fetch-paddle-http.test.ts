import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { FetchPaddleHttp } from '../http/fetch-paddle-http.js'
import { PaddleHttpMethod } from '../http/paddle-http.js'
import { PaddleApiError } from '../errors/paddle-api-error.js'

/** Swaps the global fetch for a fake so these tests never reach the network. */
class FakeFetch
{
    private static readonly original = globalThis.fetch
    public static Calls: Array<{ Url: string, Init: RequestInit }> = []

    public static Answer(respond: (url: string, init: RequestInit) => Promise<Response>): void
    {
        FakeFetch.Calls = []
        globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) =>
        {
            FakeFetch.Calls.push({ Url: String(input), Init: init ?? {} })
            return respond(String(input), init ?? {})
        }) as typeof fetch
    }

    public static Restore(): void
    {
        globalThis.fetch = FakeFetch.original
    }
}

describe('FetchPaddleHttp', () =>
{
    afterEach(() => FakeFetch.Restore())

    it('sends method, headers, body and a timeout signal, and returns status and body', async () =>
    {
        FakeFetch.Answer(async () => new Response('{"data":[]}', { status: 201 }))
        const reply = await new FetchPaddleHttp(500).Send({ Method: PaddleHttpMethod.Post, Url: 'https://sandbox-api.paddle.com/transactions', Headers: { 'Content-Type': 'application/json' }, Body: '{}' })
        assert.deepEqual(reply, { Status: 201, Body: '{"data":[]}' })
        const call = FakeFetch.Calls[0]
        assert.equal(call.Url, 'https://sandbox-api.paddle.com/transactions')
        assert.equal(call.Init.method, 'POST')
        assert.equal(call.Init.body, '{}')
        assert.deepEqual(call.Init.headers, { 'Content-Type': 'application/json' })
        assert.ok(call.Init.signal instanceof AbortSignal)
    })

    it('maps a transport failure to unavailable without its message', async () =>
    {
        FakeFetch.Answer(async () => { throw new TypeError('fetch failed: secret-host') })
        await assert.rejects(new FetchPaddleHttp().Send({ Method: PaddleHttpMethod.Get, Url: 'https://api.paddle.com/products', Headers: {} }), (err: unknown) =>
        {
            assert.ok(err instanceof PaddleApiError)
            assert.equal(err.Status, 0)
            assert.equal(err.Code, 'unavailable')
            assert.ok(!err.message.includes('secret-host'))
            return true
        })
    })

    it('refuses a reply larger than the cap', async () =>
    {
        FakeFetch.Answer(async () => new Response('x'.repeat(FetchPaddleHttp.MaxReplyBytes + 1), { status: 200 }))
        await assert.rejects(new FetchPaddleHttp().Send({ Method: PaddleHttpMethod.Get, Url: 'https://api.paddle.com/products', Headers: {} }), (err: unknown) =>
        {
            assert.ok(err instanceof PaddleApiError)
            assert.equal(err.Code, 'invalid-response')
            assert.equal(err.Status, 200)
            return true
        })
    })
})
