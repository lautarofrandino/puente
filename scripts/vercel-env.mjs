import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const local = parseEnv(readFileSync(".env.local", "utf8"));
const names = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "OPENAI_API_KEY"];
const missing = names.filter((name) => !local[name]?.trim());
if (missing.length) throw new Error(`Missing settings: ${missing.join(", ")}`);

for (const name of names) {
  const args = ["env", "add", name, "--environment", "production", "--yes"];
  if (name === "OPENAI_API_KEY") args.push("--sensitive");
  execFileSync("vercel", args, { input: local[name], stdio: ["pipe", "inherit", "inherit"] });
}
