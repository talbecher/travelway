// @ts-nocheck -- run with `bun test`
import { describe, expect, test } from "bun:test";
import { addDaysISO, autoTitle, createTrip, dayRows, tripInsertRow, validateTripCreate } from "./trip-create";

const input = {
  title: " יפן 2027 ", destination: "יפן", startDate: "2027-03-30", endDate: "2027-04-02",
  travelers: 2, budget: 15000, currency: "JPY", pin: "1717",
  travelPace: "balanced", travelInterests: ["food"], foodBudget: "medium", travelNotes: "  ",
};

/** Records every call; answers with ids like the real client. */
function fakeDb({ fail = null, uid = "u1" } = {}) {
  const calls = [];
  const db = {
    auth: { getUser: async () => ({ data: { user: uid ? { id: uid } : null } }) },
    from(table) {
      const q = {
        insert(row) {
          calls.push({ table, row });
          const result = fail === table ? { data: null, error: { message: `${table} failed` } }
            : { data: { id: table === "trips" ? "t1" : "v1" }, error: null };
          const chain = { select: () => ({ single: async () => result }), then: (r) => r(result) };
          return chain;
        },
      };
      return q;
    },
  };
  return { db, calls };
}

describe("helpers", () => {
  test("addDaysISO crosses months and years", () => {
    expect(addDaysISO("2027-03-30", 3)).toBe("2027-04-02");
    expect(addDaysISO("2026-12-31", 1)).toBe("2027-01-01");
  });
  test("autoTitle: destination and the start year, else this year", () => {
    expect(autoTitle("יפן", "2027-03-30")).toBe("יפן 2027");
    expect(autoTitle("יפן", "", new Date("2026-06-01"))).toBe("יפן 2026");
    expect(autoTitle("  ", "2027-01-01")).toBe("");
  });
  test("validation keeps the form's order and messages", () => {
    expect(validateTripCreate({ ...input, title: " " })).toBe("חסר שם טיול");
    expect(validateTripCreate({ ...input, destination: "" })).toBe("בחרו מדינה מהרשימה");
    expect(validateTripCreate({ ...input, currency: "XX" })).toBe("בחרו מטבע יעד");
    expect(validateTripCreate({ ...input, endDate: "" })).toBe("חסרים תאריכים");
    expect(validateTripCreate({ ...input, endDate: "2027-03-01" })).toBe("תאריכים לא תקינים");
    expect(validateTripCreate(input)).toBe(null);
  });
  test("trip row: trimmed title, empty notes stored as null, pin fallback", () => {
    const row = tripInsertRow({ ...input, pin: "" }, "u1");
    expect(row).toMatchObject({ owner_id: "u1", title: "יפן 2027", destination_country: "יפן", travel_notes: null, entry_pin: "0000", currency_code: "JPY" });
  });
  test("day rows: one per date, city_label from the map or null", () => {
    const rows = dayRows("t1", "v1", "2027-03-30", "2027-04-01", { "2027-03-31": "טוקיו" });
    expect(rows.map((r) => [r.day_number, r.date, r.city_label])).toEqual([
      [1, "2027-03-30", null], [2, "2027-03-31", "טוקיו"], [3, "2027-04-01", null],
    ]);
  });
});

describe("createTrip", () => {
  test("trips → version → days → settings, as before", async () => {
    const { db, calls } = fakeDb();
    const res = await createTrip(db, input);
    expect(res).toEqual({ tripId: "t1", versionId: "v1" });
    expect(calls.map((c) => c.table)).toEqual(["trips", "itinerary_versions", "itinerary_days", "settings"]);
    expect(calls[1].row).toEqual({ trip_id: "t1", name: "המסלול שלי", source: "manual", is_active: true });
    expect(calls[2].row).toHaveLength(4);
    expect(calls[3].row).toEqual({ trip_id: "t1", base_currency: "ILS", foreign_currency: "JPY" });
  });
  test("a validation problem writes nothing", async () => {
    const { db, calls } = fakeDb();
    await expect(createTrip(db, { ...input, title: "" })).rejects.toThrow("חסר שם טיול");
    expect(calls).toEqual([]);
  });
  test("no user writes nothing", async () => {
    const { db, calls } = fakeDb({ uid: null });
    await expect(createTrip(db, input)).rejects.toThrow("נדרשת התחברות");
    expect(calls).toEqual([]);
  });
  test("stops at the first failed write", async () => {
    const { db, calls } = fakeDb({ fail: "itinerary_versions" });
    await expect(createTrip(db, input)).rejects.toMatchObject({ message: "itinerary_versions failed" });
    expect(calls.map((c) => c.table)).toEqual(["trips", "itinerary_versions"]);
  });
  test("a failed settings insert stays unchecked, as before", async () => {
    const { db } = fakeDb({ fail: "settings" });
    expect((await createTrip(db, input)).tripId).toBe("t1");
  });
});
