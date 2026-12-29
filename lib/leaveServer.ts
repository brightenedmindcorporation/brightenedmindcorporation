import "server-only";
import { LEAVE_LABELS, type LeaveRequest, type LeaveType } from "@/lib/leave";

const iso = (v: any): string => (v?.toDate ? v.toDate().toISOString() : v ? String(v) : "");

export function toLeave(id: string, d: any): LeaveRequest {
  return {
    id,
    uid: d.uid || "",
    name: d.name || "",
    department: d.department || "",
    jobTitle: d.jobTitle || "",
    type: (Object.keys(LEAVE_LABELS) as LeaveType[]).includes(d.type) ? d.type : "other",
    startDate: d.startDate || "",
    endDate: d.endDate || "",
    days: Number(d.days) || 0,
    reason: d.reason || "",
    status: d.status || "pending",
    createdAt: iso(d.createdAt),
    decidedByName: d.decidedByName || undefined,
    decidedAt: iso(d.decidedAt) || undefined,
    decisionNote: d.decisionNote || undefined,
  };
}
