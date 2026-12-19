import type { Metadata } from "next";

export const metadata: Metadata = { title: "Pick a name" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
