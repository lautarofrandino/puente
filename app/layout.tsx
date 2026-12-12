import { requestInterfaceLocale } from "../lib/request-interface-locale";
import type { Metadata, Viewport } from "next";
import "./generated/tailwind.css";
import "./globals.css";

export const dynamic = "force-dynamic";
export const viewport: Viewport = { colorScheme: "dark", themeColor: "#050506" };

export const metadata: Metadata = {
  title: "PUENTE — Beyond Language",
  description: "A space to connect, learn, and build together across languages.",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang={await requestInterfaceLocale()}>
      <body>{children}</body>
    </html>
  );
}
