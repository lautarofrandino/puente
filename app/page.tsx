import { requestInterfaceLocale } from "../lib/request-interface-locale";
import PuenteApp from "./puente-app";

export default async function Home() {
  return <PuenteApp initialView="home" initialLocale={await requestInterfaceLocale()} />;
}
