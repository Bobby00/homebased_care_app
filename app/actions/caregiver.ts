"use server";

import { revalidatePath } from "@/lib/nav";
import { redirect } from "@/lib/nav";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { addDocument } from "@/lib/documents";
import { audit } from "@/lib/notify";
import { reportIncident, submitWellbeing } from "@/lib/safety";
import {
  acceptOffer,
  applyToShift,
  clockIn,
  clockOut,
  declineOffer,
  withdrawApplication,
  type Vitals,
} from "@/lib/shifts";
import { nowIso, toCents } from "@/lib/utils";

function num(value: FormDataEntryValue | null): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export async function saveCaregiverProfile(formData: FormData) {
  const user = await requireRole("caregiver");
  const db = getDb();
  const name = String(formData.get("name") ?? "").trim();
  const skills = formData.getAll("skills").map(String);
  const days = formData.getAll("days").map((d) => Number(d));

  await db.run(
    `UPDATE caregiver_profiles SET gender = ?, bio = ?, skills = ?, languages = ?, county = ?,
       area = ?, lat = ?, lng = ?, hourly_rate_cents = ?, available_days = ?, available_from = ?,
       available_to = ? WHERE user_id = ?`,
    [
      String(formData.get("gender") ?? "") || null,
      String(formData.get("bio") ?? "") || null,
      JSON.stringify(skills),
      JSON.stringify(formData.getAll("languages").map(String)),
      String(formData.get("county") ?? "") || null,
      String(formData.get("area") ?? "") || null,
      num(formData.get("lat")),
      num(formData.get("lng")),
      toCents(String(formData.get("rate") ?? "0")),
      JSON.stringify(days),
      String(formData.get("available_from") ?? "") || null,
      String(formData.get("available_to") ?? "") || null,
      user.id,
    ],
  );
  if (name.length >= 2) {
    await db.run("UPDATE users SET name = ? WHERE id = ?", [name, user.id]);
  }
  await audit({ actorId: user.id, action: "caregiver.profile_updated", entity: "user", entityId: user.id });
  revalidatePath("/caregiver/profile");
  redirect("/caregiver/profile?saved=1");
}

export async function uploadDocument(formData: FormData) {
  const user = await requireRole("caregiver", "agent");
  const type = String(formData.get("type") ?? "");
  if (!type) redirect("/caregiver/profile?error=Choose%20a%20document%20type");

  const file = formData.get("file");
  let content: string | undefined;
  let fileName: string | undefined;
  let mime: string | undefined;
  let size: number | undefined;

  if (file instanceof File && file.size > 0) {
    if (file.size > 700_000) {
      redirect("/caregiver/profile?error=File%20must%20be%20under%20700KB%20-%20compress%20the%20photo%20and%20retry");
    }
    const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    if (!allowed.includes(file.type)) {
      redirect("/caregiver/profile?error=Upload%20a%20JPG%2C%20PNG%20or%20PDF");
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    content = `data:${file.type};base64,${buffer.toString("base64")}`;
    fileName = file.name;
    mime = file.type;
    size = file.size;
  } else {
    redirect("/caregiver/profile?error=Attach%20a%20file%20to%20upload");
  }

  await addDocument({
    ownerId: user.id,
    type,
    fileName,
    mime,
    sizeBytes: size,
    content,
    expiresAt: String(formData.get("expires_at") ?? "") || null,
  });
  revalidatePath("/caregiver/profile");
  revalidatePath("/coordinator/queue");
  redirect("/caregiver/profile?uploaded=1");
}

export async function signAgreement() {
  const user = await requireRole("caregiver");
  const db = getDb();
  await db.run("UPDATE caregiver_profiles SET agreement_signed_at = ? WHERE user_id = ?", [
    nowIso(),
    user.id,
  ]);
  await audit({ actorId: user.id, action: "agreement.signed", entity: "user", entityId: user.id });
  revalidatePath("/caregiver/profile");
  redirect("/caregiver/profile?signed=1");
}

export async function wellbeingCheckIn(formData: FormData) {
  const user = await requireRole("caregiver");
  const score = Number(formData.get("score") ?? 0);
  if (score >= 1 && score <= 5) {
    await submitWellbeing({
      caregiverId: user.id,
      score,
      comment: String(formData.get("comment") ?? "") || undefined,
    });
  }
  revalidatePath("/caregiver");
  redirect("/caregiver?checkin=1");
}

export async function applyForShift(formData: FormData) {
  const user = await requireRole("caregiver");
  const shiftId = String(formData.get("shiftId") ?? "");
  const result = await applyToShift({
    shiftId,
    caregiverId: user.id,
    note: String(formData.get("note") ?? "") || undefined,
  });
  revalidatePath(`/caregiver/shifts/${shiftId}`);
  revalidatePath("/caregiver/shifts");
  if (!result.ok) {
    redirect(`/caregiver/shifts/${shiftId}?error=${encodeURIComponent(result.error)}`);
  }
  redirect(`/caregiver/shifts/${shiftId}?applied=1`);
}

export async function acceptOfferAction(formData: FormData) {
  const user = await requireRole("caregiver");
  const applicationId = String(formData.get("applicationId") ?? "");
  const result = await acceptOffer({ applicationId, caregiverId: user.id });
  revalidatePath("/caregiver");
  revalidatePath("/caregiver/offers");
  if (!result.ok) {
    redirect(`/caregiver?error=${encodeURIComponent(result.error)}`);
  }
  redirect(`/caregiver?accepted=1&shift=${result.shiftId}`);
}

export async function declineOfferAction(formData: FormData) {
  const user = await requireRole("caregiver");
  const applicationId = String(formData.get("applicationId") ?? "");
  await declineOffer({ applicationId, caregiverId: user.id });
  revalidatePath("/caregiver");
  redirect("/caregiver?declined=1");
}

export async function withdrawApplicationAction(formData: FormData) {
  const user = await requireRole("caregiver");
  const applicationId = String(formData.get("applicationId") ?? "");
  await withdrawApplication({ applicationId, caregiverId: user.id });
  revalidatePath("/caregiver/shifts");
  redirect("/caregiver/shifts?withdrawn=1");
}

export async function clockInAction(formData: FormData) {
  const user = await requireRole("caregiver");
  const shiftId = String(formData.get("shiftId") ?? "");
  const result = await clockIn({
    shiftId,
    caregiverId: user.id,
    lat: num(formData.get("lat")),
    lng: num(formData.get("lng")),
  });
  revalidatePath("/caregiver");
  if (!result.ok) {
    redirect(`/caregiver/visit/${shiftId}?error=${encodeURIComponent(result.error)}`);
  }
  redirect(`/caregiver/visit/${shiftId}?in=1`);
}

export async function clockOutAction(formData: FormData) {
  const user = await requireRole("caregiver");
  const shiftId = String(formData.get("shiftId") ?? "");
  const checked = new Set(formData.getAll("task").map(String));
  const labels = formData.getAll("tasklabel").map(String);
  const checklist: Record<string, boolean> = {};
  labels.forEach((label, index) => {
    checklist[label] = checked.has(String(index));
  });

  const vitals: Vitals = {
    bp_systolic: num(formData.get("bp_systolic")),
    bp_diastolic: num(formData.get("bp_diastolic")),
    rbs: num(formData.get("rbs")),
    spo2: num(formData.get("spo2")),
    temp: num(formData.get("temp")),
    pulse: num(formData.get("pulse")),
  };

  const result = await clockOut({
    shiftId,
    caregiverId: user.id,
    checklist,
    vitals,
    notes: String(formData.get("notes") ?? "") || undefined,
  });
  revalidatePath("/caregiver");
  revalidatePath(`/caregiver/visit/${shiftId}`);
  if (!result.ok) {
    redirect(`/caregiver/visit/${shiftId}?error=${encodeURIComponent(result.error)}`);
  }
  redirect(`/caregiver/visit/${shiftId}?done=1`);
}

export async function sosAction(formData: FormData) {
  const user = await requireRole("caregiver");
  const shiftId = String(formData.get("shiftId") ?? "");
  await reportIncident({
    reporterId: user.id,
    shiftId,
    type: "sos",
    sos: true,
    details: String(formData.get("details") ?? "SOS triggered from an active shift."),
  });
  redirect(`/caregiver/visit/${shiftId}?sos=1`);
}

export async function reportIncidentAction(formData: FormData) {
  const user = await requireRole("caregiver", "client", "agent");
  const shiftId = String(formData.get("shiftId") ?? "") || null;
  const type = String(formData.get("type") ?? "other");
  await reportIncident({
    reporterId: user.id,
    shiftId,
    type,
    details: String(formData.get("details") ?? ""),
    severity: String(formData.get("severity") ?? "normal") === "urgent" ? "urgent" : "normal",
  });
  const back = String(formData.get("back") ?? "/caregiver");
  redirect(`${back}?reported=1`);
}
