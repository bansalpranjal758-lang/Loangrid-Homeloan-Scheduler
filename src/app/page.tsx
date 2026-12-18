import { Suspense } from "react";
import { CustomerPortal } from "@/components/CustomerPortal";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl p-8 text-center text-sm text-slate-500">
          Loading scheduler...
        </div>
      }
    >
      <CustomerPortal />
    </Suspense>
  );
}
