"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { findJudge, loadState, openRound, upsertScores } from "@/lib/events";

export async function saveJudgeScores(token: string, participantId: string, formData: FormData) {
  const judge = await findJudge(token);
  if (!judge) redirect(`/judge/${token}`);
  const state = await loadState(judge.event_id);
  const round = state && openRound(state);
  if (!state || !round) redirect(`/judge/${token}?msg=${encodeURIComponent("No round is open right now.")}`);

  const crits = state.criteria.filter((c) => c.round_id === round.id);
  const entries: { criterionId: string; value: number }[] = [];
  for (const c of crits) {
    const raw = String(formData.get(`c_${c.id}`) ?? "").trim();
    if (raw === "") {
      redirect(`/judge/${token}?msg=${encodeURIComponent("Please fill in every criterion before saving.")}&p=${participantId}`);
    }
    entries.push({ criterionId: c.id, value: Number(raw) });
  }
  const err = await upsertScores(judge.event_id, judge.id, participantId, entries);
  revalidatePath(`/judge/${token}`);
  if (err) redirect(`/judge/${token}?msg=${encodeURIComponent(err)}&p=${participantId}`);
  redirect(`/judge/${token}?saved=${participantId}`);
}
