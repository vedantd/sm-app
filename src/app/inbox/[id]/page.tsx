import { redirect } from "next/navigation";

export default async function LegacyResults({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ player?: string }>;
}) {
  const { id } = await params,
    { player } = await searchParams;
  redirect(
    "/responses/" +
      encodeURIComponent(id) +
      (player ? "?player=" + encodeURIComponent(player) : ""),
  );
}
