import type { Metadata } from "next";
import { Notice } from "@/components/Flow";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <Notice title="Nothing here." href="/games" action="Go to your games">
      This page doesn’t exist, or the link has expired.
    </Notice>
  );
}
