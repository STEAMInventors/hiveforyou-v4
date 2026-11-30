import { notFound } from "next/navigation";

import { ExampleHive } from "@/components/examples/ExampleHive";
import { EXAMPLE_HIVE_COPY } from "@/content/example-hive";
import { loadExampleSnapshot } from "@/server/examples/load-example";

type PageProps = {
  params: Promise<{ packId: string }>;
};

export default async function ExamplePage({ params }: PageProps) {
  const { packId } = await params;
  const loaded = loadExampleSnapshot(packId);
  if (loaded.status === "invalid") notFound();
  if (loaded.status === "refused") {
    return (
      <main className="mx-auto max-w-[560px] px-5 py-16">
        <p className="m-0 text-body text-ink">{EXAMPLE_HIVE_COPY.unavailable}</p>
      </main>
    );
  }
  return <ExampleHive packId={loaded.packId} title={loaded.title} pages={loaded.pages} />;
}
