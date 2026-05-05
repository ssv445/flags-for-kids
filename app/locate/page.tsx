import { LocateGame } from "@/components/LocateGame";
import { loadFlags } from "@/lib/flags";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Locate the Country",
  description: "Find each country on the globe — a kid-friendly geography game.",
};

export default async function LocatePage() {
  const flags = await loadFlags();
  return <LocateGame flags={flags} />;
}
