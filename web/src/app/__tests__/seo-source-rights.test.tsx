import { render } from "@testing-library/react";
import MethodologyPage from "../methodology/page";
import { WebApiSchema } from "~/@/components/seo/web-api-schema";
import { ASIC_COPYRIGHT_URL, ASIC_REPORTS_URL } from "~/@/lib/seo/asic-source";
import { ASIC_DELAY, REPORTING_THRESHOLD } from "~/@/lib/stocks/short-explanations";

jest.mock("~/@/components/seo/breadcrumbs", () => ({
  Breadcrumbs: () => null,
  BreadcrumbStructuredData: () => null,
}));

function schemas(container: HTMLElement) {
  return Array.from(container.querySelectorAll('script[type="application/ld+json"]')).map(
    (script) => JSON.parse(script.innerHTML) as Record<string, unknown>,
  );
}

it("links the licence to the published OpenAPI document, with service terms on the API", () => {
  const { container } = render(<WebApiSchema />);
  const api = schemas(container)[0];
  expect(api).not.toHaveProperty("license");
  expect(api).toMatchObject({
    termsOfService: "https://shorted.com.au/terms",
    subjectOf: {
      url: "https://shorted.com.au/openapi.json",
      license: "https://creativecommons.org/licenses/by/4.0/",
    },
  });
});

it("scopes the methodology attribution to ASIC and keeps the visible answers in sync", () => {
  const { container } = render(<MethodologyPage />);
  const json = schemas(container);
  const article = json.find((entry) => entry["@type"] === "TechArticle");
  expect(article?.about).toMatchObject({
    creator: { "@type": "Organization", alternateName: "ASIC" },
    url: ASIC_REPORTS_URL,
    usageInfo: ASIC_COPYRIGHT_URL,
    license: "https://creativecommons.org/licenses/by/4.0/",
  });
  expect(article?.about).not.toHaveProperty("distribution");
  for (const answer of [ASIC_DELAY, REPORTING_THRESHOLD]) {
    expect(container.querySelector("article")).toHaveTextContent(
      answer,
    );
    expect(JSON.stringify(json.find((entry) => entry["@type"] === "FAQPage"))).toContain(answer);
  }
});
