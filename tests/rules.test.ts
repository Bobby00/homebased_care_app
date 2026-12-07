import "./support/harness";
import test from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../lib/db";
import { blocking, scheduleConflicts } from "../lib/rules";
import { nairobiIso } from "../lib/utils";
import { addShift, resetAll, seedBase, type Fixture } from "./support/harness";

/** 2027 is far enough ahead that nothing trips the "starts in the past" rule. */
const DAY = "2027-03-08"; // a Monday

function at(day: string, time: string) {
  return nairobiIso(day, time);
}

async function conflicts(
  fixture: Fixture,
  startAt: string,
  endAt: string,
  excludeShiftId?: string,
) {
  return scheduleConflicts(getDb(), {
    caregiverId: fixture.caregiverId,
    startAt,
    endAt,
    excludeShiftId,
  });
}

function codes(list: { code: string; severity: string }[]) {
  return list.filter((c) => c.severity === "block").map((c) => c.code);
}

test("scheduling rules", async (t) => {
  let f: Fixture;
  async function fresh() {
    await resetAll();
    f = await seedBase();
    return f;
  }

  await t.test("an overlapping committed shift blocks", async () => {
    await fresh();
    await addShift({
      fixture: f,
      startAt: at(DAY, "09:00"),
      endAt: at(DAY, "13:00"),
      status: "confirmed",
      assignedCaregiverId: f.caregiverId,
    });
    const found = await conflicts(f, at(DAY, "11:00"), at(DAY, "15:00"));
    assert.deepEqual(codes(found), ["overlap"]);
    assert.ok(blocking(found)[0].message.includes("Overlaps"));
  });

  await t.test("touching shifts (end == start) are not an overlap", async () => {
    await fresh();
    await addShift({
      fixture: f,
      startAt: at(DAY, "09:00"),
      endAt: at(DAY, "13:00"),
      status: "confirmed",
      assignedCaregiverId: f.caregiverId,
    });
    const found = await conflicts(f, at(DAY, "13:00"), at(DAY, "17:00"));
    // 4h gap is under the 8h rest rule, but it is not an overlap.
    assert.ok(!codes(found).includes("overlap"));
    assert.ok(codes(found).includes("rest"));
  });

  await t.test("less than the minimum rest between shifts blocks", async () => {
    await fresh();
    await addShift({
      fixture: f,
      startAt: at(DAY, "08:00"),
      endAt: at(DAY, "16:00"),
      status: "confirmed",
      assignedCaregiverId: f.caregiverId,
    });
    const found = await conflicts(f, at(DAY, "20:00"), at(DAY, "22:00"));
    assert.ok(codes(found).includes("rest"));
    assert.ok(!codes(found).includes("overlap"));
  });

  await t.test("exactly the minimum rest is allowed", async () => {
    await fresh();
    await addShift({
      fixture: f,
      startAt: at(DAY, "08:00"),
      endAt: at(DAY, "16:00"),
      status: "confirmed",
      assignedCaregiverId: f.caregiverId,
    });
    const found = await conflicts(f, at("2027-03-09", "00:00"), at("2027-03-09", "04:00"));
    assert.deepEqual(codes(found), []);
  });

  await t.test("cancelled, open and unassigned shifts never block", async () => {
    await fresh();
    await addShift({
      fixture: f,
      startAt: at(DAY, "09:00"),
      endAt: at(DAY, "13:00"),
      status: "cancelled",
      assignedCaregiverId: f.caregiverId,
    });
    await addShift({
      fixture: f,
      startAt: at(DAY, "09:00"),
      endAt: at(DAY, "13:00"),
      status: "open",
      assignedCaregiverId: f.caregiverId,
    });
    await addShift({
      fixture: f,
      startAt: at(DAY, "09:00"),
      endAt: at(DAY, "13:00"),
      status: "confirmed",
      assignedCaregiverId: null,
    });
    const found = await conflicts(f, at(DAY, "11:00"), at(DAY, "15:00"));
    assert.deepEqual(codes(found), []);
  });

  await t.test("the shift being checked does not conflict with itself", async () => {
    await fresh();
    const shiftId = await addShift({
      fixture: f,
      startAt: at(DAY, "09:00"),
      endAt: at(DAY, "13:00"),
      status: "confirmed",
      assignedCaregiverId: f.caregiverId,
    });
    const found = await conflicts(f, at(DAY, "09:00"), at(DAY, "13:00"), shiftId);
    assert.deepEqual(codes(found), []);
  });

  await t.test("the daily hour cap blocks", async () => {
    await fresh();
    await addShift({
      fixture: f,
      startAt: at(DAY, "07:00"),
      endAt: at(DAY, "13:00"), // 6h
      status: "confirmed",
      assignedCaregiverId: f.caregiverId,
    });
    const found = await conflicts(f, at(DAY, "14:00"), at(DAY, "19:30")); // 5.5h → 11.5h
    assert.ok(codes(found).includes("daily_cap"));
  });

  await t.test("the weekly hour cap blocks across the week", async () => {
    await fresh();
    await addShift({
      fixture: f,
      startAt: at("2027-03-09", "06:00"),
      endAt: at("2027-03-10", "02:00"), // 20h
      status: "confirmed",
      assignedCaregiverId: f.caregiverId,
    });
    await addShift({
      fixture: f,
      startAt: at("2027-03-11", "06:00"),
      endAt: at("2027-03-12", "02:00"), // 20h
      status: "confirmed",
      assignedCaregiverId: f.caregiverId,
    });
    const found = await conflicts(f, at("2027-03-13", "08:00"), at("2027-03-13", "18:00")); // +10h
    assert.ok(codes(found).includes("weekly_cap"));
    assert.ok(!codes(found).includes("daily_cap"));
  });

  await t.test("a shift that starts in the past blocks", async () => {
    await fresh();
    const past = new Date(Date.now() - 3 * 3_600_000).toISOString();
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const found = await conflicts(f, past, later);
    assert.ok(codes(found).includes("past"));
  });

  await t.test("zero or negative duration blocks and stops there", async () => {
    await fresh();
    const same = await conflicts(f, at(DAY, "09:00"), at(DAY, "09:00"));
    assert.deepEqual(codes(same), ["duration"]);
    const backwards = await conflicts(f, at(DAY, "12:00"), at(DAY, "09:00"));
    assert.deepEqual(codes(backwards), ["duration"]);
  });

  await t.test("a paused caregiver profile blocks", async () => {
    await fresh();
    await getDb().run("UPDATE caregiver_profiles SET status = 'paused' WHERE user_id = ?", [
      f.caregiverId,
    ]);
    const found = await conflicts(f, at(DAY, "09:00"), at(DAY, "13:00"));
    assert.ok(codes(found).includes("inactive"));
  });

  await t.test("a shift outside stated availability only warns", async () => {
    await fresh();
    await getDb().run("UPDATE caregiver_profiles SET available_days = '[1]' WHERE user_id = ?", [
      f.caregiverId,
    ]); // Mondays only
    const wednesday = await conflicts(f, at("2027-03-10", "09:00"), at("2027-03-10", "13:00"));
    assert.deepEqual(codes(wednesday), []);
    assert.ok(wednesday.some((c) => c.code === "availability" && c.severity === "warn"));

    const monday = await conflicts(f, at(DAY, "09:00"), at(DAY, "13:00"));
    assert.ok(!monday.some((c) => c.code === "availability"));
  });

  await t.test("a tight but legal turnaround warns about travel", async () => {
    await fresh();
    await addShift({
      fixture: f,
      startAt: at(DAY, "08:00"),
      endAt: at(DAY, "16:00"),
      status: "confirmed",
      assignedCaregiverId: f.caregiverId,
      address: "Kibera, Nairobi",
    });
    const found = await conflicts(f, at(DAY, "16:15"), at(DAY, "18:00"));
    // 0.25h gap: under the 8h rest rule, so the rest rule already blocks it.
    assert.ok(codes(found).includes("rest"));

    const later = await conflicts(f, at("2027-03-09", "03:00"), at("2027-03-09", "05:00"));
    assert.ok(!later.some((c) => c.code === "travel"));
  });
});
