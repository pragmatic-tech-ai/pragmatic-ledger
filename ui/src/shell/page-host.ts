import type { LedgerApiClient } from '../api/ledger-api-client.js'
import type { PageViewModel } from './page-view-model.js'

// What a page may ask of the shell: the staff API client, and the content
// region's small page stack (a list opens a detail; Back returns, optionally
// handing the page it returns to a notice saying why).
export interface ILedgerPageHost
{
    readonly Client: LedgerApiClient
    Present(page: PageViewModel): void
    Back(notice?: string): void
}
