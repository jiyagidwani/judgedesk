import Link from "next/link";
import { baseUrl, loadStateByAdminToken, openRound } from "@/lib/events";
import { computeRound, fmt, participantsInRound } from "@/lib/scoring";
import {
  addParticipantAction,
  closeRoundAction,
  correctScoresAction,
  renameParticipantAction,
  withdrawAction,
} from "./actions";
import type { EventState, Round } from "@/lib/events";

export const dynamic = "force-dynamic";

function Leaderboard({ state, round, mode }: { state: EventState; round: Round; mode: "cut" | "advanced" | "none" }) {
  const res = computeRound(state, round);
  const cut = mode === "cut" ? round.advance_count : 0;
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Participant</th>
            <th className="num">Score /100</th>
            {state.judges.map((j) => (
              <th key={j.id} className="num">
                {j.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {res.rows.map((r) => (
            <tr key={r.participant.id} className={
                mode === "advanced"
                  ? r.participant.current_round_number > round.round_number
                    ? "advance"
                    : ""
                  : r.rank !== null && r.rank <= cut
                    ? "advance"
                    : ""
              }>
              <td>{r.rank ?? "–"}</td>
              <td>{r.participant.name}</td>
              <td className="num">{r.complete ? fmt(r.score) : <span className="chip warn">incomplete</span>}</td>
              {state.judges.map((j) => (
                <td key={j.id} className="num muted">
                  {fmt(r.perJudge[j.id])}
                </td>
              ))}
            </tr>
          ))}
          {res.rows.length === 0 && (
            <tr>
              <td colSpan={3 + state.judges.length} className="muted">
                No participants in this round.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default async function AdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const state = await loadStateByAdminToken(token);
  if (!state) {
    return (
      <main className="wrap narrow">
        <h1>Link not found</h1>
        <p className="muted">This admin link is not valid.</p>
      </main>
    );
  }

  const base = baseUrl();
  const open = openRound(state);
  const closedRounds = state.rounds.filter((r) => r.status === "closed");
  const finished = !open && closedRounds.length === state.rounds.length;
  const result = open ? computeRound(state, open) : null;
  const isLast = open ? open.round_number === state.rounds.length : false;
  const roundPeople = open ? participantsInRound(state, open) : [];
  const critsOf = (r: Round) => state.criteria.filter((c) => c.round_id === r.id);
  const scoreOf = (j: string, p: string, c: string) =>
    state.scores.find((s) => s.judge_id === j && s.participant_id === p && s.criterion_id === c)?.value;
  const withdrawn = state.participants.filter((p) => p.status === "withdrawn");

  return (
    <main className="wrap">
      <p className="eyebrow">Organizer</p>
      <h1>{state.event.name}</h1>
      <p className="muted">
        {state.rounds.map((r) => `${r.name}${r.advance_count ? ` (top ${r.advance_count} advance)` : ""}`).join("  →  ")}
      </p>

      {sp.ok && <div className="banner ok">{sp.ok}</div>}
      {sp.error && <div className="banner error">{sp.error}</div>}

      {finished && (
        <section className="card">
          <h2>Event finished</h2>
          <p className="muted">Final standings are below. All rounds are closed.</p>
        </section>
      )}

      {/* ----------------------------- current round ----------------------------- */}
      {open && result && (
        <>
          <section className="card">
            <div className="row between">
              <h2>
                {open.name} <span className="chip ok">open</span>
              </h2>
              <span className="muted">
                {result.totalMissing === 0
                  ? "All judges have finished scoring"
                  : `${result.missing.map((m) => `${m.judge.name}: ${m.count} left`).join(" · ")}`}
              </span>
            </div>

            <h3>Judge progress</h3>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Participant</th>
                    {state.judges.map((j) => (
                      <th key={j.id} className="num">
                        {j.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {roundPeople.map((person) => {
                    const r = result.rows.find((x) => x.participant.id === person.id)!;
                    return (
                    <tr key={r.participant.id}>
                      <td>{r.participant.name}</td>
                      {state.judges.map((j) => (
                        <td key={j.id} className="num">
                          {r.perJudge[j.id] !== null ? "✓" : <span className="muted">·</span>}
                        </td>
                      ))}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <h2>Leaderboard</h2>
            <p className="muted small">
              Each judge&apos;s total = every criterion as a % of its maximum, weighted, out of 100. The score shown is the average across
              judges. Participants who are not fully scored are shown as incomplete.
            </p>
            <Leaderboard state={state} round={open} mode={isLast ? "none" : "cut"} />

            {result.tieAtCutoff && (
              <div className="banner warn">
                There is a tie at the cut-off line. Choose who advances below.
              </div>
            )}

            <form action={closeRoundAction.bind(null, token, open.id)} className="closeform">
              {!isLast ? (
                <>
                  <h3>Who goes through to {state.rounds[open.round_number]?.name}?</h3>
                  <p className="muted small">
                    The top {open.advance_count} are ticked. Change the ticks if you need to.
                  </p>
                  <div className="checks">
                    {result.rows.map((r) => (
                      <label key={r.participant.id} className="check">
                        <input
                          type="checkbox"
                          name="advance"
                          value={r.participant.id}
                          defaultChecked={r.rank !== null && r.rank <= open.advance_count && !result.tieAtCutoff}
                        />
                        <span>
                          {r.rank ?? "–"}. {r.participant.name}
                          {r.complete ? ` · ${fmt(r.score)}` : " · incomplete"}
                        </span>
                      </label>
                    ))}
                  </div>
                </>
              ) : (
                <p className="muted small">This is the final round. Closing it finishes the event.</p>
              )}
              {result.totalMissing > 0 && (
                <label className="check warn">
                  <input type="checkbox" required />
                  <span>
                    Some scores are missing ({result.missing.map((m) => `${m.judge.name}: ${m.count}`).join(", ")}). Close anyway.
                  </span>
                </label>
              )}
              <button type="submit">{isLast ? "Close final round" : `Close ${open.name} and advance`}</button>
            </form>
          </section>

          <section className="card">
            <h2>Edit participants</h2>
            <form action={addParticipantAction.bind(null, token)} className="row">
              <input name="names" placeholder="Add on-the-spot registrations (comma separated)" required />
              <button type="submit">Add</button>
            </form>
            <p className="muted small">New people join {open.name} and appear on every judge&apos;s page straight away.</p>

            <div className="plist">
              {roundPeople.map((p) => (
                <div key={p.id} className="prow">
                  <form action={renameParticipantAction.bind(null, token, p.id)} className="row grow">
                    <input name="name" defaultValue={p.name} aria-label="Participant name" />
                    <button type="submit" className="ghost">
                      Rename
                    </button>
                  </form>
                  <form action={withdrawAction.bind(null, token, p.id, true)}>
                    <button type="submit" className="ghost danger">
                      Withdraw
                    </button>
                  </form>
                  <details className="scores">
                    <summary>Scores</summary>
                    <form action={correctScoresAction.bind(null, token, p.id)}>
                      {state.judges.map((j) => (
                        <div key={j.id} className="jrow">
                          <strong>{j.name}</strong>
                          {critsOf(open).map((c) => (
                            <label key={c.id}>
                              <small>{c.name}</small>
                              <input
                                type="number"
                                step="0.5"
                                min={0}
                                max={c.max_score}
                                name={`s_${j.id}_${c.id}`}
                                defaultValue={scoreOf(j.id, p.id, c.id)}
                                placeholder="–"
                              />
                            </label>
                          ))}
                        </div>
                      ))}
                      <button type="submit">Save corrections</button>
                    </form>
                  </details>
                </div>
              ))}
            </div>
            {withdrawn.length > 0 && (
              <>
                <h3>Withdrawn</h3>
                <div className="plist">
                  {withdrawn.map((p) => (
                    <div key={p.id} className="prow">
                      <span className="grow muted">{p.name}</span>
                      <form action={withdrawAction.bind(null, token, p.id, false)}>
                        <button type="submit" className="ghost">
                          Reinstate
                        </button>
                      </form>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* ----------------------------- closed rounds ----------------------------- */}
      {closedRounds.length > 0 && (
        <section className="card">
          <h2>Results of closed rounds</h2>
          {closedRounds.map((r) => (
            <details key={r.id} open={finished && r.round_number === state.rounds.length}>
              <summary>
                {r.name}
              </summary>
              <Leaderboard state={state} round={r} mode="advanced" />
            </details>
          ))}
        </section>
      )}

      {/* ----------------------------- links ----------------------------- */}
      <section className="card">
        <h2>Judge links</h2>
        <p className="muted small">Send each judge their own link. Anyone with a link can score as that judge.</p>
        <div className="tablewrap">
          <table>
            <tbody>
              {state.judges.map((j) => (
                <tr key={j.id}>
                  <td>{j.name}</td>
                  <td>
                    <Link href={`/judge/${j.token}`} className="mono">
                      {base}/judge/{j.token}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
