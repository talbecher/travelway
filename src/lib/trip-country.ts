import { COUNTRIES } from "./countries";

const ALIASES: Record<string, string> = {
  'ארה"ב': "US",
  ארהב: "US",
  "ארצות הברית": "US",
  usa: "US",
  "united states": "US",
  אנגליה: "GB",
  בריטניה: "GB",
  england: "GB",
  uk: "GB",
  "united kingdom": "GB",
  "צ'כיה": "CZ",
  czechia: "CZ",
  "czech republic": "CZ",
};

/**
 * ISO 3166-1 alpha-2 code for a trip's destination_country (Hebrew, English or code), ignoring
 * letter case and surrounding or repeated spaces ("japan", "Japan", " יפן ", "JP" -> "JP").
 * Only the first of several comma/slash separated destinations is read. null when unknown.
 * Single shared place for every "is this trip in X" decision (time zone, map, Navitime, checklist).
 */
export function tripCountryCode(destination: string | null | undefined): string | null {
  const first = destination
    ?.split(/\s*[,/·|]\s*/)[0]
    ?.replace(/[\s ]+/g, " ")
    .trim();
  if (!first) return null;
  const lower = first.toLowerCase();
  const match = COUNTRIES.find(
    (c) => c.he === first || c.en.toLowerCase() === lower || c.code.toLowerCase() === lower,
  );
  if (match) return match.code;
  return ALIASES[first] ?? ALIASES[lower] ?? null;
}

/** Legacy free-text values (a city instead of the country) that older Japan trips may still hold. */
const JAPAN_WORDS = ["japan", "יפן", "tokyo", "טוקיו", "kyoto", "קיוטו", "osaka", "אוסקה", "hiroshima", "הירושימה", "kanazawa", "קאנאזאווה"];

/**
 * Japan-only features (Navitime, JR Pass). A recognised country decides; only an unrecognised text
 * falls back to the old keyword list, so trips saved before the country list keep working.
 */
export function isJapanTrip(destination: string | null | undefined): boolean {
  const code = tripCountryCode(destination);
  if (code) return code === "JP";
  const text = (destination ?? "").toLowerCase();
  return JAPAN_WORDS.some((k) => text.includes(k));
}
