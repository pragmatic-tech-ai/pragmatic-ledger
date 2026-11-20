import { createHmac, timingSafeEqual } from 'node:crypto'
import { inspect } from 'node:util'
import { PaddleSecretFile } from '../auth/paddle-secret-file.js'

/**
 * Verifies Paddle's `Paddle-Signature` webhook header: `ts=<unix seconds>;h1=<hex>[;h1=<hex>…]`. The signed payload is
 * `<ts>:<raw body>`, HMAC-SHA256 keyed with the notification destination's secret. Any h1 may match (several are sent
 * while a secret rotates); comparison is constant-time; a timestamp further than the tolerance from now, or a
 * malformed header, fails. The secret is held privately and never shown.
 */
export class PaddleWebhookSignature
{
    public static readonly HeaderName = 'Paddle-Signature'
    public static readonly DefaultToleranceSeconds = 5
    private static readonly Redacted = '[PaddleWebhookSignature]'
    private static readonly EmptySecretText = 'The Paddle webhook secret is empty'
    private static readonly PartSeparator = ';'
    private static readonly KeyValueSeparator = '='
    private static readonly PayloadSeparator = ':'
    private static readonly TimestampKey = 'ts'
    private static readonly SignatureKey = 'h1'
    private static readonly Algorithm = 'sha256'
    private static readonly HexEncoding = 'hex'
    private static readonly TimestampPattern = /^\d{1,12}$/
    private static readonly SignaturePattern = /^[0-9a-f]{64}$/i

    readonly #secret: string

    public constructor(
        secret: string,
        private readonly toleranceSeconds: number = PaddleWebhookSignature.DefaultToleranceSeconds,
        private readonly now: () => Date = () => new Date())
    {
        const trimmed = secret.trim()
        if (trimmed.length === 0)
        {
            throw new Error(PaddleWebhookSignature.EmptySecretText)
        }
        this.#secret = trimmed
    }

    public static async FromFile(path: string, toleranceSeconds?: number): Promise<PaddleWebhookSignature>
    {
        return new PaddleWebhookSignature(await PaddleSecretFile.Read(path), toleranceSeconds)
    }

    public Verify(header: string | undefined, rawBody: string): boolean
    {
        if (header === undefined)
        {
            return false
        }
        let timestamp: string | null = null
        const signatures: Buffer[] = []
        for (const part of header.split(PaddleWebhookSignature.PartSeparator))
        {
            const at = part.indexOf(PaddleWebhookSignature.KeyValueSeparator)
            if (at < 0)
            {
                return false
            }
            const key = part.slice(0, at).trim()
            const value = part.slice(at + 1).trim()
            if (key === PaddleWebhookSignature.TimestampKey)
            {
                if (timestamp !== null || !PaddleWebhookSignature.TimestampPattern.test(value))
                {
                    return false
                }
                timestamp = value
            }
            else if (key === PaddleWebhookSignature.SignatureKey)
            {
                if (!PaddleWebhookSignature.SignaturePattern.test(value))
                {
                    return false
                }
                signatures.push(Buffer.from(value, PaddleWebhookSignature.HexEncoding))
            }
        }
        if (timestamp === null || signatures.length === 0 || !this.IsFresh(Number(timestamp)))
        {
            return false
        }
        const expected = createHmac(PaddleWebhookSignature.Algorithm, this.#secret)
            .update(timestamp + PaddleWebhookSignature.PayloadSeparator + rawBody)
            .digest()
        let matched = false
        for (const signature of signatures)
        {
            matched = (signature.length === expected.length && timingSafeEqual(signature, expected)) || matched
        }
        return matched
    }

    public toString(): string
    {
        return PaddleWebhookSignature.Redacted
    }

    public toJSON(): string
    {
        return PaddleWebhookSignature.Redacted
    }

    public [inspect.custom](): string
    {
        return PaddleWebhookSignature.Redacted
    }

    private IsFresh(timestampSeconds: number): boolean
    {
        return Math.abs(this.now().getTime() / 1000 - timestampSeconds) <= this.toleranceSeconds
    }
}
