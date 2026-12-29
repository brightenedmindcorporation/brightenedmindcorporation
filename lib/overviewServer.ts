import "server-only";
import { getAdminDb } from "@/lib/firebase-admin";
import { canSee, type StaffCaller } from "@/lib/staffAuth";
import type { Money } from "@/lib/reports";
import type { ServiceCard } from "@/lib/serviceCard";
import { matriculeForCard, toCard } from "@/lib/serviceCardsServer";

const TZ_HOURS = 2;
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (s: string, n: number) => ymd(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * DAY));
const iso = (v: any): string => (v?.toDate ? v.toDate().toISOString() : v ? String(v) : "");
const zero = (): Money => ({ USD: 0, CDF: 0 });

export interface Overview {
  today: { income: Money; expense: Money };
  month: { income: Money; expense: Money; operations: number; students: number; actions: number };
  /** 14 days, in dollars. */
  series: { date: string; income: number; expense: number }[];
  hasCdf: boolean;
  attention: { pendingApprovals: number; invoicesNoFile: number; invoicesToJustify: number; invoicesUnchecked: number };
  recent: { id: string; at: string; actorName: string; summary: string; action: string }[];
  team: { uid: string; name: string; role: string; actions: number; lastAt: string }[];
  /** The service card made for me, once approved: I can see it and take it as PDF or picture before it is printed. */
  myCard: ServiceCard | null;
  /** My latest paid payslip (the workspace announces it). */
  latestPayslip: { id: string; month: string; paidAt: string } | null;
  /** The figures of the human resources department (only for its members). */
  hr: {
    headcount: number;
    onLeaveToday: number;
    pendingLeave: number;
    incompleteFiles: number;
    idToVerify: number;
    draftEngagements: number;
    endingSoon: { name: string; endDate: string }[];
    payroll: { month: string; status: "none" | "draft" | "validated" | "paid" };
  } | null;
}

/** Everything the workspace home needs, already cut down to what the caller may see. */
export async function buildOverview(caller: StaffCaller): Promise<Overview> {
  const db = getAdminDb();
  const today = ymd(new Date(Date.now() + TZ_HOURS * 3600_000));
  const monthStart = `${today.slice(0, 8)}01`;
  const since = [monthStart, addDays(today, -13)].sort()[0];
  const sinceIso = new Date(new Date(`${monthStart}T00:00:00Z`).getTime() - TZ_HOURS * 3600_000).toISOString();

  const col = db.collection("auditTrail");
  const trailQuery =
    caller.role === "agent" ? col.where("actorUid", "==", caller.uid).limit(1000)
    : caller.role === "director" ? col.where("department", "==", caller.department).limit(1000)
    : col.orderBy("at", "desc").limit(1000);

  const [ledgerSnap, paySnap, trailSnap, pendingSnap, invoiceSnap] = await Promise.all([
    db.collection("ledger").where("date", ">=", since).get(),
    caller.role === "agent" ? Promise.resolve(null) : db.collection("payments").limit(1000).get(),
    trailQuery.get(),
    db.collection("ledger").where("approval", "==", "pending").get(),
    caller.role === "agent" || caller.role === "director" || caller.role === "auditor" || caller.role === "dg" ? db.collection("invoices").limit(2000).get() : Promise.resolve(null),
  ]);

  const series = new Map<string, { income: number; expense: number }>();
  for (let i = 13; i >= 0; i--) series.set(addDays(today, -i), { income: 0, expense: 0 });
  const t = { income: zero(), expense: zero() };
  const m = { income: zero(), expense: zero(), operations: 0, students: 0, actions: 0 };
  let hasCdf = false;

  const count = (date: string, type: string, amount: number, cur: "USD" | "CDF") => {
    if (type !== "income" && type !== "expense" && type !== "withdrawal") return;
    const side = type === "income" ? "income" : "expense";
    if (cur === "CDF") hasCdf = true;
    if (date === today) t[side][cur] += amount;
    if (date >= monthStart) {
      m[side][cur] += amount;
      m.operations++;
    }
    const day = series.get(date);
    if (day && cur === "USD") day[side] += amount;
  };

  for (const doc of ledgerSnap.docs) {
    const d = doc.data();
    if (d.voided || d.approval === "pending" || d.approval === "refused") continue;
    if (!canSee(caller, { department: d.department, actorUid: d.createdByUid })) continue;
    count(d.date, d.type, Number(d.amount) || 0, d.currency === "CDF" ? "CDF" : "USD");
  }
  if (paySnap) {
    for (const doc of paySnap.docs) {
      const d = doc.data();
      if (d.status !== "paid" || !d.transactionId || d.simulated === true || d.test === true) continue;
      if (!canSee(caller, { department: "academia", actorUid: null }) || caller.role === "agent") continue;
      const when = new Date(new Date(iso(d.confirmedAt) || iso(d.createdAt)).getTime() + TZ_HOURS * 3600_000);
      if (isNaN(when.getTime())) continue;
      count(ymd(when), "income", Number(d.amount) || 0, d.currency === "CDF" ? "CDF" : "USD");
    }
  }

  const entries = trailSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const team = new Map<string, { uid: string; name: string; role: string; actions: number; lastAt: string }>();
  for (const e of entries) {
    if (e.at >= sinceIso) {
      m.actions++;
      if (e.action === "student.register") m.students++;
      const row = team.get(e.actorUid) ?? { uid: e.actorUid, name: e.actorName, role: e.actorRole, actions: 0, lastAt: e.at };
      row.actions++;
      team.set(e.actorUid, row);
    }
  }

  let myCard: ServiceCard | null = null;
  try {
    const mine = (await db.collection("serviceCards").where("holderUid", "==", caller.uid).limit(20).get()).docs
      .map((d) => toCard(d.id, d.data()))
      .filter((c) => c.status === "approved" || c.status === "issued")
      .sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
    myCard = mine[0] ?? null;
    if (myCard && !myCard.employeeNo) {
      myCard.employeeNo = await matriculeForCard(caller.uid);
      await db.collection("serviceCards").doc(myCard.id).update({ employeeNo: myCard.employeeNo });
    }
  } catch (error) {
    console.error("Own card lookup failed (non-fatal):", error);
  }

  let latestPayslip: { id: string; month: string; paidAt: string } | null = null;
  try {
    const paid = (await db.collection("payslips").where("uid", "==", caller.uid).where("status", "==", "paid").get()).docs.map((d) => ({ id: d.id, month: String(d.data().month), paidAt: String(d.data().paidAt || "") })).sort((a, b) => b.month.localeCompare(a.month));
    latestPayslip = paid[0] ?? null;
  } catch (error) {
    console.error("Payslip lookup failed (non-fatal):", error);
  }

  let hr: Overview["hr"] = null;
  if (caller.department === "rh") {
    try {
      const todayLocal = ymd(new Date(Date.now() + TZ_HOURS * 3600_000));
      const [eng, leave, staff, prof, run] = await Promise.all([db.collection("engagements").get(), db.collection("leaveRequests").get(), db.collection("staff").get(), db.collection("staffProfiles").get(), db.collection("payrollRuns").doc(todayLocal.slice(0, 7)).get()]);
      const engs = eng.docs.map((d) => d.data());
      const profiles = new Map(prof.docs.map((d) => [d.id, d.data()]));
      const active = staff.docs.filter((d) => d.data().active !== false);
      const in60 = ymd(new Date(Date.now() + TZ_HOURS * 3600_000 + 60 * 86_400_000));
      hr = {
        headcount: engs.filter((e) => e.status === "signed").length,
        onLeaveToday: leave.docs.filter((d) => d.data().status === "approved" && d.data().startDate <= todayLocal && d.data().endDate >= todayLocal).length,
        pendingLeave: leave.docs.filter((d) => d.data().status === "pending").length,
        incompleteFiles: active.filter((d) => !profiles.get(d.id)?.complete).length,
        idToVerify: active.filter((d) => profiles.get(d.id)?.idStatus === "pending").length,
        draftEngagements: engs.filter((e) => e.status === "draft").length,
        endingSoon: engs.filter((e) => e.status === "signed" && e.endDate && e.endDate >= todayLocal && e.endDate <= in60).map((e) => ({ name: `${e.firstName} ${e.lastName}`, endDate: e.endDate })).sort((a, b) => a.endDate.localeCompare(b.endDate)).slice(0, 6),
        payroll: { month: todayLocal.slice(0, 7), status: (run.data()?.status as any) || "none" },
      };
    } catch (error) {
      console.error("HR figures failed (non-fatal):", error);
    }
  }

  const invoices = (invoiceSnap?.docs ?? []).map((d) => d.data()).filter((d) => !d.voided && canSee(caller, { department: d.department, actorUid: d.createdByUid }));
  const pending = pendingSnap.docs.map((d) => d.data()).filter((d) => !d.voided && canSee(caller, { department: d.department, actorUid: d.createdByUid }));

  return {
    today: t,
    month: m,
    series: [...series.entries()].map(([date, v]) => ({ date, ...v })),
    hasCdf,
    attention: {
      pendingApprovals: pending.length,
      invoicesNoFile: invoices.filter((d) => !d.fileUrl).length,
      invoicesToJustify: invoices.filter((d) => d.auditStatus === "to_justify").length,
      invoicesUnchecked: invoices.filter((d) => !d.auditStatus || d.auditStatus === "none").length,
    },
    recent: entries.slice(0, 8).map((e) => ({ id: e.id, at: e.at, actorName: e.actorName, summary: e.summary, action: e.action })),
    myCard,
    latestPayslip,
    hr,
    team: caller.role === "director" ? [...team.values()].sort((a, b) => b.actions - a.actions).slice(0, 8) : [],
  };
}
