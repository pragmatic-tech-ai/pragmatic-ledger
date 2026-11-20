import { jwtVerify, errors as JoseErrors } from 'jose'
import { CentralLoginSubject } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { ICentralLoginVerifier } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { FetchHttpClient, JwksCache, OidcDiscovery } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'
import type { IHttpClient } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'

/** Where the central login's tokens come from and whom they are for. */
export interface CentralLoginOptions
{
    /** The issuer the ID token must carry (Identity Platform: `https://securetoken.google.com/<project>`). */
    Issuer: string
    /** The audience the ID token must carry (Identity Platform: the project id). */
    Audience: string
    /** Default `<issuer>/.well-known/openid-configuration`. */
    DiscoveryUrl?: string
    /** Default fetch (https only). */
    Http?: IHttpClient
}

/**
 * Verifies a customer's central-login ID token: signature on the issuer's JWKS (found through discovery; refreshed
 * once when a key id is unknown, for rotation), issuer, audience, expiry (60 s leeway), RS256/ES256 only, a subject
 * and an email. Answers undefined for any token that is not valid; throws only when it cannot decide (discovery or
 * keys unreachable).
 */
export class CentralLoginTokenVerifier implements ICentralLoginVerifier
{
    private static readonly DiscoverySuffix = '/.well-known/openid-configuration'
    private static readonly TrailingSlash = /\/+$/
    private static readonly Algorithms: readonly string[] = ['RS256', 'ES256']
    private static readonly ClockToleranceSeconds = 60
    private static readonly EmailClaim = 'email'

    private readonly discovery: OidcDiscovery
    private readonly jwks: JwksCache
    private readonly discoveryUrl: string

    public constructor(private readonly options: CentralLoginOptions)
    {
        const http = options.Http ?? new FetchHttpClient()
        this.discovery = new OidcDiscovery(http)
        this.jwks = new JwksCache(http)
        this.discoveryUrl = options.DiscoveryUrl ?? options.Issuer.replace(CentralLoginTokenVerifier.TrailingSlash, '') + CentralLoginTokenVerifier.DiscoverySuffix
    }

    public async Verify(token: string): Promise<CentralLoginSubject | undefined>
    {
        const jwksUri = (await this.discovery.Endpoints(this.discoveryUrl)).JwksUri
        try
        {
            return await this.Check(token, await this.jwks.KeySet(jwksUri))
        }
        catch (err)
        {
            if (!(err instanceof JoseErrors.JWKSNoMatchingKey))
            {
                return undefined
            }
        }
        try
        {
            return await this.Check(token, await this.jwks.Refresh(jwksUri))
        }
        catch
        {
            return undefined
        }
    }

    private async Check(token: string, keys: Awaited<ReturnType<JwksCache['KeySet']>>): Promise<CentralLoginSubject | undefined>
    {
        const { payload } = await jwtVerify(token, keys, {
            issuer: this.options.Issuer,
            audience: this.options.Audience,
            algorithms: [...CentralLoginTokenVerifier.Algorithms],
            clockTolerance: CentralLoginTokenVerifier.ClockToleranceSeconds,
            requiredClaims: ['sub', 'exp'],
        })
        const email = payload[CentralLoginTokenVerifier.EmailClaim]
        if (typeof payload.sub !== 'string' || typeof email !== 'string')
        {
            return undefined
        }
        try
        {
            return CentralLoginSubject.Of(this.options.Issuer, payload.sub, email)
        }
        catch
        {
            return undefined
        }
    }
}
