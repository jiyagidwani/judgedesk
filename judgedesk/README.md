# JudgeDesk

Run a judged competition from Claude. Claude reads the rulebook and participant list and sets the event up through MCP.
Judges score on their phones; JudgeDesk totals the marks per round and shows the organizer who advances.
There is no AI inside this app and no AI keys: Claude (the customer's own plan) does the reading and writing.

- MCP endpoint: `/api/mcp` (tools: create_event, add_participants, withdraw_participant, get_leaderboard)
- Organizer page: `/admin/<token>`  ·  Judge page: `/judge/<token>`
- Database: any Postgres. Run `schema.sql` once, then set `DATABASE_URL`.

## Deploy
1. Push this folder to GitHub, import it in Vercel.
2. Add a Postgres database (Vercel Storage → Neon). It sets `DATABASE_URL` for you.
3. Run `schema.sql` in the database's SQL editor.
4. Redeploy. MCP link = `https://<your-app>.vercel.app/api/mcp`.
