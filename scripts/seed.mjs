// 7) Paid history + ratings.
const history = [
  { start: iso(-days(6) - hours(8)), end: iso(-days(6)), stars: 5, comment: "Very patient and punctual." },
  { start: iso(-days(9) - hours(8)), end: iso(-days(9)), stars: 4, comment: "Good with mum, arrived a little late." },
  { start: iso(-days(13) - hours(8)), end: iso(-days(13)), stars: 5, comment: "Excellent, thank you." },
];

for (let i = 0; i < history.length; i++) {
  const entry = history[i];
  const shift = createShift({
    recipient: "rcp_grace",
    start: entry.start,
    end: entry.end,
    rate: 30000,
    status: "paid",
    caregiver: "usr_amina",
    skills: ["Elderly care"],
    address: "Rhapta Road, Kilimani, Nairobi",
    area: "Kilimani",
    lat: -1.2906,
    lng: 36.7817,
    confirmedAt: entry.start,
    acceptedAt: entry.start,
    createdAt: iso(-days(15)),
  });
  await holdEntry(shift.id, shift.total, `SJ3${i}HIST${i}`);
  await releaseEntry(shift.id, shift.pay, shift.fee);
  await payoutEntry(shift.id, "usr_amina", shift.pay, `SJ4${i}PAY${i}`);
  await addApplication(shift.id, "usr_amina", "accepted", null);
  await insert("visits", {
    id: id("vis"),
    shift_id: shift.id,
    caregiver_id: "usr_amina",
    clock_in_at: entry.start,
    clock_in_lat: -1.2906,
    clock_in_lng: 36.7817,
    clock_in_distance_m: 12,
    clock_in_flag: null,
    clock_out_at: entry.end,
    checklist: JSON.stringify({ "Meals and hydration": true, "Medication reminder": true }),
    vitals: JSON.stringify({ bp_systolic: 126, bp_diastolic: 80 }),
    notes: "Routine visit, nothing to report.",
    approved_at: entry.end,
    approved_by: "usr_client",
    auto_approved: 1,
    created_at: entry.start,
  });
  await insert("ratings", {
    id: id("rat"),
    shift_id: shift.id,
    rater_id: "usr_client",
    ratee_id: "usr_amina",
    stars: entry.stars,
    comment: entry.comment,
    created_at: entry.end,
  });
}