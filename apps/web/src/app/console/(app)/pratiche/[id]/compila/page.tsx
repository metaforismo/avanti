import type { Metadata } from "next";
import { Workbench } from "@/components/console/workbench/workbench";

export const metadata: Metadata = { title: "Compila la DSU" };

export default async function WorkbenchPage({
  params,
}: PageProps<"/console/pratiche/[id]/compila">) {
  const { id } = await params;
  // Keyed as the dossier is: nothing copied or typed on one case carries over to another.
  return <Workbench key={id} caseId={id} />;
}
