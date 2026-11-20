import { inspect } from 'node:util'
import { PaddleSecretFile } from './paddle-secret-file.js'

/** A Paddle API key. The key is held in a private field; toString, JSON and inspect show a fixed placeholder. */
export class PaddleApiKey
{
    private static readonly Redacted = '[PaddleApiKey]'
    private static readonly BearerPrefix = 'Bearer '
    private static readonly InvalidText = 'The Paddle API key is empty or contains whitespace or control characters'
    private static readonly AllowedPattern = /^[\x21-\x7e]+$/

    readonly #value: string

    private constructor(value: string)
    {
        this.#value = value
    }

    public static async FromFile(path: string): Promise<PaddleApiKey>
    {
        return PaddleApiKey.FromValue(await PaddleSecretFile.Read(path))
    }

    public static FromValue(value: string): PaddleApiKey
    {
        const trimmed = value.trim()
        if (!PaddleApiKey.AllowedPattern.test(trimmed))
        {
            throw new Error(PaddleApiKey.InvalidText)
        }
        return new PaddleApiKey(trimmed)
    }

    public AuthorizationValue(): string
    {
        return PaddleApiKey.BearerPrefix + this.#value
    }

    public toString(): string
    {
        return PaddleApiKey.Redacted
    }

    public toJSON(): string
    {
        return PaddleApiKey.Redacted
    }

    public [inspect.custom](): string
    {
        return PaddleApiKey.Redacted
    }
}
