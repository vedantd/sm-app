import { inviteCard } from "@/lib/share-card";

export const alt = "A chess position on SameMove. What would you play?";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 60;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  return inviteCard((await params).id, size);
}
