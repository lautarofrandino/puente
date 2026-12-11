import type { Metadata, Viewport } from "next";
import "./generated/tailwind.css";
import "./globals.css";

export const dynamic = "force-dynamic";
export const viewport: Viewport = { colorScheme: "dark", themeColor: "#07090C" };

export const metadata: Metadata = {
  title: "connection. — The world speaks your language",
  description: "A space to connect, learn, and build together across languages.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400..600&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  );
}
