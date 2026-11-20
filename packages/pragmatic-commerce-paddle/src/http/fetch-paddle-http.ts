import { PaddleApiError, PaddleErrorCode } from '../errors/paddle-api-error.js'
import type { IPaddleHttp, PaddleHttpRequest, PaddleHttpResponse } from './paddle-http.js'

/** The production transport: the global fetch with a timeout, no redirects, and a cap on the reply size. No answer is
 *  PaddleApiError(0, `unavailable`); a reply over the cap is `invalid-response`. */
export class FetchPaddleHttp implements IPaddleHttp
{
    public static readonly DefaultTimeoutMs = 10_000
    public static readonly MaxReplyBytes = 1024 * 1024
    private static readonly NoRedirect: RequestRedirect = 'error'
    private static readonly Encoding: BufferEncoding = 'utf8'
    private static readonly EmptyBody = ''

    public constructor(private readonly timeoutMs: number = FetchPaddleHttp.DefaultTimeoutMs)
    {
    }

    public async Send(request: PaddleHttpRequest): Promise<PaddleHttpResponse>
    {
        let response: Response
        let body: string
        try
        {
            response = await fetch(request.Url, {
                method: request.Method,
                headers: request.Headers,
                body: request.Body,
                redirect: FetchPaddleHttp.NoRedirect,
                signal: AbortSignal.timeout(this.timeoutMs),
            })
            body = await FetchPaddleHttp.ReadCapped(response)
        }
        catch (err)
        {
            throw err instanceof PaddleApiError ? err : new PaddleApiError(0, PaddleErrorCode.Unavailable)
        }
        return { Status: response.status, Body: body }
    }

    private static async ReadCapped(response: Response): Promise<string>
    {
        if (response.body === null)
        {
            return FetchPaddleHttp.EmptyBody
        }
        const reader = response.body.getReader()
        const chunks: Uint8Array[] = []
        let size = 0
        for (;;)
        {
            const { done, value } = await reader.read()
            if (done)
            {
                break
            }
            size += value.byteLength
            if (size > FetchPaddleHttp.MaxReplyBytes)
            {
                await reader.cancel()
                throw new PaddleApiError(response.status, PaddleErrorCode.InvalidResponse)
            }
            chunks.push(value)
        }
        return Buffer.concat(chunks).toString(FetchPaddleHttp.Encoding)
    }
}
