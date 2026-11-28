"use server";

import { revalidatePath } from "next/cache";
import { findJudge, loadState, openRound, upsertScores } from "@/lib/events";

export type SaveState = { status: "idle" | "saved" | "error"; message?: string; at?: number };

export async function saveJudgeScores(
  token: string,
  participantId: string,
  _prev: SaveState,
  formData: FormData
): Promise<SaveState> {
  const judge = await findJudge(token);
  if (!judge) return { status: "error", message: "This scoring link is not valid." };
  const state = await loadState(judge.event_id);
  const round = state && openRound(state);
  if (!state || !round) return { status: "error", message: "No round is open right now." };

  const crits = state.criteria.filter((c) => c.round_id === round.id);
  const entries: { criterionId: string; value: number }[] = [];
  for (const c of crits) {
    const raw = String(formData.get(`c_${c.id}`) ?? "").trim();
    if (raw === "") return { status: "error", message: "Please fill in every criterion before saving." };
    entries.push({ criterionId: c.id, value: Number(raw) });
  }
  const err = await upsertScores(judge.event_id, judge.id, participantId, entries);
  if (err) return { status: "error", message: err };
  revalidatePath(`/judge/${token}`);
  return { status: "saved", at: Date.now() };
}
