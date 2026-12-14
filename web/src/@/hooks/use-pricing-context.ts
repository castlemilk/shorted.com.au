"use client";

import { useEffect, useState } from "react";
import type {
  LocalCurrencyEstimate,
  RegionalPppOffer,
} from "~/@/lib/pricing/geo-pricing";

export interface PricingContextData {
  annualAvailable: {
    premium: boolean;
    apiAccess: boolean;
  };
  countryCode: string | null;
  localCurrency: LocalCurrencyEstimate | null;
  pppOffer: RegionalPppOffer | null;
  loaded: boolean;
}

const DEFAULT_CONTEXT: PricingContextData = {
  annualAvailable: {
    premium: false,
    apiAccess: false,
  },
  countryCode: null,
  localCurrency: null,
  pppOffer: null,
  loaded: false,
};

let cachedContext: PricingContextData | null = null;
let inflightRequest: Promise<PricingContextData> | null = null;

async function fetchPricingContext(): Promise<PricingContextData> {
  if (cachedContext) return cachedContext;
  if (inflightRequest) return inflightRequest;

  inflightRequest = fetch("/api/pricing/context", {
    credentials: "same-origin",
  })
    .then(async (res) => {
      if (!res.ok) return { ...DEFAULT_CONTEXT, loaded: true };
      const json = (await res.json()) as Partial<PricingContextData>;
      const resolved: PricingContextData = {
        annualAvailable: {
          premium: Boolean(json.annualAvailable?.premium),
          apiAccess: Boolean(json.annualAvailable?.apiAccess),
        },
        countryCode: json.countryCode ?? null,
        localCurrency: json.localCurrency ?? null,
        pppOffer: json.pppOffer ?? null,
        loaded: true,
      };
      cachedContext = resolved;
      return resolved;
    })
    .catch(() => ({ ...DEFAULT_CONTEXT, loaded: true }))
    .finally(() => {
      inflightRequest = null;
    });

  return inflightRequest;
}

export function usePricingContext(): PricingContextData {
  const [ctx, setCtx] = useState<PricingContextData>(
    () => cachedContext ?? DEFAULT_CONTEXT,
  );

  useEffect(() => {
    let active = true;
    void fetchPricingContext().then((resolved) => {
      if (active) setCtx(resolved);
    });
    return () => {
      active = false;
    };
  }, []);

  return ctx;
}
