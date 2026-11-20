import type { AuditEntry } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { CampaignRecord, InvitationCodeRecord } from '../domain/campaign-records.js'
import type { PlanRecord } from '../domain/plan-record.js'
import type { ClientDetail, ClientSummary, EntitlementSummary, PersonSummary } from '../ledger/client-detail.js'

/** The staff API's JSON (PascalCase members, ISO timestamps, null for absent). */
export class StaffViews
{
    public static ClientRow(summary: ClientSummary): Record<string, unknown>
    {
        const c = summary.Client
        return {
            ClientId: c.ClientId,
            Kind: c.Kind,
            Name: c.Name,
            PlanId: summary.Entitlement?.PlanId ?? summary.Subscription?.PlanId ?? null,
            SubscriptionState: summary.Subscription?.State ?? null,
            EntitlementState: summary.Entitlement?.State ?? null,
            CreatedAt: c.CreatedAt.toISOString(),
        }
    }

    public static Detail(d: ClientDetail): Record<string, unknown>
    {
        const c = d.Client
        const s = d.Subscription
        const e = d.Entitlement
        return {
            ClientId: c.ClientId,
            Kind: c.Kind,
            Name: c.Name,
            CreatedAt: c.CreatedAt.toISOString(),
            CampaignId: c.CampaignId,
            InvitationCode: c.InvitationCode,
            Admins: d.Admins.map(admin => admin.Subject.ToJson()),
            PendingAdmins: d.PendingAdmins.map(p => ({ Issuer: p.Issuer, Email: p.Email, AddedAt: p.AddedAt.toISOString() })),
            People: d.People.map(p => ({ PersonId: p.PersonId, Name: p.Name, Email: p.Email, Role: p.Role })),
            Subscription: s === null ? null : {
                PlanId: s.PlanId,
                State: s.State,
                PaddleSubscriptionId: s.PaddleSubscriptionId,
                PaddleCustomerId: s.PaddleCustomerId,
                PaddleTransactionId: s.PaddleTransactionId,
                CurrentPeriodEnd: StaffViews.Time(s.CurrentPeriodEnd),
                CancelsAt: StaffViews.Time(s.CancelsAt),
                UpdatedAt: s.UpdatedAt.toISOString(),
            },
            Entitlement: e === null ? null : {
                PlanId: e.PlanId,
                State: e.State,
                Limits: e.Limits.ToJson(),
                Version: e.Version,
                Hold: d.Hold !== null,
                HoldReason: d.Hold?.Reason ?? null,
                Granted: d.Grant !== null,
                UpdatedAt: e.UpdatedAt.toISOString(),
            },
            Statements: d.Statements.map(st => ({ Version: st.Version, State: st.State, CreatedAt: st.CreatedAt.toISOString(), DeliveredAt: StaffViews.Time(st.DeliveredAt), Attempts: st.Attempts, LastError: st.LastError })),
            PaymentReferences: d.References.map(r => ({ Kind: r.Kind, PaddleId: r.PaddleId, RecordedAt: r.RecordedAt.toISOString(), EventType: r.EventType })),
        }
    }

    public static Person(summary: PersonSummary): Record<string, unknown>
    {
        const p = summary.Person
        return { PersonId: p.PersonId, ClientId: p.ClientId, ClientName: summary.ClientName, Name: p.Name, Email: p.Email, Role: p.Role }
    }

    public static Plan(plan: PlanRecord): Record<string, unknown>
    {
        return { PlanId: plan.PlanId, Name: plan.Name, Description: plan.Description, Limits: plan.Limits.ToJson(), PaddlePriceId: plan.PaddlePriceId, Offered: plan.Offered }
    }

    public static Entitlement(summary: EntitlementSummary): Record<string, unknown>
    {
        const e = summary.Entitlement
        return { ClientId: e.ClientId, ClientName: summary.ClientName, PlanId: e.PlanId, State: e.State, Version: e.Version, Delivered: summary.Delivered }
    }

    public static Campaign(campaign: CampaignRecord, codes: readonly InvitationCodeRecord[]): Record<string, unknown>
    {
        return {
            CampaignId: campaign.CampaignId,
            Name: campaign.Name,
            CreatedAt: campaign.CreatedAt.toISOString(),
            Codes: codes.map(code => ({ Code: code.Code, MaxUses: code.MaxUses, Uses: code.Uses, ExpiresAt: StaffViews.Time(code.ExpiresAt) })),
        }
    }

    public static Audit(entry: AuditEntry): Record<string, unknown>
    {
        return { At: entry.At.toISOString(), Actor: entry.Actor, Action: entry.Action, Target: entry.Target, Status: entry.Status, Note: entry.Note ?? null }
    }

    private static Time(value: Date | null): string | null
    {
        return value === null ? null : value.toISOString()
    }
}
