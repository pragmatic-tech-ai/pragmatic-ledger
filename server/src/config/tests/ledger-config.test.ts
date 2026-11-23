import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ComponentDescriptorCodec } from '@pragmatic-tech-ai/pragmatic-component'
import { LedgerComponent } from '../ledger-component.js'
import { LedgerComponentCli } from '../ledger-component-cli.js'
import { LedgerSettings, LedgerSettingsError } from '../ledger-settings.js'

class ConfigFixture
{
    public static readonly Dir = mkdtempSync(join(tmpdir(), 'ledger-config-'))

    public static Secret(name: string): string
    {
        const path = join(ConfigFixture.Dir, name)
        writeFileSync(path, 'x'.repeat(40))
        return path
    }

    public static Environment(): Record<string, string>
    {
        return {
            PRAGMATIC_LEDGER_PUBLIC_URL: 'https://ledger.mesh.pragmatic-tech.ai',
            PRAGMATIC_LEDGER_DATABASE_URL_FILE: ConfigFixture.Secret('db'),
            PRAGMATIC_LEDGER_REALM_ISSUER: 'https://login.pragmatic-tech.ai/realms/pragmatic',
            PRAGMATIC_LEDGER_REALM_CLIENT_ID: 'pragmatic-ledger',
            PRAGMATIC_LEDGER_REALM_CLIENT_SECRET_FILE: ConfigFixture.Secret('client'),
            PRAGMATIC_LEDGER_SESSION_TOKEN_KEY_FILE: ConfigFixture.Secret('token-key'),
            PRAGMATIC_LEDGER_API_SECRET_FILE: ConfigFixture.Secret('api'),
            PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE: ConfigFixture.Secret('paddle'),
            PRAGMATIC_LEDGER_PADDLE_WEBHOOK_SECRET_FILE: ConfigFixture.Secret('hook'),
            PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL: 'http://platform-admin.mesh:7300',
            PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE: ConfigFixture.Secret('ent'),
        }
    }
}

describe('LedgerComponent', () =>
{
    it('declares the staff role, a Postgres database, two ports and health on the app port', () =>
    {
        const json = JSON.parse(LedgerComponent.Descriptor().ToCanonicalJson()) as Record<string, unknown>
        const parsed = ComponentDescriptorCodec.Parse(LedgerComponent.Descriptor().ToCanonicalJson())
        assert.equal(parsed.Name, 'pragmatic-ledger')
        assert.deepEqual(parsed.Roles.map(r => r.Name), ['staff'])
        assert.ok(JSON.stringify(json).includes('"postgres":true'))
        assert.ok(JSON.stringify(json).includes('"webhook"'))
    })

    it('marks every file setting secret and every secret required', () =>
    {
        for (const setting of LedgerComponent.Settings)
        {
            assert.equal(setting.Secret, setting.Source.endsWith('_FILE'), setting.Source)
            if (setting.Secret)
            {
                assert.equal(setting.Required, true, setting.Source)
            }
        }
    })

    it('has a stable digest and the repository version', () =>
    {
        assert.equal(LedgerComponent.Descriptor().ContentDigest(), LedgerComponent.Descriptor().ContentDigest())
        const root = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')) as { version: string }
        assert.equal(LedgerComponent.Version, root.version)
    })
})

describe('LedgerComponentCli', () =>
{
    const Run = (argv: string[]): { Code: number, Out: string[], Err: string[] } =>
    {
        const out: string[] = []
        const err: string[] = []
        const code = LedgerComponentCli.Run(argv, { Out: line => out.push(line), Err: line => err.push(line) })
        return { Code: code, Out: out, Err: err }
    }

    it('prints the digest and emits the descriptor that hashes to it', () =>
    {
        const digest = Run(['digest']).Out[0] as string
        assert.match(digest, /^sha256:[0-9a-f]{64}$/)
        const file = join(ConfigFixture.Dir, 'out', 'component.json')
        assert.equal(Run(['emit', '--out', file, '--digest', digest]).Code, 0)
        assert.equal(readFileSync(file, 'utf8'), LedgerComponent.Descriptor().ToCanonicalJson())
    })

    it('refuses a digest that is not the descriptor\'s, and bad usage', () =>
    {
        assert.equal(Run(['emit', '--out', join(ConfigFixture.Dir, 'x.json'), '--digest', 'sha256:' + '0'.repeat(64)]).Code, 1)
        assert.equal(Run(['emit']).Code, 2)
        assert.equal(Run(['nope']).Code, 2)
    })
})

describe('LedgerSettings', () =>
{
    it('reads every setting, with defaults', () =>
    {
        const settings = LedgerSettings.FromEnvironment(ConfigFixture.Environment())
        assert.equal(settings.Port, 8080)
        assert.equal(settings.WebhookPort, 8081)
        assert.equal(settings.Bind, '0.0.0.0')
        assert.equal(settings.PaddleApiUrl, 'https://sandbox-api.paddle.com')
        assert.equal(settings.WebhookToleranceSeconds, 5)
        assert.equal(settings.TrustedProxy, false)
        assert.deepEqual(settings.AllowedHosts, [])
        assert.equal(settings.PublicUrl.host, 'ledger.mesh.pragmatic-tech.ai')
        assert.equal(settings.RealmDiscoveryUrl, undefined)
        assert.equal(settings.OidcCaBundleFile, undefined)
    })

    it('defaults the central login to the central realm and the cabinet as audience (the tokens it forwards)', () =>
    {
        const settings = LedgerSettings.FromEnvironment(ConfigFixture.Environment())
        assert.equal(settings.CentralIssuer, 'https://login.pragmatic-tech.ai/realms/central')
        assert.equal(settings.CentralAudience, 'pragmatic-cabinet')
        const pinned = LedgerSettings.FromEnvironment({ ...ConfigFixture.Environment(), PRAGMATIC_LEDGER_CENTRAL_ISSUER: 'https://login.test/realms/central', PRAGMATIC_LEDGER_CENTRAL_AUDIENCE: 'cabinet-dev' })
        assert.equal(pinned.CentralIssuer, 'https://login.test/realms/central')
        assert.equal(pinned.CentralAudience, 'cabinet-dev')
    })

    it('reads the OIDC CA bundle file (a realm on a private CA) and refuses one it cannot read', () =>
    {
        const env = ConfigFixture.Environment()
        env.PRAGMATIC_LEDGER_OIDC_CA_BUNDLE = ConfigFixture.Secret('ca.pem')
        assert.equal(LedgerSettings.FromEnvironment(env).OidcCaBundleFile, env.PRAGMATIC_LEDGER_OIDC_CA_BUNDLE)
        env.PRAGMATIC_LEDGER_OIDC_CA_BUNDLE = join(ConfigFixture.Dir, 'no-ca.pem')
        assert.throws(() => LedgerSettings.FromEnvironment(env), (err: unknown) => err instanceof LedgerSettingsError && err.Problems.includes('unreadable file PRAGMATIC_LEDGER_OIDC_CA_BUNDLE') && !err.message.includes('no-ca.pem'))
    })

    it('refuses to start without its secrets, naming the variables and never a value', () =>
    {
        const env = ConfigFixture.Environment()
        delete env.PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE
        env.PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE = join(ConfigFixture.Dir, 'missing-file')
        env.PRAGMATIC_LEDGER_PORT = '99999'
        env.PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL = 'ftp://nope'
        assert.throws(() => LedgerSettings.FromEnvironment(env), (err: unknown) =>
        {
            assert.ok(err instanceof LedgerSettingsError)
            assert.deepEqual([...err.Problems].sort(), [
                'invalid PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL',
                'invalid PRAGMATIC_LEDGER_PORT',
                'missing PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE',
                'unreadable secret file PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE',
            ])
            assert.ok(!err.message.includes('missing-file'))
            return true
        })
    })

    it('an empty environment names every required setting', () =>
    {
        assert.throws(() => LedgerSettings.FromEnvironment({}), (err: unknown) => err instanceof LedgerSettingsError && err.Problems.length === LedgerComponent.Settings.filter(s => s.Required).length)
    })
})
