/** Explicit dropdown bounds prevent DayPicker's current-year-only default. */
export function dateFieldRange(today: Date, selected?: Date, min?: Date, max?: Date) {
  const years = [today, selected, min, max]
    .filter((date): date is Date => !!date)
    .map((date) => date.getFullYear());
  return {
    startMonth: min ?? new Date(Math.min(...years) - 100, 0, 1),
    endMonth: max ?? new Date(Math.max(...years) + 100, 11, 31),
  };
}