import { ImportGame } from "@/components/ImportGame";
import { importSources, type ImportSource } from "@/lib/import-sources";

export default async function Page({ searchParams }: { searchParams: Promise<{ source?: string | string[] }> }) {
  const { source } = await searchParams;
  const initial = importSources.find((s) => s === source) as ImportSource | undefined;
  return <ImportGame initial={initial} />;
}
