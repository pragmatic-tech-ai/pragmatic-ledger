/** The codes this package raises itself; any other PaddleApiError code is Paddle's own `error.code`. */
export enum PaddleErrorCode
{
    /** No answer: the network failed or timed out (status 0). */
    Unavailable = 'unavailable',
    /** An answer that is not Paddle's documented shape, or too large. */
    InvalidResponse = 'invalid-response',
    /** A request refused before sending (a malformed id, price or quantity; status 0). */
    InvalidRequest = 'invalid-request',
}

/** A failed Paddle API call. The message is fixed text plus the code: never Paddle's detail, the reply body or the key. */
export class PaddleApiError extends Error
{
    private static readonly ErrorName = 'PaddleApiError'
    private static readonly MessagePrefix = 'The Paddle API call failed: '

    public constructor(public readonly Status: number, public readonly Code: string)
    {
        super(PaddleApiError.MessagePrefix + Code)
        this.name = PaddleApiError.ErrorName
    }
}
