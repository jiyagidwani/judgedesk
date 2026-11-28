import { headers } from "next/headers";

export const dynamic = "force-dynamic";

export default async function Home() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const mcp = `${proto}://${host}/api/mcp`;

  return (
    <main className="wrap narrow">
      <div className="hero">
        <p className="eyebrow">JudgeDesk</p>
        <h1>Run a judged competition by chatting with Claude.</h1>
        <p className="muted">
          Give Claude your rulebook and participant list. It sets up the rounds, criteria and judges here. Judges score on their
          phones, JudgeDesk adds up the marks, and you see who goes through. No spreadsheets, no setup forms.
        </p>
      </div>

      <section className="card">
        <h2>Connect it to your Claude</h2>
        <p className="muted">Your own Claude plan does the reading and thinking. JudgeDesk has no AI inside.</p>
        <ol className="steps">
          <li>In Claude, open <strong>Settings → Connectors</strong> and choose <strong>Add custom connector</strong>.</li>
          <li>
            Name it <strong>JudgeDesk</strong> and paste this link:
            <div className="codebox">{mcp}</div>
          </li>
          <li>Start a new chat with the connector switched on, attach your rulebook and participant list, and ask:</li>
        </ol>
        <div className="codebox" style={{ fontFamily: "inherit" }}>
          Set up this competition in JudgeDesk from the attached rulebook and participant list. Our judges are Anita, Ravi and Meera.
        </div>
        <p className="muted small">
          Claude replies with an organizer link and one private scoring link per judge. Later you can say things like “add Neha, she
          registered on the spot” or “Kabir has withdrawn” and Claude updates the event.
        </p>
      </section>
    </main>
  );
}
