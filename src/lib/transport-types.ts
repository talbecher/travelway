/**
 * Transport kinds of the day-entry form. `value` is what is stored (in the entry title and
 * description) and never changes: entries saved as "שינקנסן" keep matching their option. Only the
 * label is generic, so a trip anywhere can pick "רכבת מהירה".
 */
export const TRANSPORT_TYPE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "רכבת", label: "רכבת" },
  { value: "אוטובוס", label: "אוטובוס" },
  { value: "מונית", label: "מונית" },
  { value: "הליכה", label: "הליכה" },
  { value: "שינקנסן", label: "רכבת מהירה" },
  { value: "מטרו", label: "מטרו" },
];

export const TRANSPORT_TYPES: readonly string[] = TRANSPORT_TYPE_OPTIONS.map((o) => o.value);

export function isTransportType(kind: string): boolean {
  return TRANSPORT_TYPES.includes(kind);
}

/** Label shown for a stored kind: the generic label for known values, the stored text otherwise. */
export function transportTypeLabel(kind: string): string {
  return TRANSPORT_TYPE_OPTIONS.find((o) => o.value === kind)?.label ?? kind;
}
