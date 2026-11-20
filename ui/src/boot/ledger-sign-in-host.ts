import { ServiceKey, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import { SignInHostService } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { LedgerShellConfig } from './ledger-shell-config.js'

// Hosts the shell's sign-in page for sign-in.mu. With OIDC only, the page is
// shown only when the session probe failed (it says why, with Try again).
export class LedgerSignInHost extends SignInHostService
{
    public static readonly Key = new ServiceKey<LedgerSignInHost>('LedgerSignInHost')

    public constructor(provider: IServiceProvider)
    {
        super(provider, LedgerShellConfig.Config)
    }
}
