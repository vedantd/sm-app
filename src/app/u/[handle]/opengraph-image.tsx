import { profileCard } from "@/lib/share-card";

export const alt = "A public player profile on SameMove.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 300;

export default async function Image({ params }: { params: Promise<{ handle: string }> }) {
  return profileCard((await params).handle, size);
}
