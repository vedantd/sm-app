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
  variable: "--font-brand",
  weight: ["400", "500", "600", "700", "800"],
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  preload: false,
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ||
      "http://localhost:" + (process.env.PORT || 3000),
  ),
  title: {
    default: "SameMove — Find your best moves.",
    template: "%s · SameMove",
  },
  description: "Discover standout moves from your Chess.com and Lichess games. Share your highlights and see what your friends would play.",
  appleWebApp: { capable: true, title: "SameMove", statusBarStyle: "default" },
  openGraph: {
    title: "SameMove · Find your best moves.",
    description: "Find the standout moves in your own Chess.com and Lichess games.",
    siteName: "SameMove",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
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
