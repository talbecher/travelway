/**
 * Transport kinds of the day-entry form. `value` is what is stored (in the entry title and
 * description). New entries store "רכבת מהירה". Entries saved earlier as "שינקנסן" keep that stored
 * text: it is recognised only so they open with the right option selected, and is never offered
 * for a new choice.
 */
export const FAST_TRAIN = "רכבת מהירה";
/** Stored before the label became generic; recognised, never written for new entries. */
export const LEGACY_FAST_TRAIN = "שינקנסן";

export const TRANSPORT_TYPE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "רכבת", label: "רכבת" },
  { value: "אוטובוס", label: "אוטובוס" },
  { value: "מונית", label: "מונית" },
  { value: "הליכה", label: "הליכה" },
  { value: FAST_TRAIN, label: FAST_TRAIN },
  { value: "מטרו", label: "מטרו" },
];

export const TRANSPORT_TYPES: readonly string[] = TRANSPORT_TYPE_OPTIONS.map((o) => o.value);

/** A kind the select can show: a current option or the legacy fast-train value. */
export function isTransportType(kind: string): boolean {
  return TRANSPORT_TYPES.includes(kind) || kind === LEGACY_FAST_TRAIN;
}

/**
 * Options for the select. While the current kind is the legacy "שינקנסן", the single fast-train
 * option carries that stored value (labelled "רכבת מהירה"), so opening and saving an old entry
 * never rewrites it; once another kind is chosen the list is the plain one.
 */
export function transportOptionsFor(kind: string): ReadonlyArray<{ value: string; label: string }> {
  if (kind !== LEGACY_FAST_TRAIN) return TRANSPORT_TYPE_OPTIONS;
  return TRANSPORT_TYPE_OPTIONS.map((o) => (o.value === FAST_TRAIN ? { value: LEGACY_FAST_TRAIN, label: o.label } : o));
}

/** Label shown for a stored kind: the generic label for known values, the stored text otherwise. */
export function transportTypeLabel(kind: string): string {
  if (kind === LEGACY_FAST_TRAIN) return FAST_TRAIN;
  return TRANSPORT_TYPE_OPTIONS.find((o) => o.value === kind)?.label ?? kind;
}
