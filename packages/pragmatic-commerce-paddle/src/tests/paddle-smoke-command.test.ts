import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PaddleSmokeCommand } from '../cli/paddle-smoke-command.js'
import { PaddleEnvironment } from '../paddle-environment.js'
import { PaddleHttpMethod } from '../http/paddle-http.js'
import { Fixtures, RecordedPaddleHttp } from './support/recorded-paddle-http.js'

class Output
{
    public Text = ''

    public readonly Write = (text: string): void => { this.Text += text }
}

describe('PaddleSmokeCommand', () =>
{
    const secret = 'pdl_sdbx_apikey_01hsmokesmokesmoke'
    let folder = ''
    let keyFile = ''

    before(async () =>
    {
        folder = await mkdtemp(join(tmpdir(), 'paddle-smoke-'))
        keyFile = join(folder, 'key.txt')
        await writeFile(keyFile, secret + '\n')
    })
    after(async () => { await rm(folder, { recursive: true, force: true }) })

    it('lists products against the sandbox by default and prints only the count', async () =>
    {
        const http = new RecordedPaddleHttp([{ Method: PaddleHttpMethod.Get, Url: PaddleEnvironment.Sandbox + '/products', Reply: { Status: 200, Body: await Fixtures.Text('products-list-reply') } }])
        const out = new Output()
        const code = await new PaddleSmokeCommand(out.Write, http).Run(['list-products', '--key-file', keyFile])
        assert.equal(code, 0)
        assert.equal(out.Text, 'ok 2 products\n')
        assert.equal(http.Sent[0].Headers['Authorization'], 'Bearer ' + secret)
    })

    it('uses the given base url', async () =>
    {
        const http = new RecordedPaddleHttp([{ Method: PaddleHttpMethod.Get, Url: 'http://127.0.0.1:9/products', Reply: { Status: 200, Body: await Fixtures.Text('products-list-reply') } }])
        const out = new Output()
        assert.equal(await new PaddleSmokeCommand(out.Write, http).Run(['list-products', '--base-url', 'http://127.0.0.1:9', '--key-file', keyFile]), 0)
        http.AssertDone()
    })

    it('prints only the error code on a Paddle failure', async () =>
    {
        const http = new RecordedPaddleHttp([{ Method: PaddleHttpMethod.Get, Url: PaddleEnvironment.Sandbox + '/products', Reply: { Status: 403, Body: JSON.stringify({ error: { type: 'request_error', code: 'forbidden', detail: 'LEAKY' } }) } }])
        const out = new Output()
        assert.equal(await new PaddleSmokeCommand(out.Write, http).Run(['list-products', '--key-file', keyFile]), 1)
        assert.equal(out.Text, 'failed forbidden\n')
    })

    it('fails on bad usage, a missing key file or a bad base url without naming the key', async () =>
    {
        const cases: Array<[string[], string]> = [
            [[], 'failed usage\n'],
            [['delete-everything', '--key-file', keyFile], 'failed usage\n'],
            [['list-products'], 'failed usage\n'],
            [['list-products', '--key-file'], 'failed usage\n'],
            [['list-products', '--key-file', keyFile, '--extra', 'x'], 'failed usage\n'],
            [['list-products', '--key-file', join(folder, 'missing.txt')], 'failed key-file\n'],
            [['list-products', '--key-file', keyFile, '--base-url', 'http://api.paddle.com'], 'failed base-url\n'],
        ]
        for (const [args, expected] of cases)
        {
            const out = new Output()
            assert.equal(await new PaddleSmokeCommand(out.Write, new RecordedPaddleHttp([])).Run(args), 1)
            assert.equal(out.Text, expected)
            assert.ok(!out.Text.includes(secret))
        }
    })
})
