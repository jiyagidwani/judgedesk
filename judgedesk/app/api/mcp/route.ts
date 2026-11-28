import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import {
  addParticipants,
  baseUrl,
  createEvent,
  loadState,
  openRound,
  resolveEventId,
  withdrawByName,
} from "@/lib/events";
import { computeRound, fmt } from "@/lib/scoring";

export const maxDuration = 30;

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

const EVENT_ID = z
  .string()
  .describe("The event_id returned by create_event (the admin link or admin token also works).");

const handler = createMcpHandler(
  (server) => {
    /* ---------------------------- create_event ---------------------------- */
    server.registerTool(
      "create_event",
      {
        title: "Create competition",
        description:
          "Set up a judged competition in JudgeDesk from a rulebook and a participant list. " +
          "Read the rulebook and turn each round into an entry in `rounds`, in order, with that round's judging criteria. " +
          "For each criterion give its maximum score (max_score) and its relative weight (weight; use 1 for every criterion if the rulebook gives no weights, or e.g. 40/30/30 if it does). " +
          "advance_count is how many participants go on to the next round; use 0 for the final round. " +
          "Include every judge by name and every participant on the list. " +
          "Returns an admin link for the organizer and one private scoring link per judge: show these links to the user.",
        inputSchema: z.object({
          name: z.string().min(1).describe("Name of the competition"),
          rounds: z
            .array(
              z.object({
                name: z.string().min(1).describe("e.g. Prelims, Semi-finals, Finals"),
                advance_count: z.number().int().min(0).describe("How many go to the next round (0 for the final)"),
                criteria: z
                  .array(
                    z.object({
                      name: z.string().min(1).describe("e.g. Technique"),
                      max_score: z.number().positive().describe("Highest score a judge can give, e.g. 10"),
                      weight: z.number().positive().default(1).describe("Relative weight, e.g. 40"),
                    })
                  )
                  .min(1)
                  .max(12),
              })
            )
            .min(1)
            .max(8),
          judges: z.array(z.string().min(1)).min(1).max(20).describe("Judge names"),
          participants: z.array(z.string().min(1)).max(500).describe("Participant or team names, in performance order"),
        }),
      },
      async (args) => {
        try {
          const res = await createEvent(args);
          const base = baseUrl();
          const lines = [
            `Created "${args.name}" with ${args.rounds.length} round(s), ${res.judges.length} judge(s) and ${res.participantCount} participant(s). Round 1 is open for scoring.`,
            ``,
            `event_id: ${res.eventId}`,
            `Organizer admin link: ${base}/admin/${res.adminToken}`,
            ``,
            `Judge scoring links (private, one per judge):`,
            ...res.judges.map((j) => `- ${j.name}: ${base}/judge/${j.token}`),
          ];
          return text(lines.join("\n"));
        } catch (e) {
          return fail(`Could not create the event: ${(e as Error).message}`);
        }
      }
    );

    /* -------------------------- add_participants -------------------------- */
    server.registerTool(
      "add_participants",
      {
        title: "Add participants",
        description:
          "Add on-the-spot registrations to a competition. They join the round that is currently open. Names already on the list are skipped.",
        inputSchema: z.object({
          event_id: EVENT_ID,
          names: z.array(z.string().min(1)).min(1).max(100),
        }),
      },
      async ({ event_id, names }) => {
        try {
          const id = await resolveEventId(event_id);
          if (!id) return fail("Event not found. Check the event_id.");
          const r = await addParticipants(id, names);
          if (r.error) return fail(r.error);
          const parts = [];
          if (r.added.length) parts.push(`Added: ${r.added.join(", ")}.`);
          if (r.skipped.length) parts.push(`Already on the list (skipped): ${r.skipped.join(", ")}.`);
          return text(parts.join(" ") || "Nothing to add.");
        } catch (e) {
          return fail(`Could not add participants: ${(e as Error).message}`);
        }
      }
    );

    /* ------------------------- withdraw_participant ------------------------- */
    server.registerTool(
      "withdraw_participant",
      {
        title: "Withdraw participant",
        description:
          "Mark a participant as withdrawn (they backed out or did not show up). They are removed from judging and the leaderboard, but their record is kept. The organizer can reinstate them on the admin page.",
        inputSchema: z.object({
          event_id: EVENT_ID,
          name: z.string().min(1).describe("The participant's name as on the list"),
        }),
      },
      async ({ event_id, name }) => {
        try {
          const id = await resolveEventId(event_id);
          if (!id) return fail("Event not found. Check the event_id.");
          const r = await withdrawByName(id, name);
          if (!r.ok) return fail(r.error);
          return text(r.already ? `${r.name} was already withdrawn.` : `${r.name} is now withdrawn.`);
        } catch (e) {
          return fail(`Could not withdraw: ${(e as Error).message}`);
        }
      }
    );

    /* ---------------------------- get_leaderboard ---------------------------- */
    server.registerTool(
      "get_leaderboard",
      {
        title: "Get leaderboard",
        description:
          "Read the current standings of a competition: ranked participants with their scores for a round, and which judges still have scoring to finish. Read-only.",
        inputSchema: z.object({
          event_id: EVENT_ID,
          round_number: z.number().int().min(1).optional().describe("Defaults to the round that is open now"),
        }),
      },
      async ({ event_id, round_number }) => {
        try {
          const id = await resolveEventId(event_id);
          if (!id) return fail("Event not found. Check the event_id.");
          const s = await loadState(id);
          if (!s) return fail("Event not found.");
          const round =
            (round_number ? s.rounds.find((r) => r.round_number === round_number) : openRound(s)) ??
            s.rounds[s.rounds.length - 1];
          const res = computeRound(s, round);
          const out = [
            `${s.event.name} – ${round.name} (round ${round.round_number}, ${round.status}).${round.advance_count ? ` Top ${round.advance_count} advance.` : ""}`,
          ];
          for (const r of res.rows) {
            out.push(`${r.rank ?? "–"}. ${r.participant.name}: ${r.complete ? fmt(r.score) : "incomplete"}`);
          }
          if (res.missing.length) {
            out.push(`Still to score: ${res.missing.map((m) => `${m.judge.name} (${m.count})`).join(", ")}.`);
          }
          if (res.tieAtCutoff) out.push("Note: there is a tie at the cut-off line; the organizer decides.");
          return text(out.join("\n"));
        } catch (e) {
          return fail(`Could not read the leaderboard: ${(e as Error).message}`);
        }
      }
    );
  },
  { serverInfo: { name: "judgedesk", version: "1.0.0" } }
);

export { handler as GET, handler as POST };
