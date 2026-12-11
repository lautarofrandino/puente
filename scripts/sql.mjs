import { readdirSync, readFileSync } from "node:fs";

const directory = new URL("../supabase/migrations/", import.meta.url);
const migrations = readdirSync(directory).filter((entry) => entry.endsWith(".sql")).sort();
const statements = migrations.map((file) => {
  const sql = readFileSync(new URL(file, directory), "utf8")
    .replace(/^begin;\s*/i, "").replace(/\s*commit;\s*$/i, "");
  return `-- ${file}\n${sql}`;
});
console.log(`begin;\n\n${statements.join("\n\n")}\n\ncommit;`);
