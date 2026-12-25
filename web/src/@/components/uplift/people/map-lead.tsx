"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { mapLede } from "~/@/components/ownership/desk/map-lede";

function LiveLead() {
  return mapLede(useSearchParams()?.get("lens") ?? null);
}

/** The market map's one line, which follows its lens (desk/map-lede.tsx). */
export function MapLead() {
  return (
    <Suspense fallback={mapLede(null)}>
      <LiveLead />
    </Suspense>
  );
}
