import type { Metadata } from "next";
import { NOT_FOUND_METADATA } from "@/lib/seo";
import { NotFoundView } from "@/components/not-found-view";

export const metadata: Metadata = NOT_FOUND_METADATA;

export default function NotFound() {
  return <NotFoundView />;
}
