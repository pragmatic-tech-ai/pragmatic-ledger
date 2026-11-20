import type { IncomingMessage } from 'node:http'
import type { IOidcClientConfig, IOidcClientProvider } from '@pragmatic-tech-ai/pragmatic-app-host'

/** The one OIDC client staff sign in under: the ledger at the Pragmatic tenant's realm. */
export class RealmClientProvider implements IOidcClientProvider
{
    public constructor(private readonly config: IOidcClientConfig)
    {
    }

    public async ClientFor(_req: IncomingMessage): Promise<IOidcClientConfig>
    {
        return this.config
    }
}
