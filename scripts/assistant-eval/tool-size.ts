// How much the tool groups save (PRD S8-6), without a model: for every request
// in ./cases.ts, the tool descriptions the first round sends with groups
// (lib/assistant/tool-groups.ts) against all of them, and whether the tools
// the request needs are already there (if not, the model must call load_tools
// first: one more round).
//
//   npx tsx scripts/assistant-eval/tool-size.ts
//
// Sizes are characters of the JSON sent; a token is about 4 of them.

for (const k of ["DATABASE_URL", "JWT_SECRET", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_S3_BUCKET", "AWS_REGION", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"]) {
  process.env[k] = k === "DATABASE_URL" ? "postgresql://eval:eval@127.0.0.1:1/eval" : "eval-not-a-real-secret-eval-not-a-real-secret";
}
for (const m of ["error", "warn", "log"] as const) {
  const print = console[m].bind(console);
  console[m] = (...a: unknown[]) => void (a.some((x) => String(x).includes("[redis]")) || print(...a));
}

async function main() {
  const { CASES } = await import("./cases");
  const { groupsFor, inGroups, loadToolsDeclaration, ALL_GROUPS } = await import("@/lib/assistant/tool-groups");
  const { declarationsFor } = await import("@/lib/assistant/tools");
  const who = { client: "web" as const, canAct: true, isAdmin: false };
  const size = (d: unknown[]) => JSON.stringify(d).length;
  const all = size(declarationsFor(who));
  let grouped = 0;
  let needed = 0;
  let missing = 0;
  const misses: string[] = [];
  for (const c of CASES) {
    const loaded = groupsFor(c.text, (c.before ?? []).slice(-4).map((b) => b.text));
    const first = declarationsFor(who, undefined, (n) => inGroups(n, loaded));
    const menu = loadToolsDeclaration(loaded);
    grouped += size([...first, ...(menu ? [menu] : [])]);
    if ("calls" in c.expect) {
      needed++;
      const have = new Set(first.map((d) => d.name));
      const lack = c.expect.calls.filter((n) => !have.has(n));
      if (lack.length) {
        missing++;
        misses.push(`${lack.join(", ")} ← ${c.text.slice(0, 70)}`);
      }
    }
  }
  const avg = Math.round(grouped / CASES.length);
  console.log(`${CASES.length} requests, ${ALL_GROUPS.length} groups`);
  console.log(`all tools: ${all.toLocaleString()} characters (~${Math.round(all / 4).toLocaleString()} tokens) every round`);
  console.log(`grouped, first round: ${avg.toLocaleString()} on average (~${Math.round(avg / 4).toLocaleString()} tokens), ${Math.round((1 - avg / all) * 100)}% less`);
  console.log(`requests that call tools: ${needed}; first round already had every tool needed: ${needed - missing} (${Math.round(((needed - missing) / needed) * 100)}%)`);
  console.log(`needed load_tools first (one more round):\n  ${misses.join("\n  ")}`);
  process.exit(0);
}

void main();
