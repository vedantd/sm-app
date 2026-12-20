import type { Metadata } from "next";
import { PublicProfile } from "@/components/public-social/PublicProfile";
import { plural, profilePreview } from "@/lib/profile-preview";

type Props = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params;
  const p = await profilePreview(handle);
  if (!p)
    return {
      title: "Player profile",
      description: "One position, one move per friend. One move. No takebacks.",
      robots: { index: false, follow: false },
      openGraph: { type: "website", siteName: "SameMove" },
      twitter: { card: "summary_large_image" },
    };
  const url = "/u/" + p.handle;
  const title = "@" + p.handle + " on SameMove";
  const description = `${plural(p.positions, "public position")} · ${plural(p.movesReceived, "move")} received. Follow and play their positions. One move. No takebacks.`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    ...(p.positions === 0 ? { robots: { index: false, follow: false } } : {}),
    openGraph: { title, description, url, type: "profile", siteName: "SameMove" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function Page({ params }: Props) {
  return <PublicProfile handle={(await params).handle} />;
}
