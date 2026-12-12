export const viewPaths = {
  home: "/", connect: "/connect", live: "/explore", build: "/build",
  memory: "/memory", assistant: "/assistant", settings: "/settings",
} as const;

export type View = keyof typeof viewPaths;

export function viewFromPath(path: string): View | undefined {
  const normalized = path.replace(/\/$/, "") || "/";
  if (normalized === "/learn") return "live";
  return (Object.keys(viewPaths) as View[]).find((view) => viewPaths[view] === normalized);
}
