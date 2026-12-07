"use server";

import { revalidatePath } from "@/lib/nav";
import { redirect } from "@/lib/nav";
import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { reviewDocument } from "@/lib/documents";
import { audit } from "@/lib/notify";
import { markRefundOwed, payOutShift, runPayoutBatch } from "@/lib/payments";
import { getOrg } from "@/lib/rules";
import { resolveIncident } from "@/lib/safety";
import { cancelShift, selectApplicant } from "@/lib/shifts";
import { newId, nowIso, toCents } from "@/lib/utils";

export async function reviewCaregiverAction(formData: FormData) {
  const staff = await requireStaff();
  const db = getDb();
  const caregiverId = String(formData.get("caregiverId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const note = String(formData.get("note") ?? "") || null;

  if (decision === "approve") {
    const docs = await db.all<{ status: string; type: string }>(
      "SELECT status, type FROM documents WHERE owner_id = ?",
      [caregiverId],
    );
    const approvedTypes = new Set(docs.filter((d) => d.status === "approved").map((d) => d.type));
    const required = ["national_id", "good_conduct", "training", "cv", "reference", "agreement"];
    const missing = required.filter((t) => !approvedTypes.has(t));
    if (missing.length > 0) {
      redirect(
        `/coordinator/queue?error=${encodeURIComponent(`Cannot approve: ${missing.join(", ")} not approved`)}`,
      );
    }
    await db.run(
      "UPDATE caregiver_profiles SET status = 'active', approved_by = ?, approved_at = ?, rejection_reason = NULL WHERE user_id = ?",
      [staff.id, nowIso(), caregiverId],
    );
    await db.run("DELETE FROM user_roles WHERE user_id = ? AND role = 'caregiver'", [caregiverId]);
    await db.run("INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, 'caregiver')", [caregiverId]);
  } else {
    await db.run(
      "UPDATE caregiver_profiles SET status = 'rejected', rejection_reason = ?, approved_by = ? WHERE user_id = ?",
      [note, staff.id, caregiverId],
    );
  }

  const { notify } = await import("@/lib/notify");
  await notify({
    userId: caregiverId,
    title: decision === "approve" ? "You are approved to take shifts" : "Application needs attention",
    body: note ?? undefined,
    link: "/caregiver",
    sms: true,
  });
  await audit({
    actorId: staff.id,
    action: `caregiver.${decision}`,
    entity: "user",
    entityId: caregiverId,
    detail: note ?? undefined,
  });
  revalidatePath("/coordinator/queue");
  redirect("/coordinator/queue?reviewed=1");
}

export async function reviewAgentAction(formData: FormData) {
  const staff = await requireStaff();
  const db = getDb();
  const agentId = String(formData.get("agentId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  await db.run(
    "UPDATE agent_profiles SET status = ?, approved_by = ?, approved_at = ?, rejection_reason = ? WHERE user_id = ?",
    [
      decision === "approve" ? "active" : "rejected",
      staff.id,
      nowIso(),
      String(formData.get("note") ?? "") || null,
      agentId,
    ],
  );
  const { notify } = await import("@/lib/notify");
  await notify({
    userId: agentId,
    title: decision === "approve" ? "Agent account approved" : "Agent application rejected",
    body: String(formData.get("note") ?? "") || undefined,
    sms: true,
  });
  await audit({ actorId: staff.id, action: `agent.${decision}`, entity: "user", entityId: agentId });
  revalidatePath("/coordinator/queue");
  redirect("/coordinator/queue?reviewed=1");
}

export async function reviewDocumentAction(formData: FormData) {
  const staff = await requireStaff();
  await reviewDocument({
    documentId: String(formData.get("documentId") ?? ""),
    reviewerId: staff.id,
    decision: String(formData.get("decision") ?? "approved") === "rejected" ? "rejected" : "approved",
    note: String(formData.get("note") ?? "") || undefined,
    expiresAt: String(formData.get("expires_at") ?? "") || null,
  });
  revalidatePath("/coordinator/queue");
  redirect("/coordinator/queue?reviewed=1");
}

export async function assignCaregiverAction(formData: FormData) {
  const staff = await requireStaff();
  const shiftId = String(formData.get("shiftId") ?? "");
  const applicationId = String(formData.get("applicationId") ?? "");
  const result = await selectApplicant({ shiftId, applicationId, actorId: staff.id });
  revalidatePath(`/coordinator/shifts/${shiftId}`);
  if (!result.ok) {
    redirect(`/coordinator/shifts/${shiftId}?error=${encodeURIComponent(result.error)}`);
  }
  redirect(`/coordinator/shifts/${shiftId}?offered=1`);
}

export async function coordinatorCancelShiftAction(formData: FormData) {
  const staff = await requireStaff();
  const shiftId = String(formData.get("shiftId") ?? "");
  const result = await cancelShift({
    shiftId,
    actorId: staff.id,
    reason: String(formData.get("reason") ?? "Cancelled by coordinator"),
  });
  revalidatePath(`/coordinator/shifts/${shiftId}`);
  revalidatePath("/coordinator");
  if (!result.ok) {
    redirect(`/coordinator/shifts/${shiftId}?error=${encodeURIComponent(result.error ?? "Could not cancel")}`);
  }
  redirect(`/coordinator/shifts/${shiftId}?cancelled=1`);
}

export async function payoutShiftAction(formData: FormData) {
  const staff = await requireStaff();
  const shiftId = String(formData.get("shiftId") ?? "");
  const result = await payOutShift({ shiftId, actorId: staff.id });
  revalidatePath("/coordinator/money");
  if (!result.ok) {
    redirect(`/coordinator/money?error=${encodeURIComponent(result.error ?? "Payout failed")}`);
  }
  redirect("/coordinator/money?paid=1");
}

export async function runPayoutBatchAction() {
  const staff = await requireStaff();
  const result = await runPayoutBatch(staff.id);
  revalidatePath("/coordinator/money");
  redirect(`/coordinator/money?batch=${result.paid}&total=${result.total}`);
}

export async function resolveIncidentAction(formData: FormData) {
  const staff = await requireStaff();
  await resolveIncident({
    id: String(formData.get("incidentId") ?? ""),
    actorId: staff.id,
    note: String(formData.get("note") ?? "Handled"),
  });
  revalidatePath("/coordinator/incidents");
  redirect("/coordinator/incidents?resolved=1");
}

export async function recordRefundAction(formData: FormData) {
  const staff = await requireStaff();
  const result = await markRefundOwed(String(formData.get("paymentId") ?? ""), staff.id);
  revalidatePath("/coordinator/money");
  if (!result.ok) {
    redirect(`/coordinator/money?error=${encodeURIComponent(result.error)}`);
  }
  redirect("/coordinator/money?refunded=1");
}

export async function saveSettingsAction(formData: FormData) {
  const staff = await requireStaff();
  const db = getDb();
  const org = await getOrg(db);
  await db.run(
    `UPDATE organizations SET fee_bps = ?, max_hours_day = ?, max_hours_week = ?, min_rest_hours = ?,
       travel_buffer_min = ?, geofence_m = ?, offer_window_min = ?, auto_approve_hours = ?,
       instant_pay_fee_cents = ? WHERE id = ?`,
    [
      Math.round(Number(formData.get("fee_pct") ?? 0) * 100),
      Number(formData.get("max_hours_day") ?? org.max_hours_day),
      Number(formData.get("max_hours_week") ?? org.max_hours_week),
      Number(formData.get("min_rest_hours") ?? org.min_rest_hours),
      Number(formData.get("travel_buffer_min") ?? org.travel_buffer_min),
      Number(formData.get("geofence_m") ?? org.geofence_m),
      Number(formData.get("offer_window_min") ?? org.offer_window_min),
      Number(formData.get("auto_approve_hours") ?? org.auto_approve_hours),
      toCents(String(formData.get("instant_pay_fee") ?? "0")),
      org.id,
    ],
  );
  await audit({ actorId: staff.id, action: "org.settings_updated", entity: "organization", entityId: org.id });
  revalidatePath("/coordinator/settings");
  redirect("/coordinator/settings?saved=1");
}

/** Coordinator can add a caregiver to the roster without self-registration. */
export async function createStaffNoteAction(formData: FormData) {
  const staff = await requireStaff();
  const db = getDb();
  await db.run(
    "INSERT INTO audit_log (id, actor_id, action, entity, entity_id, detail, created_at) VALUES (?,?,?,?,?,?,?)",
    [
      newId("aud"),
      staff.id,
      "coordinator.note",
      "user",
      String(formData.get("userId") ?? ""),
      String(formData.get("note") ?? ""),
      nowIso(),
    ],
  );
  revalidatePath("/coordinator/queue");
  redirect("/coordinator/queue?noted=1");
}
