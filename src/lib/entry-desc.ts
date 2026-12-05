/**
 * Structured stop descriptions ("מוצא: TLV\nהערות: ...") as the day edit forms read and write them.
 *
 * The forms used to read each key with a one-line regex, so text that is not in that format
 * (an AI-imported description, a second line of notes) opened as empty fields and was wiped on
 * save. Here every line is kept: unknown lines go to `extra`, and continuation lines of a
 * multi-line key (הערות) stay with it.
 */
export type ParsedDesc = { fields: Record<string, string>; extra: string };

export function parseDescFields(
  desc: string | null | undefined,
  keys: readonly string[],
  multiline: readonly string[] = ["הערות"],
): ParsedDesc {
  const fields: Record<string, string> = {};
  for (const k of keys) fields[k] = "";
  const extra: string[] = [];
  if (!desc) return { fields, extra: "" };
  // A key is taken once; a repeated "key:" line is kept as text, never dropped.
  const taken = new Set<string>();
  let current: string | null = null;
  for (const line of desc.split("\n")) {
    const m = line.match(/^([^:\n]+):\s?(.*)$/);
    const key = m ? m[1].trim() : "";
    if (m && keys.includes(key) && !taken.has(key)) {
      taken.add(key);
      fields[key] = m[2].trim();
      current = multiline.includes(key) ? key : null;
      continue;
    }
    if (current) fields[current] = `${fields[current]}\n${line}`;
    else extra.push(line);
  }
  for (const k of keys) fields[k] = fields[k].replace(/\s+$/, "");
  return { fields, extra: extra.join("\n").trim() };
}

/** Text shown in a form's notes box: lines outside the format first, then the notes key. */
export function notesWithExtra(parsed: ParsedDesc, notesKey = "הערות"): string {
  return [parsed.extra, parsed.fields[notesKey] ?? ""].filter((s) => s.trim()).join("\n");
}

/**
 * The value to save for a field the form rebuilds (description, title): when the user did not
 * change anything that goes into it, the stored text is kept exactly as it was.
 */
export function keepUnlessChanged<T>(initialBuilt: T, built: T, original: T): T {
  return initialBuilt === built ? original : built;
}

/** "LY 083 TLV→NRT" with origin TLV and destination NRT → "LY 083"; any other title stays whole. */
export function flightNumberFromTitle(title: string | null | undefined, origin: string, destination: string): string {
  const t = (title ?? "").trim();
  if (!t) return "";
  if (origin || destination) {
    const suffix = `${origin}→${destination}`;
    if (t.endsWith(suffix)) return t.slice(0, t.length - suffix.length).trim();
  }
  return t;
}
