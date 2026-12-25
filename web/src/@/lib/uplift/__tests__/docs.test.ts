import fs from "fs";
import path from "path";
import { CLIENT_GUIDES } from "~/app/docs/api/clients/[language]/client-guides";
import { DOC_CLIENTS, docParts, groupName, inlineParts } from "../docs";

describe("docParts", () => {
  it("keeps a fenced sample as it is and joins wrapped lines", () => {
    expect(docParts("One\n line.\n\nTwo.\n\n```bash\ncurl \\\n  -X\n```\n\nThree.")).toEqual([
      { kind: "text", text: "One line." },
      { kind: "text", text: "Two." },
      { kind: "code", text: "curl \\\n  -X", language: "bash" },
      { kind: "text", text: "Three." },
    ]);
    expect(docParts(undefined)).toEqual([]);
  });

  it("loses no word of the published description", () => {
    const spec = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "public/openapi.json"), "utf8"),
    ) as { info: { description: string } };
    const words = (text: string) => text.split(/\s+/).filter(Boolean).join(" ");
    const kept = docParts(spec.info.description)
      .map((part) => (part.kind === "code" ? `\`\`\`${part.language} ${part.text} \`\`\`` : part.text))
      .join(" ");
    expect(words(kept)).toBe(words(spec.info.description));
  });
});

describe("inlineParts", () => {
  it("finds code and addresses, and leaves the full stop outside", () => {
    expect(inlineParts("Set `User-Agent`. See https://shorted.com.au/docs/api.")).toEqual([
      { kind: "text", text: "Set " },
      { kind: "code", text: "User-Agent" },
      { kind: "text", text: ". See " },
      { kind: "link", text: "https://shorted.com.au/docs/api" },
      { kind: "text", text: "." },
    ]);
  });
});

it("lists every client guide there is", () => {
  expect(DOC_CLIENTS.map(({ slug }) => slug)).toEqual(Object.keys(CLIENT_GUIDES));
  expect(DOC_CLIENTS.map(({ name }) => name)).toEqual(Object.values(CLIENT_GUIDES).map(({ name }) => name));
});

it("names a service in plain words", () => {
  expect(groupName("IndustryIntelligenceService")).toBe("Industry intelligence");
  expect(groupName("default")).toBe("Other");
});
