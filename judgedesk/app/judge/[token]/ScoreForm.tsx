"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { saveJudgeScores, type SaveState } from "./actions";

type Crit = { id: string; name: string; max_score: number };

export default function ScoreForm({
  token,
  participantId,
  name,
  done,
  crits,
  values,
}: {
  token: string;
  participantId: string;
  name: string;
  done: boolean;
  crits: Crit[];
  values: Record<string, number | undefined>;
}) {
  const [state, action, pending] = useActionState(
    saveJudgeScores.bind(null, token, participantId),
    { status: "idle" } as SaveState
  );
  const router = useRouter();
  // after every successful save, re-read the page data so chips and progress update without a manual reload
  useEffect(() => {
    if (state.status === "saved") router.refresh();
  }, [state, router]);
  // remount the inputs when saved values change so they always show what is stored
  const inputsKey = crits.map((c) => values[c.id] ?? "").join("|");

  return (
    <form action={action} className="card">
      <div className="row between">
        <h2>{name}</h2>
        {done ? <span className="chip ok">✓ scored</span> : <span className="chip">to score</span>}
      </div>
      {state.status === "saved" && !pending && <div className="banner ok">Saved ✓</div>}
      {state.status === "error" && !pending && <div className="banner error">{state.message}</div>}
      <div className="grid-crit" key={inputsKey}>
        {crits.map((c) => (
          <label key={c.id}>
            <span>
              {c.name} <small className="muted">/ {c.max_score}</small>
            </span>
            <input
              type="number"
              name={`c_${c.id}`}
              inputMode="decimal"
              step="0.5"
              min={0}
              max={c.max_score}
              defaultValue={values[c.id]}
              placeholder="–"
            />
          </label>
        ))}
      </div>
      <button type="submit" disabled={pending}>
        {pending ? "Saving…" : done ? "Update scores" : "Save scores"}
      </button>
    </form>
  );
}
