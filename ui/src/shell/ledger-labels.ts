import { ClientKind, EntitlementState, PaymentReferenceKind, SubscriptionState } from '../api/ledger-wire.js'
import { LedgerFormat } from './ledger-format.js'

// The display text of the wire's enumerations.
export class LedgerLabels
{
    private static readonly OrganisationText = 'Organisation'
    private static readonly PersonText = 'Person'
    private static readonly ActiveText = 'Active'
    private static readonly SuspendedText = 'Suspended'
    private static readonly PendingText = 'Pending'
    private static readonly TrialingText = 'Trialing'
    private static readonly PastDueText = 'Past due'
    private static readonly PausedText = 'Paused'
    private static readonly CancelledText = 'Cancelled'
    private static readonly CustomerText = 'Customer'
    private static readonly SubscriptionText = 'Subscription'
    private static readonly TransactionText = 'Transaction'
    private static readonly PriceText = 'Price'

    public static Kind(kind: ClientKind): string
    {
        return kind === ClientKind.Organisation ? LedgerLabels.OrganisationText : LedgerLabels.PersonText
    }

    public static Entitlement(state: EntitlementState | null): string
    {
        switch (state)
        {
            case EntitlementState.Active: return LedgerLabels.ActiveText
            case EntitlementState.Suspended: return LedgerLabels.SuspendedText
            case null: return LedgerFormat.None
        }
    }

    public static Subscription(state: SubscriptionState | null): string
    {
        switch (state)
        {
            case SubscriptionState.Pending: return LedgerLabels.PendingText
            case SubscriptionState.Trialing: return LedgerLabels.TrialingText
            case SubscriptionState.Active: return LedgerLabels.ActiveText
            case SubscriptionState.PastDue: return LedgerLabels.PastDueText
            case SubscriptionState.Paused: return LedgerLabels.PausedText
            case SubscriptionState.Cancelled: return LedgerLabels.CancelledText
            case null: return LedgerFormat.None
        }
    }

    public static PaymentReference(kind: PaymentReferenceKind): string
    {
        switch (kind)
        {
            case PaymentReferenceKind.Customer: return LedgerLabels.CustomerText
            case PaymentReferenceKind.Subscription: return LedgerLabels.SubscriptionText
            case PaymentReferenceKind.Transaction: return LedgerLabels.TransactionText
            case PaymentReferenceKind.Price: return LedgerLabels.PriceText
        }
    }
}
