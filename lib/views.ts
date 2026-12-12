export const viewPaths = {
  home: "/",
  connect: "/connect",
  live: "/explore",
  build: "/build",
  memory: "/memory",
  assistant: "/assistant",
  settings: "/settings",
} as const;

export type View = keyof typeof viewPaths;

export function viewFromPath(path: string): View | undefined {
  const normalized = path.replace(/\/$/, "") || "/";
  if (normalized === "/learn") return "live";
  return (Object.keys(viewPaths) as View[]).find((view) => viewPaths[view] === normalized);
}

export function appRoute(address: URL) {
  const params = address.searchParams;
  const path = viewFromPath(address.pathname) ?? "home";
  // Account settings may carry an invitation while the visitor signs in.
  const view: View =
    path === "settings"
      ? path
      : params.has("connect")
        ? "connect"
        : params.has("room")
          ? "build"
          : params.has("session")
            ? "memory"
            : path;
  const mode =
    view === "connect" && params.has("connect")
      ? params.get("mode") === "messages"
        ? ("messages" as const)
        : ("remote" as const)
      : null;
  const session = params.get("session");
  return {
    view,
    mode,
    session:
      view === "memory" && session && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(session)
        ? session
        : null,
  };
}

export function areaAddress(current: URL, next: View, session?: string) {
  const address = new URL(current);
  address.pathname = viewPaths[next];
  const params = address.searchParams;
  params.delete("session");
  if (next === "memory" && session) params.set("session", session);
  if (next !== "connect" && next !== "settings") {
    params.delete("connect");
    params.delete("mode");
  }
  if (next !== "build" && next !== "settings") params.delete("room");
  return address;
}
