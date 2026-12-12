import type { Language } from "./languages";

export type RoomPeer = { name?: string; language?: Language; speaking?: boolean };

export function roomErrorCode(error?: { code?: string } | null) {
  const code = error?.code;
  return typeof code === "string" && /^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(code) ? code : undefined;
}

export function invitationCode(value: string) {
  let code = value.trim();
  if (code.includes("://")) {
    try { code = new URL(code).searchParams.get("connect") ?? ""; }
    catch { return null; }
  }
  return /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(code) ? code : null;
}
