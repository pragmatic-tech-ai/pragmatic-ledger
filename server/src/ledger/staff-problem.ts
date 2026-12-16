import { HttpProblem } from '@pragmatic-tech-ai/pragmatic-app-host'

/** Why a staff operation was refused. */
export enum StaffErrorCode
{
    UnknownClient = 'unknown-client',
    UnknownTenant = 'unknown-tenant',
    UnknownPlan = 'unknown-plan',
    UnknownPerson = 'unknown-person',
    UnknownAdmin = 'unknown-admin',
    UnknownCampaign = 'unknown-campaign',
    UnknownPendingAdmin = 'unknown-pending-admin',
    AdminTaken = 'admin-taken',
    AdminPending = 'admin-pending',
    CampaignTaken = 'campaign-taken',
    CodeTaken = 'code-taken',
    PlanPurchasable = 'plan-purchasable',
    /** The tenant id is already registered to another client (RegisterTenant is idempotent only for its own client). */
    TenantTaken = 'tenant-taken',
}

/** A refused staff operation: its status, a fixed message and the code (never a value from the request). */
export class StaffProblem extends HttpProblem
{
    private static readonly ProblemName = 'StaffProblem'
    private static readonly Table: ReadonlyMap<StaffErrorCode, readonly [number, string]> = new Map<StaffErrorCode, readonly [number, string]>([
        [StaffErrorCode.UnknownClient, [404, 'No such client']],
        [StaffErrorCode.UnknownTenant, [404, 'No such tenant']],
        [StaffErrorCode.UnknownPlan, [404, 'No such plan']],
        [StaffErrorCode.UnknownPerson, [404, 'No such person']],
        [StaffErrorCode.UnknownAdmin, [404, 'No such customer admin']],
        [StaffErrorCode.UnknownCampaign, [404, 'No such campaign']],
        [StaffErrorCode.UnknownPendingAdmin, [404, 'No such pending customer admin']],
        [StaffErrorCode.AdminTaken, [409, 'This account already administers a client']],
        [StaffErrorCode.AdminPending, [409, 'This email already waits to be bound as a customer admin']],
        [StaffErrorCode.CampaignTaken, [409, 'A campaign with this id exists']],
        [StaffErrorCode.CodeTaken, [409, 'This code exists']],
        [StaffErrorCode.PlanPurchasable, [422, 'A plan with a Paddle price is bought, not granted']],
        [StaffErrorCode.TenantTaken, [409, 'This tenant belongs to another client']],
    ])

    public constructor(public readonly StaffCode: StaffErrorCode)
    {
        const [status, message] = StaffProblem.Table.get(StaffCode) as readonly [number, string]
        super(status, message, StaffCode)
        this.name = StaffProblem.ProblemName
    }
}
