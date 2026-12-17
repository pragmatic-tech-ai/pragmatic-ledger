import { Observable, ObservableCollection, RelayCommand, type ICommand } from '@pragmatic-tech-ai/mural/runtime'
import type { ClientAdmin, ClientDetail, ClientPerson, NewAdminRequest, PaymentReference, PendingAdmin, StatementDelivery, TenantDetail } from '../../api/ledger-wire.js'
import { BoundCommand } from '../../shell/bound-command.js'
import { LedgerFormat } from '../../shell/ledger-format.js'
import { LedgerLabels } from '../../shell/ledger-labels.js'
import { OptionViewModel } from '../../shell/option-view-model.js'
import type { ILedgerPageHost } from '../../shell/page-host.js'
import { PageViewModel } from '../../shell/page-view-model.js'

// One administrator of a client; Remove asks the page to remove it.
export class AdminRowViewModel extends Observable
{
    private readonly removeCommand: BoundCommand

    public constructor(public readonly Admin: ClientAdmin, remove: ICommand)
    {
        super()
        this.removeCommand = new BoundCommand(remove, this)
    }

    public get Email(): string
    {
        return this.Admin.Email
    }

    public get Issuer(): string
    {
        return this.Admin.Issuer
    }

    public get Subject(): string
    {
        return this.Admin.Subject
    }

    public get RemoveCommand(): ICommand
    {
        return this.removeCommand
    }
}

// A customer admin named by email, waiting to be bound to their central-login
// subject at their first sign-in; Remove asks the page to drop it.
export class PendingAdminRowViewModel extends Observable
{
    private readonly removeCommand: BoundCommand

    public constructor(public readonly Pending: PendingAdmin, remove: ICommand)
    {
        super()
        this.removeCommand = new BoundCommand(remove, this)
    }

    public get Email(): string
    {
        return this.Pending.Email
    }

    public get Issuer(): string
    {
        return this.Pending.Issuer
    }

    public get AddedLabel(): string
    {
        return LedgerFormat.Timestamp(this.Pending.AddedAt)
    }

    public get RemoveCommand(): ICommand
    {
        return this.removeCommand
    }
}

// One person of a client; Remove asks the page to remove them.
export class PersonRowViewModel extends Observable
{
    private readonly removeCommand: BoundCommand

    public constructor(public readonly Person: ClientPerson, remove: ICommand)
    {
        super()
        this.removeCommand = new BoundCommand(remove, this)
    }

    public get Name(): string
    {
        return this.Person.Name
    }

    public get Email(): string
    {
        return this.Person.Email
    }

    public get Role(): string
    {
        return this.Person.Role
    }

    public get RemoveCommand(): ICommand
    {
        return this.removeCommand
    }
}

// One Paddle payment reference recorded for a client.
export class PaymentReferenceRowViewModel extends Observable
{
    public constructor(private readonly reference: PaymentReference)
    {
        super()
    }

    public get KindLabel(): string
    {
        return LedgerLabels.PaymentReference(this.reference.Kind)
    }

    public get PaddleId(): string
    {
        return this.reference.PaddleId
    }

    public get EventLabel(): string
    {
        return LedgerFormat.OrNone(this.reference.EventType)
    }

    public get RecordedLabel(): string
    {
        return LedgerFormat.Timestamp(this.reference.RecordedAt)
    }
}

// One entitlement statement delivery to the platform admin console.
export class StatementRowViewModel extends Observable
{
    public constructor(private readonly statement: StatementDelivery)
    {
        super()
    }

    public get VersionText(): string
    {
        return String(this.statement.Version)
    }

    public get State(): string
    {
        return this.statement.State
    }

    public get CreatedLabel(): string
    {
        return LedgerFormat.Timestamp(this.statement.CreatedAt)
    }

    public get DeliveredLabel(): string
    {
        return LedgerFormat.Timestamp(this.statement.DeliveredAt)
    }

    public get AttemptsText(): string
    {
        return String(this.statement.Attempts)
    }

    public get LastErrorLabel(): string
    {
        return LedgerFormat.OrNone(this.statement.LastError)
    }
}

// One tenant of a client: its own plan subscription, entitlement (with its own
// hold) and statement deliveries, and the staff actions on that tenant alone —
// hold with a reason / release, and grant a plan not offered for purchase. The
// input fields (the hold reason, the plan to grant) live here; the actions run
// through the page's mutation machinery, which answers the whole updated client
// detail and rebuilds this row.
export class TenantRowViewModel extends Observable
{
    private static readonly HoldReasonProperty = 'HoldReason'
    private static readonly SelectedGrantPlanProperty = 'SelectedGrantPlan'
    private static readonly NoHoldText = 'Not on hold'
    private static readonly HoldPrefix = 'On hold: '
    private static readonly GrantedText = 'Granted by staff'
    private static readonly PurchasedText = 'From the subscription'
    private static readonly NoText = ''

    private readonly statements = new ObservableCollection<StatementRowViewModel>()
    private readonly holdCommand: BoundCommand
    private readonly releaseCommand: BoundCommand
    private readonly grantCommand: BoundCommand
    private holdReason = TenantRowViewModel.NoText
    private selectedGrantPlan: OptionViewModel<string> | undefined

    public constructor(private readonly tenant: TenantDetail, private readonly grantPlans: ObservableCollection<OptionViewModel<string>>, hold: ICommand, release: ICommand, grant: ICommand)
    {
        super()
        this.tenant.Statements.forEach(s => this.statements.Add(new StatementRowViewModel(s)))
        this.selectedGrantPlan = this.grantPlans.Get(0)
        this.holdCommand = new BoundCommand(hold, this)
        this.releaseCommand = new BoundCommand(release, this)
        this.grantCommand = new BoundCommand(grant, this)
    }

    public get TenantId(): string
    {
        return this.tenant.TenantId
    }

    public get Name(): string
    {
        return this.tenant.Name
    }

    public get CreatedLabel(): string
    {
        return LedgerFormat.Timestamp(this.tenant.CreatedAt)
    }

    // Subscription.
    public get HasSubscription(): boolean
    {
        return this.tenant.Subscription !== null
    }

    public get HasNoSubscription(): boolean
    {
        return !this.HasSubscription
    }

    public get SubscriptionPlan(): string
    {
        return LedgerFormat.OrNone(this.tenant.Subscription?.PlanId)
    }

    public get SubscriptionStateLabel(): string
    {
        return LedgerLabels.Subscription(this.tenant.Subscription?.State ?? null)
    }

    public get PaddleSubscriptionId(): string
    {
        return LedgerFormat.OrNone(this.tenant.Subscription?.PaddleSubscriptionId)
    }

    public get PaddleCustomerId(): string
    {
        return LedgerFormat.OrNone(this.tenant.Subscription?.PaddleCustomerId)
    }

    public get PaddleTransactionId(): string
    {
        return LedgerFormat.OrNone(this.tenant.Subscription?.PaddleTransactionId)
    }

    public get CurrentPeriodEndLabel(): string
    {
        return LedgerFormat.Timestamp(this.tenant.Subscription?.CurrentPeriodEnd ?? null)
    }

    public get CancelsAtLabel(): string
    {
        return LedgerFormat.Timestamp(this.tenant.Subscription?.CancelsAt ?? null)
    }

    public get SubscriptionUpdatedLabel(): string
    {
        return LedgerFormat.Timestamp(this.tenant.Subscription?.UpdatedAt ?? null)
    }

    // Entitlement.
    public get HasEntitlement(): boolean
    {
        return this.tenant.Entitlement !== null
    }

    public get HasNoEntitlement(): boolean
    {
        return !this.HasEntitlement
    }

    public get EntitlementPlan(): string
    {
        return LedgerFormat.OrNone(this.tenant.Entitlement?.PlanId)
    }

    public get EntitlementStateLabel(): string
    {
        return LedgerLabels.Entitlement(this.tenant.Entitlement?.State ?? null)
    }

    public get EntitlementLimitsText(): string
    {
        const entitlement = this.tenant.Entitlement
        return entitlement === null ? LedgerFormat.None : LedgerFormat.LimitsInline(entitlement.Limits)
    }

    public get EntitlementVersionText(): string
    {
        const entitlement = this.tenant.Entitlement
        return entitlement === null ? LedgerFormat.None : String(entitlement.Version)
    }

    public get EntitlementUpdatedLabel(): string
    {
        return LedgerFormat.Timestamp(this.tenant.Entitlement?.UpdatedAt ?? null)
    }

    public get GrantLabel(): string
    {
        const entitlement = this.tenant.Entitlement
        if (entitlement === null)
        {
            return LedgerFormat.None
        }
        return entitlement.Granted ? TenantRowViewModel.GrantedText : TenantRowViewModel.PurchasedText
    }

    public get IsOnHold(): boolean
    {
        return this.tenant.Entitlement?.Hold ?? false
    }

    public get IsNotOnHold(): boolean
    {
        return !this.IsOnHold
    }

    public get HoldLabel(): string
    {
        const entitlement = this.tenant.Entitlement
        if (entitlement === null || !entitlement.Hold)
        {
            return TenantRowViewModel.NoHoldText
        }
        return TenantRowViewModel.HoldPrefix + LedgerFormat.OrNone(entitlement.HoldReason)
    }

    // Statement deliveries.
    public get Statements(): ObservableCollection<StatementRowViewModel>
    {
        return this.statements
    }

    public get HasStatements(): boolean
    {
        return this.tenant.Statements.length > 0
    }

    public get HasNoStatements(): boolean
    {
        return !this.HasStatements
    }

    // The plans not offered for purchase: the ones staff grant to this tenant.
    public get GrantPlans(): ObservableCollection<OptionViewModel<string>>
    {
        return this.grantPlans
    }

    public get HasGrantPlans(): boolean
    {
        return this.grantPlans.Count > 0
    }

    public get HasNoGrantPlans(): boolean
    {
        return !this.HasGrantPlans
    }

    public get SelectedGrantPlan(): OptionViewModel<string> | undefined
    {
        return this.selectedGrantPlan
    }

    public set SelectedGrantPlan(next: OptionViewModel<string> | undefined)
    {
        if (this.selectedGrantPlan === next)
        {
            return
        }
        const old = this.selectedGrantPlan
        this.selectedGrantPlan = next
        this.RaisePropertyChanged(TenantRowViewModel.SelectedGrantPlanProperty, old, next)
    }

    public get HoldReason(): string
    {
        return this.holdReason
    }

    public set HoldReason(next: string)
    {
        if (this.holdReason === next)
        {
            return
        }
        const old = this.holdReason
        this.holdReason = next
        this.RaisePropertyChanged(TenantRowViewModel.HoldReasonProperty, old, next)
    }

    public get HoldCommand(): ICommand
    {
        return this.holdCommand
    }

    public get ReleaseCommand(): ICommand
    {
        return this.releaseCommand
    }

    public get GrantCommand(): ICommand
    {
        return this.grantCommand
    }
}

// A client's detail: profile, administrators (add by Issuer / Subject / Email,
// or by Issuer / Email alone as a pending admin bound at their first sign-in;
// the issuer starts as the central login's; remove), people (add Name / Email /
// Role, remove), the client account (its tenants cap, its client-scope
// entitlement, and an account-wide hold with a reason / release — the kill
// switch that suspends every tenant), each tenant with its own subscription,
// entitlement (hold with a reason / release, grant a plan not offered for
// purchase) and statement deliveries, the account's statement deliveries and
// its Paddle payment references. Every mutation answers the whole updated
// detail, which replaces what is shown.
export class ClientDetailPageViewModel extends PageViewModel
{
    private static readonly DetailProperty = 'Detail'
    private static readonly NewAdminIssuerProperty = 'NewAdminIssuer'
    private static readonly NewAdminSubjectProperty = 'NewAdminSubject'
    private static readonly NewAdminEmailProperty = 'NewAdminEmail'
    private static readonly NewPersonNameProperty = 'NewPersonName'
    private static readonly NewPersonEmailProperty = 'NewPersonEmail'
    private static readonly NewPersonRoleProperty = 'NewPersonRole'
    private static readonly HoldReasonProperty = 'HoldReason'
    private static readonly AdminFieldsRequired = 'Enter the administrator\'s issuer and email (the subject may stay blank).'
    private static readonly SubjectHint = 'Leave the subject blank to add the administrator by email: they become an administrator when they first sign in with that email, verified.'
    private static readonly PersonFieldsRequired = 'Enter the person\'s name, email and role.'
    private static readonly ReasonRequired = 'Enter the reason for the hold.'
    private static readonly PlanRequired = 'Choose the plan to grant.'
    private static readonly HoldPrefix = 'On hold: '
    private static readonly NoHoldText = 'Not on hold'
    private static readonly Properties: readonly string[] = [
        'Name', 'ClientId', 'KindLabel', 'CreatedLabel', 'CampaignLabel', 'InvitationLabel',
        'HasAdmins', 'HasNoAdmins', 'HasPendingAdmins', 'HasPeople', 'HasNoPeople',
        'CapLabel', 'HasClientEntitlement', 'HasNoClientEntitlement', 'ClientStateLabel', 'ClientLimitsText',
        'ClientVersionText', 'ClientUpdatedLabel', 'HoldLabel', 'IsOnHold', 'IsNotOnHold',
        'HasTenants', 'HasNoTenants', 'HasClientStatements', 'HasNoClientStatements',
        'HasPaymentReferences', 'HasNoPaymentReferences',
    ]

    private detail: ClientDetail | undefined
    private readonly admins = new ObservableCollection<AdminRowViewModel>()
    private readonly pendingAdmins = new ObservableCollection<PendingAdminRowViewModel>()
    private centralIssuer = ClientDetailPageViewModel.NoText
    private readonly people = new ObservableCollection<PersonRowViewModel>()
    private readonly paymentReferences = new ObservableCollection<PaymentReferenceRowViewModel>()
    private readonly clientStatements = new ObservableCollection<StatementRowViewModel>()
    private readonly tenants = new ObservableCollection<TenantRowViewModel>()
    private readonly grantPlans = new ObservableCollection<OptionViewModel<string>>()
    private newAdminIssuer = ClientDetailPageViewModel.NoText
    private newAdminSubject = ClientDetailPageViewModel.NoText
    private newAdminEmail = ClientDetailPageViewModel.NoText
    private newPersonName = ClientDetailPageViewModel.NoText
    private newPersonEmail = ClientDetailPageViewModel.NoText
    private newPersonRole = ClientDetailPageViewModel.NoText
    private holdReason = ClientDetailPageViewModel.NoText
    private readonly backCommand: RelayCommand
    private readonly addAdminCommand: RelayCommand
    private readonly removeAdminCommand: RelayCommand
    private readonly removePendingAdminCommand: RelayCommand
    private readonly addPersonCommand: RelayCommand
    private readonly removePersonCommand: RelayCommand
    private readonly holdCommand: RelayCommand
    private readonly releaseCommand: RelayCommand
    private readonly holdTenantCommand: RelayCommand
    private readonly releaseTenantCommand: RelayCommand
    private readonly grantTenantCommand: RelayCommand

    public constructor(host: ILedgerPageHost, private readonly clientId: string)
    {
        super(host)
        this.backCommand = new RelayCommand(() => this.Host.Back())
        this.addAdminCommand = this.Command(() => this.AddAdmin())
        this.removeAdminCommand = this.Command(row => this.RemoveAdmin(row))
        this.removePendingAdminCommand = this.Command(row => this.RemovePendingAdmin(row))
        this.addPersonCommand = this.Command(() => this.AddPerson())
        this.removePersonCommand = this.Command(row => this.RemovePerson(row))
        this.holdCommand = this.Command(() => this.Hold())
        this.releaseCommand = this.Command(() => this.Release())
        this.holdTenantCommand = this.Command(row => this.HoldTenant(row))
        this.releaseTenantCommand = this.Command(row => this.ReleaseTenant(row))
        this.grantTenantCommand = this.Command(row => this.GrantTenant(row))
    }

    // The detail as last loaded; undefined before the first load.
    public get Detail(): ClientDetail | undefined
    {
        return this.detail
    }

    public get ClientId(): string
    {
        return this.clientId
    }

    public get Name(): string
    {
        return this.detail?.Name ?? this.clientId
    }

    public get KindLabel(): string
    {
        return this.detail === undefined ? LedgerFormat.None : LedgerLabels.Kind(this.detail.Kind)
    }

    public get CreatedLabel(): string
    {
        return LedgerFormat.Timestamp(this.detail?.CreatedAt ?? null)
    }

    public get CampaignLabel(): string
    {
        return LedgerFormat.OrNone(this.detail?.CampaignId)
    }

    public get InvitationLabel(): string
    {
        return LedgerFormat.OrNone(this.detail?.InvitationCode)
    }

    // Administrators.
    public get Admins(): ObservableCollection<AdminRowViewModel>
    {
        return this.admins
    }

    public get HasAdmins(): boolean
    {
        return (this.detail?.Admins.length ?? 0) > 0
    }

    public get HasNoAdmins(): boolean
    {
        return !this.HasAdmins
    }

    // The admins named by email, waiting for their first sign-in.
    public get PendingAdmins(): ObservableCollection<PendingAdminRowViewModel>
    {
        return this.pendingAdmins
    }

    public get HasPendingAdmins(): boolean
    {
        return (this.detail?.PendingAdmins.length ?? 0) > 0
    }

    // Explains the optional subject, under the add-administrator form.
    public get AdminSubjectHint(): string
    {
        return ClientDetailPageViewModel.SubjectHint
    }

    // Starts as the central login's issuer (the ledger's setting); editable.
    public get NewAdminIssuer(): string
    {
        return this.newAdminIssuer
    }

    public set NewAdminIssuer(next: string)
    {
        this.SetField(ClientDetailPageViewModel.NewAdminIssuerProperty, this.newAdminIssuer, next, v => { this.newAdminIssuer = v })
    }

    public get NewAdminSubject(): string
    {
        return this.newAdminSubject
    }

    public set NewAdminSubject(next: string)
    {
        this.SetField(ClientDetailPageViewModel.NewAdminSubjectProperty, this.newAdminSubject, next, v => { this.newAdminSubject = v })
    }

    public get NewAdminEmail(): string
    {
        return this.newAdminEmail
    }

    public set NewAdminEmail(next: string)
    {
        this.SetField(ClientDetailPageViewModel.NewAdminEmailProperty, this.newAdminEmail, next, v => { this.newAdminEmail = v })
    }

    // People.
    public get People(): ObservableCollection<PersonRowViewModel>
    {
        return this.people
    }

    public get HasPeople(): boolean
    {
        return (this.detail?.People.length ?? 0) > 0
    }

    public get HasNoPeople(): boolean
    {
        return !this.HasPeople
    }

    public get NewPersonName(): string
    {
        return this.newPersonName
    }

    public set NewPersonName(next: string)
    {
        this.SetField(ClientDetailPageViewModel.NewPersonNameProperty, this.newPersonName, next, v => { this.newPersonName = v })
    }

    public get NewPersonEmail(): string
    {
        return this.newPersonEmail
    }

    public set NewPersonEmail(next: string)
    {
        this.SetField(ClientDetailPageViewModel.NewPersonEmailProperty, this.newPersonEmail, next, v => { this.newPersonEmail = v })
    }

    public get NewPersonRole(): string
    {
        return this.newPersonRole
    }

    public set NewPersonRole(next: string)
    {
        this.SetField(ClientDetailPageViewModel.NewPersonRoleProperty, this.newPersonRole, next, v => { this.newPersonRole = v })
    }

    // The client account: its tenants cap, its client-scope entitlement and the account-wide hold.
    public get CapLabel(): string
    {
        const cap = this.detail?.Cap ?? null
        return cap === null ? LedgerFormat.None : String(cap)
    }

    public get HasClientEntitlement(): boolean
    {
        return this.ClientEntitlement !== null
    }

    public get HasNoClientEntitlement(): boolean
    {
        return !this.HasClientEntitlement
    }

    public get ClientStateLabel(): string
    {
        return LedgerLabels.Entitlement(this.ClientEntitlement?.State ?? null)
    }

    public get ClientLimitsText(): string
    {
        const entitlement = this.ClientEntitlement
        return entitlement === null ? LedgerFormat.None : LedgerFormat.LimitsInline(entitlement.Limits)
    }

    public get ClientVersionText(): string
    {
        const entitlement = this.ClientEntitlement
        return entitlement === null ? LedgerFormat.None : String(entitlement.Version)
    }

    public get ClientUpdatedLabel(): string
    {
        return LedgerFormat.Timestamp(this.ClientEntitlement?.UpdatedAt ?? null)
    }

    public get IsOnHold(): boolean
    {
        return this.detail?.Hold ?? false
    }

    public get IsNotOnHold(): boolean
    {
        return !this.IsOnHold
    }

    public get HoldLabel(): string
    {
        if (this.detail === undefined || !this.detail.Hold)
        {
            return ClientDetailPageViewModel.NoHoldText
        }
        return ClientDetailPageViewModel.HoldPrefix + LedgerFormat.OrNone(this.detail.HoldReason)
    }

    public get HoldReason(): string
    {
        return this.holdReason
    }

    public set HoldReason(next: string)
    {
        this.SetField(ClientDetailPageViewModel.HoldReasonProperty, this.holdReason, next, v => { this.holdReason = v })
    }

    // Tenants, each with its own plan/subscription/entitlement/hold.
    public get Tenants(): ObservableCollection<TenantRowViewModel>
    {
        return this.tenants
    }

    public get HasTenants(): boolean
    {
        return (this.detail?.Tenants.length ?? 0) > 0
    }

    public get HasNoTenants(): boolean
    {
        return !this.HasTenants
    }

    // The account's statement deliveries (client-scope statements).
    public get ClientStatements(): ObservableCollection<StatementRowViewModel>
    {
        return this.clientStatements
    }

    public get HasClientStatements(): boolean
    {
        return (this.detail?.ClientStatements.length ?? 0) > 0
    }

    public get HasNoClientStatements(): boolean
    {
        return !this.HasClientStatements
    }

    // Paddle payment references.
    public get PaymentReferences(): ObservableCollection<PaymentReferenceRowViewModel>
    {
        return this.paymentReferences
    }

    public get HasPaymentReferences(): boolean
    {
        return (this.detail?.PaymentReferences.length ?? 0) > 0
    }

    public get HasNoPaymentReferences(): boolean
    {
        return !this.HasPaymentReferences
    }

    // Commands.
    public get BackCommand(): RelayCommand
    {
        return this.backCommand
    }

    public get AddAdminCommand(): RelayCommand
    {
        return this.addAdminCommand
    }

    public get AddPersonCommand(): RelayCommand
    {
        return this.addPersonCommand
    }

    public get HoldCommand(): RelayCommand
    {
        return this.holdCommand
    }

    public get ReleaseCommand(): RelayCommand
    {
        return this.releaseCommand
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const [detail, plans, issuer] = await Promise.all([this.Host.Client.GetClient(this.clientId), this.Host.Client.ListPlans(), this.CentralIssuer()])
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.OfferIssuer(issuer)
        this.grantPlans.Batch(() =>
        {
            this.grantPlans.Clear()
            for (const plan of plans.filter(p => !p.Offered))
            {
                this.grantPlans.Add(new OptionViewModel(plan.PlanId, plan.Name))
            }
        })
        this.Apply(detail)
        return true
    }

    private get ClientEntitlement(): ClientDetail['ClientEntitlement']
    {
        return this.detail?.ClientEntitlement ?? null
    }

    private async AddAdmin(): Promise<void>
    {
        const issuer = this.newAdminIssuer.trim()
        const subject = this.newAdminSubject.trim()
        const email = this.newAdminEmail.trim()
        if (issuer.length === 0 || email.length === 0)
        {
            throw new Error(ClientDetailPageViewModel.AdminFieldsRequired)
        }
        const request: NewAdminRequest = subject.length === 0 ? { Issuer: issuer, Email: email } : { Issuer: issuer, Subject: subject, Email: email }
        this.Apply(await this.Host.Client.AddAdmin(this.clientId, request))
        this.NewAdminIssuer = this.centralIssuer
        this.NewAdminSubject = ClientDetailPageViewModel.NoText
        this.NewAdminEmail = ClientDetailPageViewModel.NoText
    }

    private async RemovePendingAdmin(row: unknown): Promise<void>
    {
        if (row instanceof PendingAdminRowViewModel)
        {
            this.Apply(await this.Host.Client.RemovePendingAdmin(this.clientId, row.Pending.Issuer, row.Pending.Email))
        }
    }

    // The central login's issuer, asked once per page; '' when the ledger
    // cannot say (the form then starts blank; the page still loads).
    private async CentralIssuer(): Promise<string>
    {
        if (this.centralIssuer.length > 0)
        {
            return this.centralIssuer
        }
        try
        {
            return (await this.Host.Client.GetSettings()).CentralIssuer
        }
        catch
        {
            return ClientDetailPageViewModel.NoText
        }
    }

    // Takes the central login's issuer; fills the issuer field unless staff typed another one.
    private OfferIssuer(issuer: string): void
    {
        const untouched = this.newAdminIssuer.trim().length === 0 || this.newAdminIssuer === this.centralIssuer
        this.centralIssuer = issuer
        if (untouched)
        {
            this.NewAdminIssuer = issuer
        }
    }

    private async RemoveAdmin(row: unknown): Promise<void>
    {
        if (row instanceof AdminRowViewModel)
        {
            this.Apply(await this.Host.Client.RemoveAdmin(this.clientId, row.Admin.Issuer, row.Admin.Subject))
        }
    }

    private async AddPerson(): Promise<void>
    {
        const name = this.newPersonName.trim()
        const email = this.newPersonEmail.trim()
        const role = this.newPersonRole.trim()
        if (name.length === 0 || email.length === 0 || role.length === 0)
        {
            throw new Error(ClientDetailPageViewModel.PersonFieldsRequired)
        }
        this.Apply(await this.Host.Client.AddPerson(this.clientId, { Name: name, Email: email, Role: role }))
        this.NewPersonName = ClientDetailPageViewModel.NoText
        this.NewPersonEmail = ClientDetailPageViewModel.NoText
        this.NewPersonRole = ClientDetailPageViewModel.NoText
    }

    private async RemovePerson(row: unknown): Promise<void>
    {
        if (row instanceof PersonRowViewModel)
        {
            this.Apply(await this.Host.Client.RemovePerson(this.clientId, row.Person.PersonId))
        }
    }

    // The account-wide hold (the kill switch): suspends the whole client.
    private async Hold(): Promise<void>
    {
        const reason = this.holdReason.trim()
        if (reason.length === 0)
        {
            throw new Error(ClientDetailPageViewModel.ReasonRequired)
        }
        this.Apply(await this.Host.Client.Hold(this.clientId, reason))
        this.HoldReason = ClientDetailPageViewModel.NoText
    }

    private async Release(): Promise<void>
    {
        this.Apply(await this.Host.Client.Release(this.clientId))
    }

    // Holds one tenant alone, from its own hold reason.
    private async HoldTenant(row: unknown): Promise<void>
    {
        if (!(row instanceof TenantRowViewModel))
        {
            return
        }
        const reason = row.HoldReason.trim()
        if (reason.length === 0)
        {
            throw new Error(ClientDetailPageViewModel.ReasonRequired)
        }
        this.Apply(await this.Host.Client.HoldTenant(this.clientId, row.TenantId, reason))
    }

    private async ReleaseTenant(row: unknown): Promise<void>
    {
        if (row instanceof TenantRowViewModel)
        {
            this.Apply(await this.Host.Client.ReleaseTenant(this.clientId, row.TenantId))
        }
    }

    // Grants one tenant the plan it has chosen.
    private async GrantTenant(row: unknown): Promise<void>
    {
        if (!(row instanceof TenantRowViewModel))
        {
            return
        }
        const plan = row.SelectedGrantPlan
        if (plan === undefined)
        {
            throw new Error(ClientDetailPageViewModel.PlanRequired)
        }
        this.Apply(await this.Host.Client.GrantPlan(this.clientId, row.TenantId, plan.Value))
    }

    // Shows `detail`: refills the lists and raises every derived property.
    private Apply(detail: ClientDetail): void
    {
        const old = this.detail
        this.detail = detail
        this.admins.Batch(() =>
        {
            this.admins.Clear()
            detail.Admins.forEach(a => this.admins.Add(new AdminRowViewModel(a, this.removeAdminCommand)))
        })
        this.pendingAdmins.Batch(() =>
        {
            this.pendingAdmins.Clear()
            detail.PendingAdmins.forEach(p => this.pendingAdmins.Add(new PendingAdminRowViewModel(p, this.removePendingAdminCommand)))
        })
        this.people.Batch(() =>
        {
            this.people.Clear()
            detail.People.forEach(p => this.people.Add(new PersonRowViewModel(p, this.removePersonCommand)))
        })
        this.paymentReferences.Batch(() =>
        {
            this.paymentReferences.Clear()
            detail.PaymentReferences.forEach(r => this.paymentReferences.Add(new PaymentReferenceRowViewModel(r)))
        })
        this.clientStatements.Batch(() =>
        {
            this.clientStatements.Clear()
            detail.ClientStatements.forEach(s => this.clientStatements.Add(new StatementRowViewModel(s)))
        })
        this.tenants.Batch(() =>
        {
            this.tenants.Clear()
            detail.Tenants.forEach(t => this.tenants.Add(new TenantRowViewModel(t, this.grantPlans, this.holdTenantCommand, this.releaseTenantCommand, this.grantTenantCommand)))
        })
        this.RaisePropertyChanged(ClientDetailPageViewModel.DetailProperty, old, detail)
        for (const name of ClientDetailPageViewModel.Properties)
        {
            this.RaisePropertyChanged(name, undefined, (this as unknown as Record<string, unknown>)[name])
        }
    }
}
