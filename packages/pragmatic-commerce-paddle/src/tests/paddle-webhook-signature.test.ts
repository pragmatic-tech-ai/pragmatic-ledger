import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { inspect } from 'node:util'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PaddleWebhookSignature } from '../webhooks/paddle-webhook-signature.js'

class Sign
{
    public static H1(secret: string, ts: number, body: string): string
    {
        return createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex')
    }
}

describe('PaddleWebhookSignature', () =>
{
    const secret = 'pdl_ntfset_01hsecretsecret_abcdef'
    const ts = 1671552777
    const now = (): Date => new Date(ts * 1000 + 2000)
    const body = '{"event_id":"evt_01hv8x2acma2gz3he5gxv1fxhz"}'
    const good = Sign.H1(secret, ts, body)
    const signature = new PaddleWebhookSignature(secret, 5, now)
    let folder = ''

    before(async () => { folder = await mkdtemp(join(tmpdir(), 'paddle-secret-')) })
    after(async () => { await rm(folder, { recursive: true, force: true }) })

    it('accepts a valid signature', () =>
    {
        assert.equal(signature.Verify(`ts=${ts};h1=${good}`, body), true)
    })

    it('accepts any matching h1 during secret rotation', () =>
    {
        const other = Sign.H1('pdl_ntfset_old', ts, body)
        assert.equal(signature.Verify(`ts=${ts};h1=${other};h1=${good}`, body), true)
        assert.equal(new PaddleWebhookSignature('pdl_ntfset_old', 5, now).Verify(`ts=${ts};h1=${other};h1=${good}`, body), true)
    })

    it('rejects a wrong secret, a changed body or a changed timestamp', () =>
    {
        assert.equal(new PaddleWebhookSignature('pdl_ntfset_other', 5, now).Verify(`ts=${ts};h1=${good}`, body), false)
        assert.equal(signature.Verify(`ts=${ts};h1=${good}`, body + ' '), false)
        assert.equal(signature.Verify(`ts=${ts + 1};h1=${good}`, body), false)
    })

    it('rejects a timestamp outside the tolerance', () =>
    {
        const late = new PaddleWebhookSignature(secret, 5, () => new Date(ts * 1000 + 6000))
        assert.equal(late.Verify(`ts=${ts};h1=${good}`, body), false)
        const early = new PaddleWebhookSignature(secret, 5, () => new Date(ts * 1000 - 6000))
        assert.equal(early.Verify(`ts=${ts};h1=${good}`, body), false)
        const wide = new PaddleWebhookSignature(secret, 10, () => new Date(ts * 1000 + 6000))
        assert.equal(wide.Verify(`ts=${ts};h1=${good}`, body), true)
    })

    it('rejects a missing or malformed header', () =>
    {
        const headers = [
            undefined,
            '',
            `h1=${good}`,
            `ts=${ts}`,
            `ts=abc;h1=${good}`,
            `ts=${ts};h1=${good.slice(2)}`,
            `ts=${ts};h1=zz${good.slice(2)}`,
            `ts=${ts};ts=${ts};h1=${good}`,
            `ts=${ts};h1`,
            `garbage`,
        ]
        for (const header of headers)
        {
            assert.equal(signature.Verify(header, body), false, String(header))
        }
    })

    it('never reveals the secret', () =>
    {
        assert.ok(!String(signature).includes(secret))
        assert.ok(!JSON.stringify({ signature }).includes(secret))
        assert.ok(!inspect(signature, { showHidden: true, depth: 5 }).includes(secret))
    })

    it('refuses an empty secret', () =>
    {
        assert.throws(() => new PaddleWebhookSignature('  '))
    })

    it('reads the secret from a file, naming only the path on failure', async () =>
    {
        const path = join(folder, 'secret.txt')
        await writeFile(path, secret + '\n')
        const fromFile = await PaddleWebhookSignature.FromFile(path)
        assert.equal(fromFile.Verify(`ts=${Math.floor(Date.now() / 1000)};h1=${Sign.H1(secret, Math.floor(Date.now() / 1000), body)}`, body), true)
        const missing = join(folder, 'missing.txt')
        await assert.rejects(PaddleWebhookSignature.FromFile(missing), (err: Error) => err.message.includes(missing))
        const empty = join(folder, 'empty.txt')
        await writeFile(empty, '\n')
        await assert.rejects(PaddleWebhookSignature.FromFile(empty), (err: Error) => err.message.includes(empty))
    })
})
