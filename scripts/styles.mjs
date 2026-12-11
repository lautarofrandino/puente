import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";

const base = resolve("app");
const compiler = await compile('@import "tailwindcss" source(none);', {
  base,
  onDependency() {},
});
const scanner = new Scanner({
  sources: [{ base, pattern: "**/*.tsx", negated: false }],
});
await mkdir("app/generated", { recursive: true });
await writeFile("app/generated/tailwind.css", compiler.build(scanner.scan()));
