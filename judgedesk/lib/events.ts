import { randomBytes } from "crypto";
import { query, tx } from "./db";

export type Round = {
  id: string;
  event_id: string;
  round_number: number;
  name: string;
  advance_count: number;
  status: "pending" | "open" | "closed";
};
export type Criterion = {
  id: string;
  round_id: string;
  position: number;
  name: string;
  max_score: number;
  weight: number;
};
export type Judge = { id: string; event_id: string; name: string; token: string };
export type Participant = {
  id: string;
  event_id: string;
  name: string;
  status: "active" | "withdrawn";
  current_round_number: number;
};
export type Score = { judge_id: string; participant_id: string; criterion_id: string; value: number };
export type EventState = {
  event: { id: string; name: string; admin_token: string };
  rounds: Round[];
  criteria: Criterion[];
  judges: Judge[];
  participants: Participant[];
  scores: Score[];
};

const token = () => randomBytes(12).toString("hex");
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function baseUrl(): string {
  if (process.env.NEXT_PUBLIC_BASE_URL) return process.env.NEXT_PUBLIC_BASE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

/* ------------------------------ create ------------------------------ */

export type CreateEventInput = {
  name: string;
  rounds: {
    name: string;
    advance_count: number;
    criteria: { name: string; max_score: number; weight: number }[];
  }[];
  judges: string[];
  participants: string[];
};

export async function createEvent(input: CreateEventInput) {
  return tx(async (c) => {
    const adminToken = token();
    const ev = await c.query(
      "insert into events (name, admin_token) values ($1, $2) returning id",
      [clean(input.name), adminToken]
    );
    const eventId: string = ev.rows[0].id;

    for (let i = 0; i < input.rounds.length; i++) {
      const r = input.rounds[i];
      const ins = await c.query(
        `insert into rounds (event_id, round_number, name, advance_count, status)
         values ($1, $2, $3, $4, $5) returning id`,
        [eventId, i + 1, clean(r.name), r.advance_count, i === 0 ? "open" : "pending"]
      );
      const roundId: string = ins.rows[0].id;
      for (let k = 0; k < r.criteria.length; k++) {
        const cr = r.criteria[k];
        await c.query(
          "insert into criteria (round_id, position, name, max_score, weight) values ($1, $2, $3, $4, $5)",
          [roundId, k, clean(cr.name), cr.max_score, cr.weight]
        );
      }
    }

    const judges: { name: string; token: string }[] = [];
    for (const name of input.judges.map(clean).filter(Boolean)) {
      const t = token();
      await c.query("insert into judges (event_id, name, token) values ($1, $2, $3)", [eventId, name, t]);
      judges.push({ name, token: t });
    }

    const names = dedupe(input.participants.map(clean).filter(Boolean));
    for (const name of names) {
      await c.query("insert into participants (event_id, name, current_round_number) values ($1, $2, 1)", [
        eventId,
        name,
      ]);
    }
    return { eventId, adminToken, judges, participantCount: names.length };
  });
}

function dedupe(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of names) {
    const k = n.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(n);
    }
  }
  return out;
}

/* ------------------------------ read ------------------------------ */

/** Accepts an event id, an admin token, or a full admin link. */
export async function resolveEventId(ref: string): Promise<string | null> {
  const s = ref.trim().replace(/\/+$/, "");
  const last = s.split("/").pop() ?? s;
  if (UUID.test(last)) {
    const r = await query<{ id: string }>("select id from events where id = $1", [last]);
    return r[0]?.id ?? null;
  }
  const r = await query<{ id: string }>("select id from events where admin_token = $1", [last]);
  return r[0]?.id ?? null;
}

export async function loadState(eventId: string): Promise<EventState | null> {
  const ev = await query<EventState["event"]>("select id, name, admin_token from events where id = $1", [eventId]);
  if (!ev[0]) return null;
  const [rounds, criteria, judges, participants, scores] = await Promise.all([
    query<Round>("select * from rounds where event_id = $1 order by round_number", [eventId]),
    query<Criterion>(
      `select c.id, c.round_id, c.position, c.name, c.max_score::float8 as max_score, c.weight::float8 as weight
       from criteria c join rounds r on r.id = c.round_id where r.event_id = $1 order by c.position`,
      [eventId]
    ),
    query<Judge>("select * from judges where event_id = $1 order by name", [eventId]),
    query<Participant>("select * from participants where event_id = $1 order by created_at, name", [eventId]),
    query<Score>(
      `select s.judge_id, s.participant_id, s.criterion_id, s.value::float8 as value
       from scores s join judges j on j.id = s.judge_id where j.event_id = $1`,
      [eventId]
    ),
  ]);
  return { event: ev[0], rounds, criteria, judges, participants, scores };
}

export async function loadStateByAdminToken(t: string) {
  const r = await query<{ id: string }>("select id from events where admin_token = $1", [t]);
  return r[0] ? loadState(r[0].id) : null;
}

export async function findJudge(t: string) {
  const r = await query<Judge>("select * from judges where token = $1", [t]);
  return r[0] ?? null;
}

export const openRound = (s: EventState) => s.rounds.find((r) => r.status === "open") ?? null;

/* ------------------------------ participants ------------------------------ */

export async function addParticipants(eventId: string, rawNames: string[]) {
  return tx(async (c) => {
    const open = (await c.query("select round_number from rounds where event_id = $1 and status = 'open'", [eventId])).rows[0];
    if (!open) return { added: [] as string[], skipped: [] as string[], error: "This event has finished, so no one can be added." };
    const existing = (await c.query("select lower(name) as n from participants where event_id = $1", [eventId])).rows.map(
      (r: { n: string }) => r.n
    );
    const have = new Set<string>(existing);
    const added: string[] = [];
    const skipped: string[] = [];
    for (const name of rawNames.map(clean).filter(Boolean)) {
      if (have.has(name.toLowerCase())) {
        skipped.push(name);
        continue;
      }
      have.add(name.toLowerCase());
      await c.query(
        "insert into participants (event_id, name, current_round_number) values ($1, $2, $3)",
        [eventId, name, open.round_number]
      );
      added.push(name);
    }
    return { added, skipped, error: null as string | null };
  });
}

export async function withdrawByName(eventId: string, rawName: string) {
  const name = clean(rawName).toLowerCase();
  const all = await query<Participant>("select * from participants where event_id = $1 order by name", [eventId]);
  const matches = all.filter((p) => p.name.toLowerCase() === name);
  const active = matches.filter((p) => p.status === "active");
  const pick = active.length ? active : matches;
  if (pick.length === 0) {
    return { ok: false as const, error: `No participant named "${rawName}". Current names: ${all.filter((p) => p.status === "active").map((p) => p.name).join(", ") || "(none)"}.` };
  }
  if (pick.length > 1) {
    return { ok: false as const, error: `More than one participant matches "${rawName}". Ask which one.` };
  }
  if (pick[0].status === "withdrawn") return { ok: true as const, name: pick[0].name, already: true };
  await query("update participants set status = 'withdrawn' where id = $1", [pick[0].id]);
  return { ok: true as const, name: pick[0].name, already: false };
}

export async function renameParticipant(eventId: string, participantId: string, name: string) {
  const n = clean(name);
  if (!n) return;
  await query("update participants set name = $1 where id = $2 and event_id = $3", [n, participantId, eventId]);
}

export async function setWithdrawn(eventId: string, participantId: string, withdrawn: boolean) {
  await query("update participants set status = $1 where id = $2 and event_id = $3", [
    withdrawn ? "withdrawn" : "active",
    participantId,
    eventId,
  ]);
}

/* ------------------------------ scores ------------------------------ */

/** Saves scores for the currently open round. Returns an error message, or null on success. */
export async function upsertScores(
  eventId: string,
  judgeId: string,
  participantId: string,
  entries: { criterionId: string; value: number }[]
): Promise<string | null> {
  return tx(async (c) => {
    const open = (await c.query("select id, round_number from rounds where event_id = $1 and status = 'open'", [eventId])).rows[0];
    if (!open) return "No round is open for scoring.";
    const judge = (await c.query("select 1 from judges where id = $1 and event_id = $2", [judgeId, eventId])).rows[0];
    if (!judge) return "Unknown judge.";
    const p = (await c.query("select status, current_round_number from participants where id = $1 and event_id = $2", [participantId, eventId])).rows[0];
    if (!p || p.status !== "active" || p.current_round_number !== open.round_number) {
      return "That participant is not in the open round.";
    }
    const crits = (await c.query("select id, max_score::float8 as max_score from criteria where round_id = $1", [open.id])).rows;
    const max = new Map<string, number>(crits.map((r: { id: string; max_score: number }) => [r.id, r.max_score]));
    for (const e of entries) {
      const m = max.get(e.criterionId);
      if (m === undefined) return "Unknown criterion.";
      if (!Number.isFinite(e.value) || e.value < 0 || e.value > m) return `Scores must be between 0 and ${m}.`;
    }
    for (const e of entries) {
      await c.query(
        `insert into scores (judge_id, participant_id, criterion_id, value) values ($1, $2, $3, $4)
         on conflict (judge_id, participant_id, criterion_id) do update set value = excluded.value, updated_at = now()`,
        [judgeId, participantId, e.criterionId, e.value]
      );
    }
    return null;
  });
}

/* ------------------------------ rounds ------------------------------ */

/** Closes the open round and moves the chosen participants into the next one. */
export async function closeRound(eventId: string, roundId: string, advancingIds: string[]): Promise<string | null> {
  return tx(async (c) => {
    const r = (await c.query("select id, round_number, status from rounds where id = $1 and event_id = $2", [roundId, eventId])).rows[0];
    if (!r || r.status !== "open") return "That round is not open.";
    const next = (await c.query("select id, round_number from rounds where event_id = $1 and round_number = $2", [eventId, r.round_number + 1])).rows[0];

    if (next) {
      const ok = (
        await c.query(
          `select id from participants where event_id = $1 and status = 'active' and current_round_number = $2 and id = any($3::uuid[])`,
          [eventId, r.round_number, advancingIds]
        )
      ).rows.map((x: { id: string }) => x.id);
      if (ok.length === 0) return "Select at least one participant to advance.";
      await c.query("update participants set current_round_number = $1 where id = any($2::uuid[])", [next.round_number, ok]);
      await c.query("update rounds set status = 'open' where id = $1", [next.id]);
    }
    await c.query("update rounds set status = 'closed' where id = $1", [roundId]);
    return null;
  });
}
