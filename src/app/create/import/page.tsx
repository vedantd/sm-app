import { ImportGame } from "@/components/ImportGame";
import { gamesHref } from "@/lib/share-intent";
import { importSources, type ImportSource } from "@/lib/import-sources";

export default async function Page({ searchParams }: { searchParams: Promise<{ source?: string | string[]; from?: string; circle?: string; friend?: string }> }) {
  const query = await searchParams;
  const {source}=query;
  const initial = importSources.find((s) => s === source) as ImportSource | undefined;
  return <ImportGame initial={initial} returnHref={gamesHref(query)} />;
}
