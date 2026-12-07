import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LedgerDaemon } from '../ledger-daemon.js'

/** The daemon's startup: the approval-email line and the all-or-none SMTP group's configuration exit. The database is
 *  a closed loopback port, so a run that gets past its settings fails to compose (exit 1) without listening. */
class DaemonFixture
{
    public static readonly Password = 'smtp-pa55word-sentinel'
    private static readonly Dir = mkdtempSync(join(tmpdir(), 'ledger-daemon-'))

    public static File(name: string, content: string | Buffer): string
    {
        const path = join(DaemonFixture.Dir, name)
        writeFileSync(path, content)
        return path
    }

    public static Environment(): Record<string, string>
    {
        const F = DaemonFixture
        return {
            PRAGMATIC_LEDGER_PUBLIC_URL: 'http://127.0.0.1',
            PRAGMATIC_LEDGER_DATABASE_URL_FILE: F.File('db', 'postgres://ledger:x@127.0.0.1:1/ledger'),
            PRAGMATIC_LEDGER_REALM_ISSUER: 'https://login.pragmatic-tech.ai/realms/pragmatic',
            PRAGMATIC_LEDGER_REALM_CLIENT_ID: 'pragmatic-ledger',
            PRAGMATIC_LEDGER_REALM_CLIENT_SECRET_FILE: F.File('client', 'realm-client-secret\n'),
            PRAGMATIC_LEDGER_SESSION_TOKEN_KEY_FILE: F.File('token-key', randomBytes(32).toString('base64url')),
            PRAGMATIC_LEDGER_API_SECRET_FILE: F.File('api', randomBytes(32)),
            PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE: F.File('paddle', 'pdl_sdbx_apikey_test\n'),
            PRAGMATIC_LEDGER_PADDLE_WEBHOOK_SECRET_FILE: F.File('hook', 'pdl_ntfset_secret\n'),
            PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL: 'http://127.0.0.1:9',
            PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE: F.File('ent', randomBytes(32)),
        }
    }
}

describe('LedgerDaemon startup', () =>
{
    let out: string[]
    let err: string[]

    beforeEach(() =>
    {
        out = []
        err = []
        mock.method(console, 'log', (...parts: unknown[]) => { out.push(parts.map(String).join(' ')) })
        mock.method(console, 'error', (...parts: unknown[]) => { err.push(parts.map(String).join(' ')) })
    })

    afterEach(() => mock.restoreAll())

    it('no SMTP settings: exactly one startup line says approval email is off', async () =>
    {
        assert.equal(await LedgerDaemon.Run(DaemonFixture.Environment()), LedgerDaemon.FailedExitCode)
        const lines = [...out, ...err].filter(line => line.includes('approval email'))
        assert.deepEqual(lines, ['pragmatic-ledger approval email: off (no SMTP settings)'])
    })

    it('the whole SMTP group: one startup line, on, with the recipient count alone', async () =>
    {
        const env = {
            ...DaemonFixture.Environment(),
            PRAGMATIC_LEDGER_SMTP_HOST: 'smtp.example.com',
            PRAGMATIC_LEDGER_SMTP_PORT: '587',
            PRAGMATIC_LEDGER_SMTP_TLS: 'starttls',
            PRAGMATIC_LEDGER_SMTP_USER: 'ledger-mailer',
            PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE: DaemonFixture.File('smtp-password', DaemonFixture.Password),
            PRAGMATIC_LEDGER_SMTP_FROM: 'noreply@pragmatic-tech.ai',
            PRAGMATIC_LEDGER_APPROVAL_NOTIFY_TO: 'ann@pragmatic-tech.ai',
        }
        assert.equal(await LedgerDaemon.Run(env), LedgerDaemon.FailedExitCode)
        assert.deepEqual([...out, ...err].filter(line => line.includes('approval email')), ['pragmatic-ledger approval email: on (1 recipients)'])
        assert.ok([...out, ...err].every(line => !line.includes(DaemonFixture.Password) && !line.includes('ann@')))
    })

    it('a partial SMTP group (host set, password file missing) refuses to start: exit 78 naming the missing settings', async () =>
    {
        const env = { ...DaemonFixture.Environment(), PRAGMATIC_LEDGER_SMTP_HOST: 'smtp.example.com' }
        assert.equal(await LedgerDaemon.Run(env), LedgerDaemon.ConfigExitCode)
        const text = err.join('\n')
        for (const name of ['PRAGMATIC_LEDGER_SMTP_PORT', 'PRAGMATIC_LEDGER_SMTP_TLS', 'PRAGMATIC_LEDGER_SMTP_USER', 'PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE', 'PRAGMATIC_LEDGER_SMTP_FROM', 'PRAGMATIC_LEDGER_APPROVAL_NOTIFY_TO'])
        {
            assert.match(text, new RegExp('missing ' + name + ' '))
        }
        assert.ok(!text.includes('PRAGMATIC_LEDGER_SMTP_HOST'), 'the setting that is present is not named')
        assert.equal(out.filter(line => line.includes('approval email')).length, 0, 'no startup line for a refused start')
    })
})
