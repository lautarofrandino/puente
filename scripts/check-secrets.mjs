import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { parseEnv } from "node:util";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const paths = (output) => output.split("\0").filter(Boolean);
const local = existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {};
const values = ["OPENAI_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]
  .map((key) => local[key] || process.env[key])
  .filter((value) => value?.length >= 8);
const signatures = [
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{12,}/,
  /\bsbp_[A-Za-z0-9_-]{20,}/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/,
  /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/,
];
const issues = new Set();

function inspect(file, read, context) {
  if (file === ".env.example") {
    if (Object.values(parseEnv(read())).some((value) => value.trim())) issues.add(`${context}: ${file}`);
    return;
  }
  if (/^\.env(?:$|\.)|\.pem$|\.key$/i.test(basename(file))) {
    issues.add(`${context}: ${file}`);
    return;
  }
  const content = read();
  if (values.some((value) => content.includes(value)) || signatures.some((pattern) => pattern.test(content))) {
    issues.add(`${context}: ${file}`);
  }
}

const staged = process.argv.includes("--staged");
if (!staged) {
  for (const file of paths(git("ls-files", "-z", "--cached", "--others", "--exclude-standard"))) {
    if (existsSync(file)) inspect(file, () => readFileSync(file, "utf8"), "Working tree");
  }
}
for (const file of paths(git("ls-files", "--cached", "-z"))) {
  inspect(file, () => git("show", `:${file}`), "Git index");
}

for (const commit of git("rev-list", "--all").trim().split("\n").filter(Boolean)) {
  for (const file of paths(git("ls-tree", "-rz", "--name-only", commit))) {
    inspect(file, () => git("show", `${commit}:${file}`), `Commit ${commit.slice(0, 12)}`);
  }
}

if (issues.size) {
  console.error("Possible secrets found. Review these paths before publishing:");
  for (const issue of issues) console.error(issue);
  process.exitCode = 1;
} else {
  console.log("Secret scan passed. No matching secrets found in the checked files or Git history.");
}
