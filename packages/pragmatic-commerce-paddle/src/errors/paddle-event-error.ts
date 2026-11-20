/** A webhook body that is not a Paddle event. The message is fixed text: never the body. */
export class PaddleEventError extends Error
{
    private static readonly ErrorName = 'PaddleEventError'
    private static readonly DefaultText = 'The body is not a Paddle event'

    public constructor(message: string = PaddleEventError.DefaultText)
    {
        super(message)
        this.name = PaddleEventError.ErrorName
    }
}

/** Paddle data (an event's `data` or an API reply's `data`) that is not the documented shape. Names the field, never
 *  the value. A PaddleEventError, so a webhook handler catching that also catches malformed event data; the client
 *  turns it into PaddleApiError `invalid-response`. */
export class PaddleDataError extends PaddleEventError
{
    private static readonly DataErrorName = 'PaddleDataError'
    private static readonly MessagePrefix = 'Paddle data is not valid at: '

    public constructor(public readonly Field: string)
    {
        super(PaddleDataError.MessagePrefix + Field)
        this.name = PaddleDataError.DataErrorName
    }
}
