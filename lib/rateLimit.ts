import "server-only";
import { NextResponse } from "next/server";

// A small in-memory limiter for the public forms and endpoints (contact, quotes, applications, tracking, sign-in
// helpers…). The site runs as one long-lived server, so a per-process counter is enough to stop the usual abuse:
// a script sending hundreds of messages (e-mail bombing, filling the database, burning the sending quota).

const hits = new Map<string, number[]>();
let lastSweep = 0;

/** Best guess of the caller's address (the host puts the real one in x-forwarded-for). */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim().slice(0, 64);
  return (request.headers.get("x-real-ip") || "unknown").slice(0, 64);
}

/**
 * True when this caller has already made `limit` calls to `bucket` during the last `windowMs`
 * (the current call is counted). Use it at the very top of a handler.
 */
export function rateLimited(request: Request, bucket: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const key = `${bucket}:${clientIp(request)}`;
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);

  // Forget idle callers now and then so the map never grows without bound.
  if (now - lastSweep > 5 * 60_000) {
    lastSweep = now;
    for (const [k, list] of hits) if (list.every((t) => now - t > 60 * 60_000)) hits.delete(k);
  }
  return recent.length > limit;
}

export const tooManyRequests = () =>
  NextResponse.json({ error: "Trop de demandes en peu de temps. Patientez quelques minutes avant de réessayer." }, { status: 429, headers: { "Retry-After": "300" } });
