import { placeNameSignature, placeNameTokens } from "./day-location";

/**
 * Does a stop still name the recommendation it is linked to? Used where a link could outlive the
 * place (a stop edited into another place keeps linked_recommendation_id). Pure, no writes.
 */

export type LinkStop = { title?: string | null; location_name?: string | null };
export type LinkRec = { name: string; city?: string | null };

/** Words that never decide a match: the recommendation's city and the stop's ", City" suffix. */
function dropWords(stop: LinkStop, rec: LinkRec): string[] {
  const loc = stop.location_name?.trim() ?? "";
  const comma = loc.indexOf(",");
  const suffix = comma > 0 ? placeNameTokens(loc.slice(comma + 1)) : [];
  return [...placeNameTokens(rec.city), ...suffix];
}

function placeHead(stop: LinkStop): string {
  const loc = stop.location_name?.trim() ?? "";
  const comma = loc.indexOf(",");
  return comma > 0 ? loc.slice(0, comma) : loc;
}

const within = (sig: string[], tokens: ReadonlySet<string>) => sig.length > 0 && sig.every((t) => tokens.has(t));

/**
 * Strict match, the same name rule as stopSavedRecLocation (#36): every signature word of the
 * recommendation name is a word of the stop's place name or title, or every signature word of the
 * stop's place name (before its first comma) or title is a word of the recommendation name.
 * City words and generic words (temple, ramen, station…) are ignored. Used before writing the
 * stop's new point into the linked recommendation ("עדכן מיקום").
 */
export function stopNamesLinkedRec(stop: LinkStop, rec: LinkRec): boolean {
  const drop = dropWords(stop, rec);
  const recSig = placeNameSignature(rec.name, drop);
  const recTokens = new Set(placeNameTokens(rec.name));
  const locTokens = new Set(placeNameTokens(stop.location_name));
  const titleTokens = new Set(placeNameTokens(stop.title));
  return (
    within(recSig, locTokens) ||
    within(recSig, titleTokens) ||
    within(placeNameSignature(placeHead(stop), drop), recTokens) ||
    within(placeNameSignature(stop.title, drop), recTokens)
  );
}

/**
 * The stop clearly names another place than its linked recommendation: both sides have a name
 * signature (city and generic words removed) and they share no word at all. A side without a
 * signature (empty, generic only, e.g. "Ramen") is not judged, so this never warns on doubt.
 * Used for the "מקושר ל-…" warning, the visit confirmation and the edit-form unlink question.
 */
export function linkedRecNameConflict(stop: LinkStop, rec: LinkRec): boolean {
  const drop = dropWords(stop, rec);
  const recSig = placeNameSignature(rec.name, drop);
  const stopSig = new Set([
    ...placeNameSignature(stop.title, drop),
    ...placeNameSignature(stop.location_name, drop),
  ]);
  if (recSig.length === 0 || stopSig.size === 0) return false;
  return !recSig.some((t) => stopSig.has(t));
}
