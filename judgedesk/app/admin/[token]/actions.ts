"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  addParticipants,
  closeRound,
  loadStateByAdminToken,
  renameParticipant,
  setWithdrawn,
  upsertScores,
} from "@/lib/events";

async function mustEvent(token: string) {
  const state = await loadStateByAdminToken(token);
  if (!state) redirect("/");
  return state;
}

const back = (token: string, msg?: string, kind: "ok" | "error" = "ok") =>
  redirect(`/admin/${token}${msg ? `?${kind}=${encodeURIComponent(msg)}` : ""}`);

export async function addParticipantAction(token: string, formData: FormData) {
  const state = await mustEvent(token);
  const names = String(formData.get("names") ?? "").split(/[\n,]+/);
  const r = await addParticipants(state.event.id, names);
  revalidatePath(`/admin/${token}`);
  if (r.error) back(token, r.error, "error");
  const parts = [];
  if (r.added.length) parts.push(`Added ${r.added.join(", ")}.`);
  if (r.skipped.length) parts.push(`Already listed: ${r.skipped.join(", ")}.`);
  back(token, parts.join(" ") || undefined);
}

export async function renameParticipantAction(token: string, participantId: string, formData: FormData) {
  const state = await mustEvent(token);
  await renameParticipant(state.event.id, participantId, String(formData.get("name") ?? ""));
  revalidatePath(`/admin/${token}`);
  back(token, "Name updated.");
}

export async function withdrawAction(token: string, participantId: string, withdrawn: boolean) {
  const state = await mustEvent(token);
  await setWithdrawn(state.event.id, participantId, withdrawn);
  revalidatePath(`/admin/${token}`);
  back(token, withdrawn ? "Participant withdrawn." : "Participant reinstated.");
}

/** Organizer correction: any judge's score for one participant, in the open round. */
export async function correctScoresAction(token: string, participantId: string, formData: FormData) {
  const state = await mustEvent(token);
  const byJudge = new Map<string, { criterionId: string; value: number }[]>();
  for (const [k, v] of formData.entries()) {
    const m = /^s_([0-9a-f-]{36})_([0-9a-f-]{36})$/.exec(k);
    const raw = String(v).trim();
    if (!m || raw === "") continue;
    const list = byJudge.get(m[1]) ?? [];
    list.push({ criterionId: m[2], value: Number(raw) });
    byJudge.set(m[1], list);
  }
  for (const [judgeId, entries] of byJudge) {
    const err = await upsertScores(state.event.id, judgeId, participantId, entries);
    if (err) back(token, err, "error");
  }
  revalidatePath(`/admin/${token}`);
  back(token, "Scores saved.");
}

export async function closeRoundAction(token: string, roundId: string, formData: FormData) {
  const state = await mustEvent(token);
  const ids = formData.getAll("advance").map(String);
  const err = await closeRound(state.event.id, roundId, ids);
  revalidatePath(`/admin/${token}`);
  if (err) back(token, err, "error");
  back(token, "Round closed.");
}
