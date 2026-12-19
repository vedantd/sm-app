import { storyCard } from "@/lib/share-card";

export const revalidate = 60;

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const base = process.env.NEXT_PUBLIC_APP_URL;
  const host = base ? new URL(base).host : "samemove";
  const image = await storyCard((await params).id, host);
  image.headers.set("Content-Disposition", 'inline; filename="samemove-position.png"');
  return image;
}
