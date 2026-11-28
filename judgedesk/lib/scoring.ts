import type { EventState, Judge, Participant, Round } from "./events";

export type Row = {
  participant: Participant;
  perJudge: Record<string, number | null>;
  complete: boolean;
  score: number | null;
  rank: number | null;
};

export type RoundResult = {
  rows: Row[];
  /** true when the participant at the cut-off line has the same score as the next one */
  tieAtCutoff: boolean;
  /** judges who still have participants left to score */
  missing: { judge: Judge; count: number }[];
  totalMissing: number;
};

const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/**
 * One judge's total for one participant, out of 100:
 * sum(score / max * weight) / sum(weights) * 100.
 * Returns null if any criterion is unscored.
 */
export function judgeTotal(
  crits: { id: string; max_score: number; weight: number }[],
  get: (criterionId: string) => number | undefined
): number | null {
  if (crits.length === 0) return null;
  let num = 0;
  let den = 0;
  for (const c of crits) {
    const v = get(c.id);
    if (v === undefined) return null;
    num += (v / c.max_score) * c.weight;
    den += c.weight;
  }
  return (num / den) * 100;
}

/** Everyone who took part in this round (advanced into it, not withdrawn). */
export function participantsInRound(state: EventState, round: Round): Participant[] {
  return state.participants.filter(
    (p) => p.status === "active" && p.current_round_number >= round.round_number
  );
}

export function computeRound(state: EventState, round: Round): RoundResult {
  const crits = state.criteria.filter((c) => c.round_id === round.id);
  const people = participantsInRound(state, round);
  const key = (j: string, p: string, c: string) => `${j}|${p}|${c}`;
  const map = new Map<string, number>();
  for (const s of state.scores) map.set(key(s.judge_id, s.participant_id, s.criterion_id), s.value);

  const rows: Row[] = people.map((participant) => {
    const perJudge: Record<string, number | null> = {};
    for (const j of state.judges) {
      perJudge[j.id] = judgeTotal(crits, (cid) => map.get(key(j.id, participant.id, cid)));
    }
    const totals = state.judges.map((j) => perJudge[j.id]);
    const complete = totals.length > 0 && totals.every((t) => t !== null);
    const score = complete
      ? (totals as number[]).reduce((a, b) => a + b, 0) / totals.length
      : null;
    return { participant, perJudge, complete, score, rank: null };
  });

  const ranked = rows
    .filter((r) => r.complete)
    .sort((a, b) => b.score! - a.score! || a.participant.name.localeCompare(b.participant.name));
  ranked.forEach((r, i) => {
    r.rank = i > 0 && same(r.score!, ranked[i - 1].score!) ? ranked[i - 1].rank : i + 1;
  });
  const incomplete = rows
    .filter((r) => !r.complete)
    .sort((a, b) => a.participant.name.localeCompare(b.participant.name));

  const n = round.advance_count;
  const tieAtCutoff = n > 0 && ranked.length > n && same(ranked[n - 1].score!, ranked[n].score!);

  const missing = state.judges
    .map((judge) => ({
      judge,
      count: rows.filter((r) => r.perJudge[judge.id] === null).length,
    }))
    .filter((m) => m.count > 0);

  return {
    rows: [...ranked, ...incomplete],
    tieAtCutoff,
    missing,
    totalMissing: missing.reduce((a, m) => a + m.count, 0),
  };
}

export const fmt = (n: number | null) => (n === null ? "–" : n.toFixed(2));
