/** The HTTP methods the Paddle client uses. */
export enum PaddleHttpMethod
{
    Get = 'GET',
    Post = 'POST',
    Patch = 'PATCH',
}

export interface PaddleHttpRequest
{
    Method: PaddleHttpMethod
    Url: string
    Headers: Record<string, string>
    Body?: string
}

export interface PaddleHttpResponse
{
    Status: number
    Body: string
}

/** The seam between the Paddle client and the network: production uses FetchPaddleHttp, tests a recorded double. */
export interface IPaddleHttp
{
    Send(request: PaddleHttpRequest): Promise<PaddleHttpResponse>
}
