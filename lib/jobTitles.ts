/**
 * Suggested job titles shown while typing in the "Poste occupé" field. The field itself is free text.
 * The list is empty on purpose: the administration has not listed all the posts yet; add them here when it has.
 */
export const SUGGESTED_JOB_TITLES: string[] = [];

export const cleanJobTitle = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
