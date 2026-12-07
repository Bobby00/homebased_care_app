"use server";

import { revalidatePath } from "@/lib/nav";
import { redirect } from "@/lib/nav";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { createStkCollection, payFromWallet, simulatePromptOutcome } from "@/lib/payments";
import { ACCOUNTS, agentWalletAccount, postEntry } from "@/lib/ledger";
import { audit } from "@/lib/notify";
import { rateShift } from "@/lib/safety";
import { approveShift, cancelShift, getShift, postShift, selectApplicant } from "@/lib/shifts";
import { addDays, newId, nairobiIso, nowIso, toCents } from "@/lib/utils";

function num(value: FormDataEntryValue | null): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export async function saveRecipient(formData: FormData) {
  const user = await requireRole("client", "agent");
  const db = getDb();
  const name = String(formData.get("name") ?? "").trim();
  const address = String(formData.get("address") ?? "").trim();
  if (name.length < 2 || address.length < 4) {
    redirect("/client/recipients?error=Add%20a%20name%20and%20address");
  }

  const tasks = String(formData.get("tasks") ?? "")
    .split("\n")
    .map((t) => t.trim())
    .filter(Boolean);
  const equipment = String(formData.get("equipment") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  await db.run(
    `INSERT INTO care_recipients (id, client_id, agent_id, name, age, gender, address, county, area,
       lat, lng, conditions, care_plan, emergency_name, emergency_phone, equipment, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      newId("rcp"),
      user.id,
      String(formData.get("for_agent") ?? "") === "1" ? user.id : null,
      name,
      num(formData.get("age")),
      String(formData.get("gender") ?? "") || null,
      address,
      String(formData.get("county") ?? "") || null,
      String(formData.get("area") ?? "") || null,
      num(formData.get("lat")),
      num(formData.get("lng")),
      String(formData.get("conditions") ?? "") || null,
      JSON.stringify({ tasks: tasks.length ? tasks : ["Meals", "Medication reminder", "Mobility", "Company"] }),
      String(formData.get("emergency_name") ?? "") || null,
      String(formData.get("emergency_phone") ?? "") || null,
      JSON.stringify(equipment),
      nowIso(),
    ],
  );
  revalidatePath("/client/recipients");
  revalidatePath("/client/new-shift");
  redirect("/client/recipients?saved=1");
}

export async function postShiftAction(formData: FormData) {
  const user = await requireRole("client", "agent");
  const db = getDb();
  const recipientId = String(formData.get("recipientId") ?? "");
  const recipient = await db.first<{
    id: string;
    client_id: string;
    agent_id: string | null;
    address: string;
    county: string | null;
    area: string | null;
    lat: number | null;
    lng: number | null;
  }>("SELECT * FROM care_recipients WHERE id = ?", [recipientId]);
  if (!recipient || (recipient.client_id !== user.id && recipient.agent_id !== user.id)) {
    redirect("/client/new-shift?error=Choose%20a%20care%20recipient");
  }

  const date = String(formData.get("date") ?? "");
  const startTime = String(formData.get("start_time") ?? "");
  const endTime = String(formData.get("end_time") ?? "");
  if (!date || !startTime || !endTime) {
    redirect("/client/new-shift?error=Set%20the%20date%20and%20times");
  }

  const startAt = nairobiIso(date, startTime);
  let endAt = nairobiIso(date, endTime);
  if (new Date(endAt) <= new Date(startAt)) endAt = addDays(endAt, 1);

  const rateCents = toCents(String(formData.get("rate") ?? "0"));
  if (rateCents <= 0) redirect("/client/new-shift?error=Set%20the%20caregiver%20rate");

  const weekdays = formData.getAll("weekdays").map((d) => Number(d)).filter((n) => !Number.isNaN(n));
  const weeks = Number(formData.get("repeat_weeks") ?? 0);

  let ids: string[] = [];
  try {
    ids = await postShift({
      clientId: recipient.client_id,
      postedBy: user.id,
      agentId: recipient.agent_id ?? (user.roles.includes("agent") ? user.id : null),
      careRecipientId: recipient.id,
      shiftType: String(formData.get("shift_type") ?? "hourly"),
      startAt,
      endAt,
      rateCents,
      genderPreference: String(formData.get("gender_preference") ?? "any"),
      skillsRequired: formData.getAll("skills").map(String),
      notes: String(formData.get("notes") ?? "") || undefined,
      address: recipient.address,
      county: recipient.county,
      area: recipient.area,
      lat: recipient.lat,
      lng: recipient.lng,
      mealsProvided: String(formData.get("meals") ?? "") === "on",
      sleepArrangement: String(formData.get("sleep_arrangement") ?? "") || null,
      sleepBreakMin: num(formData.get("sleep_break")),
      repeat: weeks > 0 && weekdays.length > 0 ? { weeks, weekdays } : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not post the shift";
    redirect(`/client/new-shift?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/client");
  redirect(`/client?posted=${ids.length}`);
}

export async function selectApplicantAction(formData: FormData) {
  const user = await requireRole("client", "agent", "coordinator", "admin");
  const shiftId = String(formData.get("shiftId") ?? "");
  const applicationId = String(formData.get("applicationId") ?? "");
  const result = await selectApplicant({ shiftId, applicationId, actorId: user.id });
  revalidatePath(`/client/shifts/${shiftId}`);
  if (!result.ok) {
    redirect(`/client/shifts/${shiftId}?error=${encodeURIComponent(result.error)}`);
  }
  redirect(`/client/shifts/${shiftId}?offered=1`);
}

export async function payNowAction(formData: FormData) {
  const user = await requireRole("client", "agent");
  const shiftId = String(formData.get("shiftId") ?? "");
  const shift = await getShift(getDb(), shiftId);
  if (!shift) redirect("/client?error=Shift%20not%20found");
  if (shift.status !== "awaiting_payment") {
    redirect(`/client/shifts/${shiftId}?error=This%20shift%20is%20not%20waiting%20for%20payment`);
  }
  let paymentId = "";
  try {
    const payment = await createStkCollection({
      shiftId,
      payerId: user.id,
      amountCents: shift.total_cents,
      phone: user.phone,
    });
    paymentId = payment.paymentId;
  } catch (error) {
    const message = error instanceof Error ? error.message : "M-Pesa request failed";
    redirect(`/client/shifts/${shiftId}?error=${encodeURIComponent(message)}`);
  }
  revalidatePath(`/client/shifts/${shiftId}`);
  redirect(`/client/shifts/${shiftId}?pay=${paymentId}`);
}

export async function payFromWalletAction(formData: FormData) {
  const user = await requireRole("agent");
  const shiftId = String(formData.get("shiftId") ?? "");
  const result = await payFromWallet({ shiftId, agentId: user.id });
  revalidatePath(`/client/shifts/${shiftId}`);
  revalidatePath("/client");
  if (!result.ok) {
    redirect(`/client/shifts/${shiftId}?error=${encodeURIComponent(result.error)}`);
  }
  redirect(`/client/shifts/${shiftId}?paid=wallet`);
}

/** Simulated wallet top-up, settled through the same ledger as real money. */
export async function topUpWalletAction(formData: FormData) {
  const user = await requireRole("agent");
  const db = getDb();
  const amount = toCents(String(formData.get("amount") ?? "0"));
  if (amount <= 0) redirect("/client?error=Enter%20a%20top-up%20amount");
  const paymentId = newId("pay");
  await db.run(
    `INSERT INTO payments (id, shift_id, user_id, kind, provider, amount_cents, status, receipt, created_at, updated_at)
     VALUES (?, NULL, ?, 'stk', 'simulator', ?, 'success', ?, ?, ?)`,
    [paymentId, user.id, amount, `TOP-${paymentId.slice(-6)}`, nowIso(), nowIso()],
  );
  await postEntry(db, {
    refType: "wallet_topup",
    refId: paymentId,
    memo: "Agent wallet top-up (simulated M-Pesa)",
    lines: [
      { account: ACCOUNTS.mpesaCash, direction: "debit", amountCents: amount },
      { account: agentWalletAccount(user.id), direction: "credit", amountCents: amount },
    ],
  });
  await db.run("UPDATE agent_profiles SET wallet_cents = wallet_cents + ? WHERE user_id = ?", [amount, user.id]);
  await audit({ actorId: user.id, action: "agent.wallet_topup", entity: "payment", entityId: paymentId });
  revalidatePath("/client");
  redirect("/client?topup=1");
}

export async function simulatePaymentAction(formData: FormData) {
  await requireRole("client", "agent");
  const paymentId = String(formData.get("paymentId") ?? "");
  const shiftId = String(formData.get("shiftId") ?? "");
  const outcome = String(formData.get("outcome") ?? "success") === "success" ? "success" : "cancelled";
  const result = await simulatePromptOutcome({ paymentId, outcome });
  revalidatePath(`/client/shifts/${shiftId}`);
  revalidatePath("/client");
  if (!result.ok) {
    redirect(`/client/shifts/${shiftId}?error=${encodeURIComponent(result.error)}`);
  }
  redirect(`/client/shifts/${shiftId}?settled=${outcome}`);
}

export async function approveShiftAction(formData: FormData) {
  const user = await requireRole("client", "agent", "coordinator", "admin");
  const shiftId = String(formData.get("shiftId") ?? "");
  const result = await approveShift({ shiftId, actorId: user.id });
  revalidatePath(`/client/shifts/${shiftId}`);
  revalidatePath("/client");
  if (!result.ok) {
    redirect(`/client/shifts/${shiftId}?error=${encodeURIComponent(result.error ?? "Could not approve")}`);
  }
  redirect(`/client/shifts/${shiftId}?approved=1`);
}

export async function cancelShiftAction(formData: FormData) {
  const user = await requireRole("client", "agent", "coordinator", "admin");
  const shiftId = String(formData.get("shiftId") ?? "");
  const reason = String(formData.get("reason") ?? "Cancelled by client");
  const result = await cancelShift({ shiftId, actorId: user.id, reason });
  revalidatePath(`/client/shifts/${shiftId}`);
  revalidatePath("/client");
  if (!result.ok) {
    redirect(`/client/shifts/${shiftId}?error=${encodeURIComponent(result.error ?? "Could not cancel")}`);
  }
  redirect(`/client/shifts/${shiftId}?cancelled=${result.refunded ? "refund" : "1"}`);
}

export async function rateAction(formData: FormData) {
  const user = await requireRole("client", "agent");
  const shiftId = String(formData.get("shiftId") ?? "");
  const rateeId = String(formData.get("rateeId") ?? "");
  const stars = Number(formData.get("stars") ?? 0);
  await rateShift({
    shiftId,
    raterId: user.id,
    rateeId,
    stars,
    comment: String(formData.get("comment") ?? "") || undefined,
  });
  revalidatePath(`/client/shifts/${shiftId}`);
  redirect(`/client/shifts/${shiftId}?rated=1`);
}
