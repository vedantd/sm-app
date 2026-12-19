import type { Metadata } from "next";
import { Notice } from "@/components/Flow";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <Notice title="Nothing here." href="/inbox" action="Go to your inbox">
      This page doesn’t exist, or the link has expired.
    </Notice>
  );
}
