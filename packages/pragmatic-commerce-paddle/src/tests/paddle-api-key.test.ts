import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { inspect } from 'node:util'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PaddleApiKey } from '../auth/paddle-api-key.js'

describe('PaddleApiKey', () =>
{
    const secret = 'pdl_sdbx_apikey_01habcdefghijklmnop'
    let folder = ''

    before(async () => { folder = await mkdtemp(join(tmpdir(), 'paddle-key-')) })
    after(async () => { await rm(folder, { recursive: true, force: true }) })

    it('makes the bearer authorization value', () =>
    {
        assert.equal(PaddleApiKey.FromValue(secret).AuthorizationValue(), 'Bearer ' + secret)
    })

    it('never reveals the key through toString, JSON or inspect', () =>
    {
        const key = PaddleApiKey.FromValue(secret)
        assert.ok(!String(key).includes(secret))
        assert.ok(!`${key}`.includes(secret))
        assert.ok(!JSON.stringify({ key }).includes(secret))
        assert.ok(!inspect(key, { showHidden: true, depth: 5 }).includes(secret))
        assert.ok(!inspect(key, { showHidden: true, depth: 5 }).includes('apikey_01h'))
    })

    it('refuses an empty value or one that would break the header', () =>
    {
        assert.throws(() => PaddleApiKey.FromValue('   '))
        assert.throws(() => PaddleApiKey.FromValue('abc\r\nX-Evil: 1'))
        assert.throws(() => PaddleApiKey.FromValue('abc def'))
    })

    it('reads and trims the key file', async () =>
    {
        const path = join(folder, 'key.txt')
        await writeFile(path, '  ' + secret + '\n')
        assert.equal((await PaddleApiKey.FromFile(path)).AuthorizationValue(), 'Bearer ' + secret)
    })

    it('refuses an empty or unreadable key file naming only the path', async () =>
    {
        const empty = join(folder, 'empty.txt')
        await writeFile(empty, ' \n')
        await assert.rejects(PaddleApiKey.FromFile(empty), (err: Error) => err.message.includes(empty))
        const missing = join(folder, 'missing.txt')
        await assert.rejects(PaddleApiKey.FromFile(missing), (err: Error) => err.message.includes(missing) && !err.message.includes('ENOENT'))
    })
})
