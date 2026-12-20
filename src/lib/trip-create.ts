/**
 * Creating a new trip (moved out of onboarding.tsx; same calls in the same order):
 * trips → itinerary_versions ("המסלול שלי", active) → itinerary_days (one per date) → settings.
 * Validation messages are the ones the form always showed. The client is injected for tests.
 */
import { daysBetween } from "@/lib/format";
import { isValidCurrency } from "@/lib/countries";

export type TravelPace = "relaxed" | "balanced" | "intensive";
export type FoodBudget = "budget" | "medium" | "splurge";

export type TripCreateInput = {
  title: string;
  /** Hebrew name of the country picked from the list ("" when none was picked). */
  destination: string;
  startDate: string;
  endDate: string;
  travelers: number;
  budget: number;
  currency: string;
  pin?: string;
  travelPace: TravelPace;
  travelInterests: string[];
  foodBudget: FoodBudget;
  travelNotes: string;
};

export const DEFAULT_PIN = "1717";

export function addDaysISO(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/** "יפן 2027": the destination and the start year (this year when no date yet). */
export function autoTitle(destination: string, start: string, now: Date = new Date()) {
  const dest = destination.trim();
  if (!dest) return "";
  const year = start ? Number(start.slice(0, 4)) : now.getFullYear();
  return `${dest} ${year}`;
}

/** Number of days the trip covers (inclusive), or <= 0 when the dates are reversed. */
export function tripDayCount(startDate: string, endDate: string): number {
  return daysBetween(startDate, endDate) + 1;
}

/** The first problem, in the order the form always checked, or null. */
export function validateTripCreate(input: TripCreateInput): string | null {
  if (!input.title.trim()) return "חסר שם טיול";
  if (!input.destination.trim()) return "בחרו מדינה מהרשימה";
  if (!isValidCurrency(input.currency)) return "בחרו מטבע יעד";
  if (!input.startDate || !input.endDate) return "חסרים תאריכים";
  if (tripDayCount(input.startDate, input.endDate) <= 0) return "תאריכים לא תקינים";
  return null;
}

export function tripInsertRow(input: TripCreateInput, ownerId: string) {
  return {
    owner_id: ownerId,
    title: input.title.trim(),
    destination_country: input.destination.trim(),
    start_date: input.startDate,
    end_date: input.endDate,
    num_travelers: input.travelers,
    total_budget_ils: input.budget,
    currency_code: input.currency,
    entry_pin: input.pin || "0000",
    travel_pace: input.travelPace,
    travel_interests: input.travelInterests,
    food_budget: input.foodBudget,
    travel_notes: input.travelNotes.trim() || null,
  };
}

/** One row per date; city_label from the map when given (by date), else null as before. */
export function dayRows(
  tripId: string, versionId: string, startDate: string, endDate: string,
  cityByDate: Record<string, string | null> = {},
) {
  return Array.from({ length: Math.max(0, tripDayCount(startDate, endDate)) }).map((_, i) => {
    const date = addDaysISO(startDate, i);
    return { trip_id: tripId, version_id: versionId, day_number: i + 1, date, city_label: cityByDate[date] ?? null };
  });
}

// The query builder is chained; a loose type keeps the injected client simple to fake in tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type CreatedTrip = { tripId: string; versionId: string };

/**
 * Creates the trip exactly as the form did. Throws with a Hebrew message (validation) or the
 * Supabase error; the settings insert stays unchecked, as before.
 */
export async function createTrip(
  db: Db, input: TripCreateInput, opts: { cityByDate?: Record<string, string | null> } = {},
): Promise<CreatedTrip> {
  const problem = validateTripCreate(input);
  if (problem) throw new Error(problem);

  const { data: userData } = await db.auth.getUser();
  const uid = userData?.user?.id;
  if (!uid) throw new Error("נדרשת התחברות");

  const { data: trip, error: tripErr } = await db.from("trips").insert(tripInsertRow(input, uid)).select().single();
  if (tripErr) throw tripErr;

  const { data: version, error: verErr } = await db
    .from("itinerary_versions")
    .insert({ trip_id: trip.id, name: "המסלול שלי", source: "manual", is_active: true })
    .select("id")
    .single();
  if (verErr) throw verErr;

  const { error: daysErr } = await db
    .from("itinerary_days")
    .insert(dayRows(trip.id, version.id, input.startDate, input.endDate, opts.cityByDate));
  if (daysErr) throw daysErr;

  await db.from("settings").insert({ trip_id: trip.id, base_currency: "ILS", foreign_currency: input.currency });

  return { tripId: trip.id, versionId: version.id };
}
