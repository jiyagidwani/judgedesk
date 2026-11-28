import { findJudge, loadState, openRound } from "@/lib/events";
import { participantsInRound } from "@/lib/scoring";
import { saveJudgeScores } from "./actions";

export const dynamic = "force-dynamic";

export default async function JudgePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ msg?: string; saved?: string; p?: string }>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const judge = await findJudge(token);
  if (!judge) {
    return (
      <main className="wrap narrow">
        <h1>Link not found</h1>
        <p className="muted">This scoring link is not valid. Ask the organizer for your link.</p>
      </main>
    );
  }
  const state = (await loadState(judge.event_id))!;
  const round = openRound(state);

  if (!round) {
    return (
      <main className="wrap narrow">
        <p className="eyebrow">{state.event.name}</p>
        <h1>Scoring is closed</h1>
        <p className="muted">There is no round open right now. Thank you, {judge.name}!</p>
      </main>
    );
  }

  const crits = state.criteria.filter((c) => c.round_id === round.id);
  const people = participantsInRound(state, round);
  const mine = new Map<string, number>();
  for (const s of state.scores) if (s.judge_id === judge.id) mine.set(`${s.participant_id}|${s.criterion_id}`, s.value);
  const done = (pid: string) => crits.length > 0 && crits.every((c) => mine.has(`${pid}|${c.id}`));
  const doneCount = people.filter((p) => done(p.id)).length;

  return (
    <main className="wrap narrow">
      <p className="eyebrow">{state.event.name}</p>
      <h1>
        {round.name} <span className="muted">· Judge {judge.name}</span>
      </h1>
      <p className="muted">
        Score each performance on every criterion, then tap Save. You can change your scores until the organizer closes the round.
        Your scores are private to you.
      </p>
      <div className="progress">
        <div className="bar">
          <span style={{ width: people.length ? `${(doneCount / people.length) * 100}%` : "0%" }} />
        </div>
        <span>
          {doneCount} of {people.length} scored
        </span>
      </div>

      {sp.msg && <div className="banner error">{sp.msg}</div>}

      {people.length === 0 && <p className="muted">No participants in this round yet.</p>}

      {people.map((p) => (
        <form key={p.id} action={saveJudgeScores.bind(null, token, p.id)} className="card">
          <div className="row between">
            <h2>{p.name}</h2>
            {done(p.id) ? <span className="chip ok">✓ scored</span> : <span className="chip">to score</span>}
          </div>
          {sp.saved === p.id && <div className="banner ok">Saved.</div>}
          <div className="grid-crit">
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
                  defaultValue={mine.get(`${p.id}|${c.id}`)}
                  placeholder="–"
                />
              </label>
            ))}
          </div>
          <button type="submit">{done(p.id) ? "Update scores" : "Save scores"}</button>
        </form>
      ))}
    </main>
  );
}
