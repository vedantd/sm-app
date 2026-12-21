import type { Metadata } from "next";
import { sharePreview, sideName } from "@/lib/share-preview";
import { Invitation } from "./Invitation";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const p = await sharePreview(id);
  const url = "/c/" + id;
  const robots = { index: false, follow: false };
  if (p?.status !== "open")
    return {
      title: p?.status === "closed" ? "This position is closed" : "What would you play?",
      description: "One position, one move per friend. One move. No takebacks.",
      robots,
      openGraph: { url, type: "website", siteName: "SameMove" },
      twitter: { card: "summary_large_image" },
    };
  const title = "@" + p.creator + " sent you a position";
  const description = `${p.question} ${sideName(p.sideToMove)} to move. ${p.challengeMode === "engine" ? "Prove your idea against engine defense." : "One move. No takebacks."}`;
  return {
    title,
    description,
    robots,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website", siteName: "SameMove" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function Page({ params }: Props) {
  return <Invitation id={(await params).id} />;
}
