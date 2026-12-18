"use client";

import React, { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  DocumentCollectionAdmin,
  type PrefillDocCustomer,
} from "@/components/DocumentCollectionAdmin";

export function DocumentCollectionPageClient() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [handledPrefill, setHandledPrefill] = useState(false);

  const prefillCustomer: PrefillDocCustomer | null = useMemo(() => {
    if (handledPrefill) return null;
    const mobile = searchParams.get("mobile");
    const name = searchParams.get("name");
    if (!mobile && !name) return null;
    return {
      name: name || "",
      mobile: mobile || "",
      email: searchParams.get("email"),
      loanRequirement: searchParams.get("loanRequirement"),
      bookingId: searchParams.get("bookingId"),
    };
  }, [handledPrefill, searchParams]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <DocumentCollectionAdmin
        prefillCustomer={prefillCustomer}
        onClearPrefill={() => {
          setHandledPrefill(true);
          if (searchParams.toString()) {
            router.replace("/document-collection", { scroll: false });
          }
        }}
      />
    </div>
  );
}
