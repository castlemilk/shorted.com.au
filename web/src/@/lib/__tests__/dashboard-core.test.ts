import {
  interpolateTemplate,
  normalizeDashboardVariables,
  resolveWidgetConfig,
} from "../dashboard-variables";
import {
  decodeShareableDashboard,
  encodeShareableDashboard,
  parsePortableDashboard,
  serializeDashboardJson,
  serializeDashboardYaml,
} from "../dashboard-portability";
import { WidgetType, type WidgetConfig } from "~/@/types/dashboard";

const sampleWidget: WidgetConfig = {
  id: "w-1",
  type: WidgetType.STOCK_CHART,
  title: "$ticker Price & Shorts ($period)",
  dataSource: { endpoint: "/api/shorts/timeseries", refreshInterval: 300 },
  layout: { x: 0, y: 0, w: 6, h: 10 },
  settings: {
    stocks: ["$ticker", "BHP"],
    period: "3m",
    viewMode: "absolute",
  },
};

describe("dashboard-variables", () => {
  it("normalizes ticker and period values cleanly", () => {
    expect(
      normalizeDashboardVariables({ ticker: " dro ", period: "6M", sector: " Materials " }),
    ).toEqual({
      ticker: "DRO",
      period: "6m",
      sector: "Materials",
    });

    // Rejects invalid ticker length & unsupported period
    expect(
      normalizeDashboardVariables({ ticker: "TOOLONG", period: "99y" }),
    ).toEqual({
      ticker: "",
      period: "",
      sector: "",
    });
  });

  it("interpolates tokens in titles and resolves widget settings without mutating input", () => {
    const resolved = resolveWidgetConfig(sampleWidget, {
      ticker: "PLS",
      period: "1y",
    });

    expect(resolved.title).toBe("PLS Price & Shorts (1Y)");
    expect(resolved.settings?.stocks).toEqual(["PLS", "BHP"]);
    expect(resolved.settings?.period).toBe("1y");
    // Original template remains intact
    expect(sampleWidget.title).toBe("$ticker Price & Shorts ($period)");
    expect(sampleWidget.settings?.stocks).toEqual(["$ticker", "BHP"]);
  });

  it("interpolates templates safely when variables are partial", () => {
    expect(interpolateTemplate("$ticker ($period)", { ticker: "CBA" })).toBe(
      "CBA ($period)",
    );
  });
});

describe("dashboard-portability", () => {
  it("round-trips a dashboard through JSON and YAML", async () => {
    const input = {
      name: "Lithium Desk",
      description: "Battery materials tracking",
      variables: { ticker: "PLS", period: "6m" },
      widgets: [sampleWidget],
    };

    const json = serializeDashboardJson(input);
    const fromJson = await parsePortableDashboard(json);
    expect(fromJson.name).toBe("Lithium Desk");
    expect(fromJson.variables).toEqual({ ticker: "PLS", sector: "", period: "6m" });
    expect(fromJson.widgets).toHaveLength(1);
    expect(fromJson.widgets[0]!.type).toBe(WidgetType.STOCK_CHART);

    const yaml = await serializeDashboardYaml(input);
    expect(yaml).toContain("schemaVersion: 2");
    const fromYaml = await parsePortableDashboard(yaml);
    expect(fromYaml.name).toBe("Lithium Desk");
    expect(fromYaml.widgets).toHaveLength(1);
    expect(fromYaml.variables?.ticker).toBe("PLS");
  });

  it("rejects unknown widget types cleanly", async () => {
    await expect(
      parsePortableDashboard(
        JSON.stringify({
          name: "Bad",
          widgets: [{ type: "UNKNOWN_WIDGET", title: "X" }],
        }),
      ),
    ).rejects.toThrow(/unsupported type/i);
  });

  it("encodes and decodes URL-safe shareable dashboard tokens and rejects invalid tokens", async () => {
    const token = encodeShareableDashboard({
      name: "Shared Squeeze Desk",
      description: "Read-only shared view",
      variables: { ticker: "PLS", period: "6m" },
      widgets: [sampleWidget],
    });
    expect(token).toBeTruthy();
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);

    const decoded = await decodeShareableDashboard(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe("Shared Squeeze Desk");
    expect(decoded?.variables?.ticker).toBe("PLS");
    expect(decoded?.widgets).toHaveLength(1);

    expect(await decodeShareableDashboard("not valid base64!!")).toBeNull();
    expect(await decodeShareableDashboard("")).toBeNull();
  });
});
