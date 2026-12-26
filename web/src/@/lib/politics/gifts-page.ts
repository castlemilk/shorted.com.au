import { REPORT_ERROR_EMAIL } from "@/lib/report-error";

/** What /politicians/gifts states about itself, for both looks of the page. */

export const GIFTS_URL = "https://shorted.com.au/politicians/gifts";
export const TITLE =
  "Parliamentary Gifts & Sponsored Travel Registry — Register of Interests";
export const DESCRIPTION =
  "Browse and search gifts (Item 11) and sponsored travel or hospitality (Item 12) declared by Australian federal parliamentarians in the Registers of Members' and Senators' Interests.";

export const REGISTER_SOURCE_URL =
  "https://www.aph.gov.au/Senators_and_Members/Members/Register";
export const REGISTER_LICENCE =
  "Parliamentary material; © Commonwealth of Australia";
export const REPORT_ERROR_HREF = `mailto:${REPORT_ERROR_EMAIL}?subject=${encodeURIComponent(
  "Register of Interests data — gifts and sponsored travel registry",
)}`;

export const GIFTS_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Dataset",
  name: TITLE,
  description: DESCRIPTION,
  url: GIFTS_URL,
  isAccessibleForFree: true,
  creator: {
    "@type": "Organization",
    name: "Shorted",
    url: "https://shorted.com.au",
  },
  spatialCoverage: "Australia",
  sourceOrganization: [
    {
      "@type": "GovernmentOrganization",
      name: "Parliament of Australia",
      url: "https://www.aph.gov.au",
    },
  ],
  variableMeasured: [
    {
      "@type": "PropertyValue",
      name: "Declared gift entries (Register Item 11)",
    },
    {
      "@type": "PropertyValue",
      name: "Declared sponsored travel and hospitality entries (Register Item 12)",
    },
  ],
};

export function parseIsoDate(iso: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
