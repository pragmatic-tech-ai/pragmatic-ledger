import { PaddleApiKey } from '../auth/paddle-api-key.js'
import { PaddleClient } from '../client/paddle-client.js'
import { PaddleApiError, PaddleErrorCode } from '../errors/paddle-api-error.js'
import type { IPaddleHttp } from '../http/paddle-http.js'
import { PaddleEnvironment } from '../paddle-environment.js'

/** Why the smoke check failed before or outside a Paddle call. */
export enum PaddleSmokeFailure
{
    Usage = 'usage',
    KeyFile = 'key-file',
    BaseUrl = 'base-url',
}

/**
 * `paddle-smoke list-products --key-file <path> [--base-url <url>]`: lists the first page of products and prints only
 * `ok <n> products` or `failed <code>` (never the key, never product data). Returns the exit code.
 */
export class PaddleSmokeCommand
{
    private static readonly ListProductsCommand = 'list-products'
    private static readonly KeyFileOption = '--key-file'
    private static readonly BaseUrlOption = '--base-url'
    private static readonly OkPrefix = 'ok '
    private static readonly ProductsSuffix = ' products'
    private static readonly FailedPrefix = 'failed '
    private static readonly LineEnd = '\n'
    private static readonly Success = 0
    private static readonly Failure = 1

    public constructor(private readonly write: (text: string) => void, private readonly http?: IPaddleHttp)
    {
    }

    public async Run(args: readonly string[]): Promise<number>
    {
        const [command, ...rest] = args
        if (command !== PaddleSmokeCommand.ListProductsCommand)
        {
            return this.Fail(PaddleSmokeFailure.Usage)
        }
        const options = PaddleSmokeCommand.OptionsOf(rest)
        const keyFile = options?.get(PaddleSmokeCommand.KeyFileOption)
        if (options === null || keyFile === undefined)
        {
            return this.Fail(PaddleSmokeFailure.Usage)
        }
        let key: PaddleApiKey
        try
        {
            key = await PaddleApiKey.FromFile(keyFile)
        }
        catch
        {
            return this.Fail(PaddleSmokeFailure.KeyFile)
        }
        let client: PaddleClient
        try
        {
            client = new PaddleClient(options.get(PaddleSmokeCommand.BaseUrlOption) ?? PaddleEnvironment.Sandbox, key, this.http)
        }
        catch
        {
            return this.Fail(PaddleSmokeFailure.BaseUrl)
        }
        try
        {
            const products = await client.ListProducts()
            this.write(PaddleSmokeCommand.OkPrefix + products.length + PaddleSmokeCommand.ProductsSuffix + PaddleSmokeCommand.LineEnd)
            return PaddleSmokeCommand.Success
        }
        catch (err)
        {
            return this.Fail(err instanceof PaddleApiError ? err.Code : PaddleErrorCode.Unavailable)
        }
    }

    private Fail(code: string): number
    {
        this.write(PaddleSmokeCommand.FailedPrefix + code + PaddleSmokeCommand.LineEnd)
        return PaddleSmokeCommand.Failure
    }

    /** `--key-file` and `--base-url`, each at most once with a value; anything else is a usage error (null). */
    private static OptionsOf(args: readonly string[]): Map<string, string> | null
    {
        const known = [PaddleSmokeCommand.KeyFileOption, PaddleSmokeCommand.BaseUrlOption]
        const options = new Map<string, string>()
        for (let at = 0; at < args.length; at += 2)
        {
            const name = args[at]
            const value = args[at + 1]
            if (!known.includes(name) || options.has(name) || value === undefined)
            {
                return null
            }
            options.set(name, value)
        }
        return options
    }
}
