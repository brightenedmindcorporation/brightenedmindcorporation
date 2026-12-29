"use client";

import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";

/** The signature of a member of the team as a picture (data address), or undefined when they have none or may not be read. */
export async function fetchSignatureDataUrl(uid?: string): Promise<string | undefined> {
  if (!uid) return undefined;
  try {
    const idToken = await auth.currentUser?.getIdToken();
    const response = await fetch(`/api/staff/signature?uid=${encodeURIComponent(uid)}`, { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
    if (!response.ok) return undefined;
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

/** The holder's signature, loaded for the card shown on screen. */
export function useHolderSignature(holderUid?: string): string | undefined {
  const [sig, setSig] = useState<string | undefined>();
  useEffect(() => {
    let alive = true;
    setSig(undefined);
    fetchSignatureDataUrl(holderUid).then((s) => alive && setSig(s));
    return () => {
      alive = false;
    };
  }, [holderUid]);
  return sig;
}
