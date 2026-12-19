import type { Metadata, Viewport } from "next";
import { Fraunces, IBM_Plex_Mono, Syne } from "next/font/google";
import { AppProvider } from "@/lib/store";
import "./globals.css";

const display = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
  weight: ["500", "600", "700", "800"],
  style: ["normal", "italic"],
});

const sans = Syne({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700", "800"],
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ||
      "http://localhost:" + (process.env.PORT || 3000),
  ),
  title: {
    default: "SameMove — One move. No engine. No retries.",
    template: "%s · SameMove",
  },
  description: "One position, one move per friend. What would you play?",
  appleWebApp: { capable: true, title: "SameMove", statusBarStyle: "default" },
  openGraph: {
    title: "SameMove · What would you play?",
    description:
      "A friend sent you a chess position. One move. No engine. No retries.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,

  themeColor: "#FFF8E7",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${display.variable} ${sans.variable} ${mono.variable} antialiased`}
      >
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
