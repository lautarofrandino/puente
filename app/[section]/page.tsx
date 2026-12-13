import PublicNotice from "../public-notice";
import { requestInterfaceLocale } from "../../lib/request-interface-locale";
import { notFound } from "next/navigation";
import PuenteApp from "../puente-app";
import { viewFromPath } from "../../lib/views";

export default async function Section({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (section === "privacy" || section === "terms")
    return <PublicNotice page={section} locale={await requestInterfaceLocale()} />;
  const view = viewFromPath(`/${section}`);
  if (!view || view === "home") notFound();
  return <PuenteApp initialView={view} initialLocale={await requestInterfaceLocale()} />;
}
