import React, { Suspense } from "react";
import { DocumentCollectionPageClient } from "@/components/DocumentCollectionPageClient";

export default function DocumentCollectionPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 text-xs text-slate-500">
          Loading Document Collection...
        </div>
      }
    >
      <DocumentCollectionPageClient />
    </Suspense>
  );
}
