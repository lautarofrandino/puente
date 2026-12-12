import { cookies, headers } from "next/headers";
import { interfaceLocaleCookie, interfaceLocaleFromRequest } from "./interface-locale";

export async function requestInterfaceLocale() {
  const [stored, request] = await Promise.all([cookies(), headers()]);
  return interfaceLocaleFromRequest(stored.get(interfaceLocaleCookie)?.value, request.get("accept-language"));
}
