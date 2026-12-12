export const interfaceLocaleCookie = "puente-interface-locale";

export function interfaceLocaleFromRequest(cookie: string | undefined, acceptLanguage: string | null): "es" | "en" {
  if (cookie === "es" || cookie === "en") return cookie;
  const candidates = (acceptLanguage ?? "").split(",").map((entry) => {
    const [locale, weight] = entry.trim().toLowerCase().split(";");
    return { locale: locale.split("-")[0], weight: weight?.trim().startsWith("q=") ? Number(weight.trim().slice(2)) : 1 };
  });
  return candidates.filter(({ weight }) => weight > 0).sort((a, b) => b.weight - a.weight)
    .find(({ locale }) => locale === "es" || locale === "en")?.locale === "es" ? "es" : "en";
}
