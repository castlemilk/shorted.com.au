/**
 * @jest-environment node
 */
import {
  InteractionResponseType,
  InteractionType,
  MessageFlags,
  type Interaction,
  type InteractionResponse,
  type MessagePayload,
} from "../api";
import { activityCustomId, chartCustomId, parseCustomId } from "../custom-id";
import type { DiscordData } from "../data";
import {
  LATE_CLOSE_BUDGET_MS,
  handleInteraction,
  type HandlerDeps,
} from "../handler";
import type { StockHit, StockSummary } from "../messages";
import type { DiscordRest } from "../rest";
import { scopeKey, type DiscordSettings } from "../settings";
import type { SettingsGrant } from "../settings-link";
import type { SettingsStore } from "../settings-store";

// The global setup stubs this module down to `cn`; the figures need the real
// formatNumber.
jest.mock("@/lib/utils", () => jest.requireActual("@/lib/utils"));

const NOW = new Date("2026-10-19T02:00:00Z");

const STOCKS: Record<string, StockSummary> = {
  BHP: { code: "BHP", name: "BHP Group", shortPct: 0.81, change30d: 0.12 },
  PLS: { code: "PLS", name: "Pilbara Minerals", shortPct: 12.3 },
};

const HITS: StockHit[] = [
  { code: "PLS", name: "Pilbara Minerals", shortPct: 12.3 },
  { code: "LTR", name: "Liontown Resources", shortPct: 8.1 },
];

/** The newest close the fake data reports for any stock. */
const PRICES_NEWEST = "2026-10-16";

function fakeData(over: Partial<DiscordData> = {}): jest.Mocked<DiscordData> {
  return {
    stockSummary: jest.fn(async (code: string) => STOCKS[code] ?? null),
    search: jest.fn(async (query: string) =>
      query.toLowerCase().startsWith("pil") || query.toLowerCase() === "lith"
        ? HITS
        : [],
    ),
    topShorts: jest.fn(async (count: number) => HITS.slice(0, count)),
    newestClose: jest.fn(async () => PRICES_NEWEST),
    ...over,
  } as jest.Mocked<DiscordData>;
}

function fakeRest(): jest.Mocked<DiscordRest> {
  return {
    editOriginal: jest.fn(async () => undefined),
    deleteOriginal: jest.fn(async () => undefined),
    followUp: jest.fn(async () => undefined),
  };
}

/** What the fake renderer draws: a PNG's signature is enough to follow. */
const CARD = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

interface Setup {
  data?: jest.Mocked<DiscordData>;
  renderChart?: HandlerDeps["renderChart"];
  activityEnabled?: boolean;
  fastPathMs?: number;
  /** Stored settings by scope key ("guild:<id>", "user:<id>"). */
  settings?: Record<string, Partial<DiscordSettings>>;
  /** How long a settings read takes. */
  settingsDelayMs?: number;
  /** Whether settings links can be signed. */
  canSign?: boolean;
  /**
   * Charts are kept as posted by default (the real default), not the live
   * charts most of this file checks: a stored layer without `asPosted` is
   * live unless this is set.
   */
  anchored?: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs a test on fake time: every wait inside it (a retry's pause, a settings
 * read held past its budget, a close read that never answers) passes at once,
 * in the order the real clock would run them.
 */
async function onFakeTime(run: () => Promise<void>): Promise<void> {
  jest.useFakeTimers();
  try {
    const pending = run();
    pending.catch(() => undefined);
    await jest.runAllTimersAsync();
    await pending;
  } finally {
    jest.useRealTimers();
  }
}

function setup({
  data = fakeData(),
  renderChart = jest.fn(async () => CARD),
  activityEnabled = false,
  fastPathMs = 200,
  settings = {},
  settingsDelayMs = 0,
  canSign = true,
  anchored = false,
}: Setup = {}) {
  const rest = fakeRest();
  const background: Promise<unknown>[] = [];
  const outcomes: unknown[] = [];
  const settingsStore: jest.Mocked<SettingsStore> = {
    get: jest.fn(async (scope) => {
      if (settingsDelayMs) await sleep(settingsDelayMs);
      const stored = settings[scopeKey(scope)];
      if (anchored) return stored ?? null;
      return { asPosted: false, ...stored };
    }),
    put: jest.fn(async () => undefined),
  };
  const launches: [string, unknown][] = [];
  const warmCharts = jest.fn(async () => undefined);
  const grants: SettingsGrant[] = [];
  const deps: HandlerDeps = {
    data,
    rest,
    activityEnabled,
    now: () => NOW,
    waitUntil: (p) => {
      background.push(p);
    },
    fastPathMs,
    onOutcome: (o) => outcomes.push(o),
    settingsStore,
    rememberLaunch: async (channelId, state) => {
      launches.push([channelId, state]);
    },
    settingsUrl: (grant) => {
      grants.push(grant);
      return canSign
        ? `https://shorted.com.au/discord/settings?t=signed`
        : null;
    },
    renderChart,
    warmCharts,
  };
  return {
    data,
    renderChart,
    warmCharts,
    rest,
    outcomes,
    settingsStore,
    launches,
    grants,
    handle: (interaction: Interaction) => handleInteraction(interaction, deps),
    settle: () => Promise.all(background),
  };
}

// Someone in a DM, so the settings read has a scope (a person's). Most tests
// are about the chart, not whose it is.
const base = {
  id: "1",
  application_id: "app-1",
  token: "tok-1",
  user: { id: "1290000000000000009" },
};

function command(
  name: string,
  options: Record<string, string | number> = {},
): Interaction {
  return {
    ...base,
    type: InteractionType.APPLICATION_COMMAND,
    data: {
      name,
      options: Object.entries(options).map(([n, value]) => ({
        name: n,
        type: typeof value === "number" ? 4 : 3,
        value,
      })),
    },
  };
}

function component(custom_id: string, values?: string[]): Interaction {
  return {
    ...base,
    type: InteractionType.MESSAGE_COMPONENT,
    data: { custom_id, component_type: values ? 3 : 2, values },
  };
}

function messageOf(response: InteractionResponse): MessagePayload {
  if (
    !("data" in response) ||
    !response.data ||
    !("allowed_mentions" in response.data)
  ) {
    throw new Error(`no message in response type ${response.type}`);
  }
  return response.data;
}

const never = () => new Promise<never>(() => undefined);

/**
 * A chart reply: the deferral Discord gets at once, then the edit that
 * delivers the chart with its card (only a webhook call can upload one).
 */
async function deliveredChart(
  t: { rest: jest.Mocked<DiscordRest>; settle: () => Promise<unknown> },
  response: InteractionResponse,
  deferral: number = InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
): Promise<MessagePayload> {
  expect(response).toEqual({ type: deferral });
  await t.settle();
  expect(t.rest.editOriginal).toHaveBeenCalledTimes(1);
  return t.rest.editOriginal.mock.calls[0]![2];
}

/** The chart a message shows, as its card's file name says. */
function chartShown(message: MessagePayload): string {
  return message.embeds![0]!.image!.url;
}

describe("handleInteraction", () => {
  it("answers Discord's PING", async () => {
    const { handle } = setup();
    expect(await handle({ ...base, type: InteractionType.PING })).toEqual({
      type: InteractionResponseType.PONG,
    });
  });

  describe("/stock and /chart", () => {
    it("defers, then posts the chart with its card attached", async () => {
      const t = setup();
      const message = await deliveredChart(
        t,
        await t.handle(command("stock", { code: "bhp" })),
      );
      expect(message.flags).toBeUndefined();
      expect(message.embeds![0]!.title).toBe("BHP · BHP Group");
      expect(chartShown(message)).toBe("attachment://BHP-short-1y.png");
      expect(message.files).toEqual([
        expect.objectContaining({
          name: "BHP-short-1y.png",
          data: CARD,
          contentType: "image/png",
        }),
      ]);
      expect(t.data.stockSummary).toHaveBeenCalledWith("BHP");
      expect(t.renderChart).toHaveBeenCalledWith({
        code: "BHP",
        view: "short",
        period: "1y",
      });
    });

    it("charts the view and period asked for", async () => {
      const t = setup();
      const message = await deliveredChart(
        t,
        await t.handle(
          command("chart", { code: "BHP", view: "combined", period: "6m" }),
        ),
      );
      expect(chartShown(message)).toBe("attachment://BHP-combined-6m.png");
    });

    it("points at the card's URL when the card cannot be drawn", async () => {
      const t = setup({ renderChart: jest.fn(async () => null) });
      const message = await deliveredChart(
        t,
        await t.handle(command("chart", { code: "BHP", period: "3m" })),
      );
      const url = new URL(chartShown(message));
      expect(url.pathname).toBe("/chart/BHP/image");
      expect(url.searchParams.get("period")).toBe("3m");
      expect(message.files).toBeUndefined();
    });

    it("points at the card's URL when the renderer throws", async () => {
      const t = setup({
        renderChart: jest.fn(() => {
          throw new Error("no resvg");
        }),
      });
      const message = await deliveredChart(
        t,
        await t.handle(command("stock", { code: "BHP" })),
      );
      expect(chartShown(message)).toContain("/chart/BHP/image");
    });

    it("finds a stock by company name", async () => {
      const t = setup();
      const message = await deliveredChart(
        t,
        await t.handle(command("stock", { code: "Pilbara" })),
      );
      expect(t.data.search).toHaveBeenCalledWith("Pilbara", 1);
      expect(message.embeds![0]!.title).toBe("PLS · Pilbara Minerals");
      expect(chartShown(message)).toBe("attachment://PLS-short-1y.png");
    });

    it("searches a code-shaped word that is not a listed code", async () => {
      const t = setup();
      const message = await deliveredChart(
        t,
        await t.handle(command("stock", { code: "PILB" })),
      );
      expect(t.data.stockSummary).toHaveBeenCalledWith("PILB");
      expect(message.embeds![0]!.title).toBe("PLS · Pilbara Minerals");
      // The card drawn for the typed code is not the one sent.
      expect(chartShown(message)).toBe("attachment://PLS-short-1y.png");
    });

    it("tells only the asker when nothing matches", async () => {
      const { handle } = setup();
      const message = messageOf(
        await handle(command("stock", { code: "ZZZZ" })),
      );
      expect(message.flags).toBe(MessageFlags.EPHEMERAL);
      expect(message.content).toContain("ZZZZ");
      expect(message.embeds).toBeUndefined();
    });

    it("defers a slow reply and edits it in when it lands", async () => {
      let release!: (s: StockSummary) => void;
      const data = fakeData({
        stockSummary: jest.fn(
          () => new Promise<StockSummary | null>((r) => (release = r)),
        ),
      });
      const { handle, rest, settle, outcomes } = setup({
        data,
        fastPathMs: 20,
      });

      const response = await handle(command("stock", { code: "BHP" }));
      expect(response).toEqual({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
      });
      expect(rest.editOriginal).not.toHaveBeenCalled();

      release(STOCKS.BHP!);
      await settle();
      expect(rest.editOriginal).toHaveBeenCalledTimes(1);
      const [app, token, edit] = rest.editOriginal.mock.calls[0]!;
      expect([app, token]).toEqual(["app-1", "tok-1"]);
      expect(edit.embeds![0]!.title).toBe("BHP · BHP Group");
      expect(outcomes).toContainEqual({
        action: "command_stock",
        status: "success",
        delivery: "deferred",
      });
    });

    it("replaces a slow public 'thinking' with a private note when nothing matches", async () => {
      let release!: (s: StockSummary | null) => void;
      const data = fakeData({
        stockSummary: jest.fn(
          () => new Promise<StockSummary | null>((r) => (release = r)),
        ),
      });
      const { handle, rest, settle } = setup({ data, fastPathMs: 20 });

      await handle(command("stock", { code: "ZZZZ" }));
      release(null);
      await settle();
      expect(rest.editOriginal).not.toHaveBeenCalled();
      expect(rest.deleteOriginal).toHaveBeenCalledWith("app-1", "tok-1");
      expect(rest.followUp.mock.calls[0]![2].flags).toBe(
        MessageFlags.EPHEMERAL,
      );
    });

    it("answers a failure privately instead of leaving Discord to time out", async () => {
      const data = fakeData({
        stockSummary: jest.fn(async () => Promise.reject(new Error("boom"))),
      });
      const { handle, outcomes } = setup({ data });
      jest.spyOn(console, "error").mockImplementation(() => undefined);
      const message = messageOf(
        await handle(command("stock", { code: "BHP" })),
      );
      expect(message.flags).toBe(MessageFlags.EPHEMERAL);
      expect(message.content).toContain("went wrong");
      expect(outcomes).toContainEqual({
        action: "command_stock",
        status: "error",
        delivery: "immediate",
      });
    });
  });

  describe("chart buttons", () => {
    it("redraw the chart in place, its new card uploaded with the edit", async () => {
      const t = setup();
      const message = await deliveredChart(
        t,
        await t.handle(
          component(
            chartCustomId("period", {
              code: "BHP",
              view: "price",
              period: "3m",
            }),
          ),
        ),
        InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
      );
      expect(chartShown(message)).toBe("attachment://BHP-price-3m.png");
      expect(message.files![0]!.data).toBe(CARD);
      // The stock and the card are read side by side.
      expect(t.renderChart).toHaveBeenCalledTimes(1);
    });

    it("defer at once, without racing the fast path", async () => {
      const t = setup({ fastPathMs: 2000 });
      const started = Date.now();
      const response = await t.handle(
        component(
          chartCustomId("view", { code: "BHP", view: "short", period: "1y" }),
        ),
      );
      expect(response).toEqual({
        type: InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
      });
      expect(Date.now() - started).toBeLessThan(500);
      await t.settle();
    });

    it("leave the chart alone, and tell the presser, when the stock cannot be read", () =>
      onFakeTime(async () => {
        const data = fakeData({ stockSummary: jest.fn(async () => null) });
        const { handle, rest, settle } = setup({ data });
        const response = await handle(
          component(
            chartCustomId("view", { code: "BHP", view: "short", period: "1y" }),
          ),
        );
        expect(response).toEqual({
          type: InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
        });
        await settle();
        expect(rest.editOriginal).not.toHaveBeenCalled();
        expect(rest.followUp.mock.calls[0]![2].flags).toBe(
          MessageFlags.EPHEMERAL,
        );
      }));

    it("defer a slow redraw without showing anything, then edit the message", async () => {
      let release!: (s: StockSummary) => void;
      const data = fakeData({
        stockSummary: jest.fn(
          () => new Promise<StockSummary | null>((r) => (release = r)),
        ),
      });
      const { handle, rest, settle } = setup({ data, fastPathMs: 20 });
      const response = await handle(
        component(
          chartCustomId("view", {
            code: "BHP",
            view: "combined",
            period: "1y",
          }),
        ),
      );
      expect(response).toEqual({
        type: InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
      });
      release(STOCKS.BHP!);
      await settle();
      expect(rest.editOriginal).toHaveBeenCalledTimes(1);
      expect(rest.editOriginal.mock.calls[0]![2].flags).toBeUndefined();
    });

    it("post a private note, not an edit, when a slow redraw fails", () =>
      onFakeTime(async () => {
        let release!: (s: StockSummary | null) => void;
        const data = fakeData({
          stockSummary: jest
            .fn()
            .mockImplementationOnce(
              () => new Promise<StockSummary | null>((r) => (release = r)),
            )
            // The retry finds nothing either.
            .mockResolvedValue(null),
        });
        const { handle, rest, settle } = setup({ data, fastPathMs: 20 });
        await handle(
          component(
            chartCustomId("view", { code: "BHP", view: "short", period: "1y" }),
          ),
        );
        release(null);
        await settle();
        expect(rest.editOriginal).not.toHaveBeenCalled();
        expect(rest.deleteOriginal).not.toHaveBeenCalled();
        expect(rest.followUp.mock.calls[0]![2].flags).toBe(
          MessageFlags.EPHEMERAL,
        );
      }));
  });

  it("read the stock again once when a read comes back empty", () =>
    onFakeTime(async () => {
      const data = fakeData({
        stockSummary: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockImplementation(async (code: string) => STOCKS[code] ?? null),
      });
      const t = setup({ data });
      const message = await deliveredChart(
        t,
        await t.handle(
          component(
            chartCustomId("period", {
              code: "BHP",
              view: "short",
              period: "6m",
            }),
          ),
        ),
        InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
      );
      expect(data.stockSummary).toHaveBeenCalledTimes(2);
      expect(chartShown(message)).toBe("attachment://BHP-short-6m.png");
    }));

  it("have the cards one press away drawn once the chart is out", async () => {
    const t = setup();
    await deliveredChart(
      t,
      await t.handle(
        component(
          chartCustomId("period", { code: "BHP", view: "price", period: "3m" }),
        ),
      ),
      InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
    );
    expect(t.warmCharts).toHaveBeenCalledWith({
      code: "BHP",
      view: "price",
      period: "3m",
    });
  });

  describe("the Interactive button", () => {
    const id = activityCustomId({
      code: "CBA",
      view: "combined",
      period: "6m",
    });

    it("launches the Activity at the message's chart, handed over by channel", async () => {
      // Discord does not pass the button to the Activity, which then opened the
      // server's default stock instead of this one.
      const { handle, launches } = setup({ activityEnabled: true });
      expect(
        await handle({ ...component(id), channel_id: "1290000000000000003" }),
      ).toEqual({ type: InteractionResponseType.LAUNCH_ACTIVITY });
      expect(launches).toEqual([
        [
          "1290000000000000003",
          { code: "CBA", view: "combined", period: "6m" },
        ],
      ]);
    });

    it("launches the Activity when it is enabled", async () => {
      const { handle } = setup({ activityEnabled: true });
      expect(await handle(component(id))).toEqual({
        type: InteractionResponseType.LAUNCH_ACTIVITY,
      });
    });

    it("explains, privately, when it is not", async () => {
      const { handle } = setup({ activityEnabled: false });
      const message = messageOf(await handle(component(id)));
      expect(message.flags).toBe(MessageFlags.EPHEMERAL);
    });
  });

  it("charts a stock picked from a list as a new message", async () => {
    const t = setup();
    const message = await deliveredChart(
      t,
      await t.handle(component("pick", ["PLS"])),
    );
    expect(message.embeds![0]!.title).toBe("PLS · Pilbara Minerals");
  });

  it("answers an unknown control privately", async () => {
    const { handle } = setup();
    const message = messageOf(await handle(component("from-an-old-version")));
    expect(message.flags).toBe(MessageFlags.EPHEMERAL);
  });

  it("/search lists matches", async () => {
    const { handle, data } = setup();
    const message = messageOf(
      await handle(command("search", { query: "lith" })),
    );
    expect(data.search).toHaveBeenCalledWith("lith", 10);
    expect(message.embeds![0]!.description).toContain("PLS");
  });

  it("/top clamps the count to Discord's 25-option menu", async () => {
    const { handle, data } = setup();
    await handle(command("top", { count: 500 }));
    expect(data.topShorts).toHaveBeenLastCalledWith(25);
    await handle(command("top", { count: 1 }));
    expect(data.topShorts).toHaveBeenLastCalledWith(5);
    await handle(command("top"));
    expect(data.topShorts).toHaveBeenLastCalledWith(10);
  });

  it("/help answers at once, privately", async () => {
    const { handle, data } = setup();
    const message = messageOf(await handle(command("help")));
    expect(message.flags).toBe(MessageFlags.EPHEMERAL);
    expect(data.stockSummary).not.toHaveBeenCalled();
  });

  it("answers a command it no longer has", async () => {
    const { handle } = setup();
    expect(messageOf(await handle(command("movers"))).flags).toBe(
      MessageFlags.EPHEMERAL,
    );
  });

  describe("autocomplete", () => {
    function typing(value: string): Interaction {
      return {
        ...base,
        type: InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE,
        data: {
          name: "stock",
          options: [{ name: "code", type: 3, value, focused: true }],
        },
      };
    }

    it("searches as the user types", async () => {
      const { handle } = setup();
      const response = await handle(typing("pil"));
      expect(response).toEqual({
        type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
        data: {
          choices: [
            { name: "PLS · Pilbara Minerals · 12.30% short", value: "PLS" },
            { name: "LTR · Liontown Resources · 8.10% short", value: "LTR" },
          ],
        },
      });
    });

    it("offers the most shorted stocks before anything is typed", async () => {
      const { handle, data } = setup();
      await handle(typing(""));
      expect(data.topShorts).toHaveBeenCalledWith(25);
      expect(data.search).not.toHaveBeenCalled();
    });

    it("keeps a typed code on offer when search has nothing", async () => {
      const { handle } = setup();
      const response = await handle(typing("wbt"));
      expect(response).toEqual({
        type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
        data: { choices: [{ name: "WBT", value: "WBT" }] },
      });
    });

    it("answers in time even when search hangs", async () => {
      const data = fakeData({ search: jest.fn(never) });
      const { handle } = setup({ data, fastPathMs: 20 });
      const response = await handle(typing("cba"));
      expect(response).toEqual({
        type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
        data: { choices: [{ name: "CBA", value: "CBA" }] },
      });
    });
  });
});

const GUILD = "1290000000000000001";
const MEMBER = "1290000000000000002";
const CHANNEL = "1290000000000000003";
const MANAGE_GUILD = String(1 << 5);

/** A command as a server member sends it. */
function inServer(interaction: Interaction, permissions = "0"): Interaction {
  return {
    ...interaction,
    guild_id: GUILD,
    channel_id: CHANNEL,
    member: { user: { id: MEMBER }, permissions },
  };
}

/** A command as someone sends it in a DM with the bot. */
function inDm(interaction: Interaction): Interaction {
  return { ...interaction, channel_id: CHANNEL, user: { id: MEMBER } };
}

describe("settings", () => {
  it("start /stock with the server's chart and period", async () => {
    const t = setup({
      settings: { [`guild:${GUILD}`]: { view: "combined", period: "3m" } },
    });
    const message = await deliveredChart(
      t,
      await t.handle(inServer(command("stock", { code: "BHP" }))),
    );
    expect(chartShown(message)).toBe("attachment://BHP-combined-3m.png");
  });

  it("open the default stock when no code is given", async () => {
    const t = setup({
      settings: { [`guild:${GUILD}`]: { code: "PLS" } },
    });
    const message = await deliveredChart(
      t,
      await t.handle(inServer(command("chart"))),
    );
    expect(message.embeds![0]!.title).toBe("PLS · Pilbara Minerals");
  });

  it("ask for a stock, privately, when none is given or set", async () => {
    const { handle } = setup();
    const message = messageOf(await handle(inServer(command("stock"))));
    expect(message.flags).toBe(MessageFlags.EPHEMERAL);
    expect(message.content).toContain("/settings");
  });

  it("yield to what the command says", async () => {
    const t = setup({
      settings: { [`guild:${GUILD}`]: { view: "combined", period: "3m" } },
    });
    const message = await deliveredChart(
      t,
      await t.handle(
        inServer(
          command("chart", { code: "BHP", view: "price", period: "max" }),
        ),
      ),
    );
    expect(chartShown(message)).toBe("attachment://BHP-price-max.png");
  });

  it("are the server's over the member's in a server, and the member's in a DM", async () => {
    const settings = {
      [`guild:${GUILD}`]: { view: "price" as const },
      [`user:${MEMBER}`]: { view: "combined" as const, period: "6m" as const },
    };
    // A field the server leaves unset falls through to the member's.
    const server = setup({ settings });
    expect(
      chartShown(
        await deliveredChart(
          server,
          await server.handle(inServer(command("stock", { code: "BHP" }))),
        ),
      ),
    ).toBe("attachment://BHP-price-6m.png");
    const dm = setup({ settings });
    expect(
      chartShown(
        await deliveredChart(
          dm,
          await dm.handle(inDm(command("stock", { code: "BHP" }))),
        ),
      ),
    ).toBe("attachment://BHP-combined-6m.png");
  });

  it("give way to the built-ins when the store is slow", () =>
    onFakeTime(async () => {
      const t = setup({
        fastPathMs: 2000,
        settingsDelayMs: 900,
        settings: { [`guild:${GUILD}`]: { view: "price" } },
      });
      const message = await deliveredChart(
        t,
        await t.handle(inServer(command("stock", { code: "BHP" }))),
      );
      expect(chartShown(message)).toBe("attachment://BHP-short-1y.png");
    }));

  it("chart a picked stock with the server's chart", async () => {
    const t = setup({
      settings: { [`guild:${GUILD}`]: { view: "combined" } },
    });
    const message = await deliveredChart(
      t,
      await t.handle(inServer(component("pick", ["PLS"]))),
    );
    expect(chartShown(message)).toBe("attachment://PLS-combined-1y.png");
  });
});

describe("interactive mode", () => {
  const interactive = {
    activityEnabled: true,
    settings: {
      [`guild:${GUILD}`]: {
        interactive: true,
        view: "combined" as const,
        period: "6m" as const,
      },
    },
  };

  it("launches the Activity at the chart, handed over by channel", async () => {
    const { handle, launches } = setup(interactive);
    const response = await handle(
      inServer(command("stock", { code: "pilbara" })),
    );
    expect(response).toEqual({ type: InteractionResponseType.LAUNCH_ACTIVITY });
    expect(launches).toEqual([
      [CHANNEL, { code: "PLS", view: "combined", period: "6m" }],
    ]);
  });

  it("launches from a picked stock too", async () => {
    const { handle, launches } = setup(interactive);
    expect((await handle(inServer(component("pick", ["BHP"])))).type).toBe(
      InteractionResponseType.LAUNCH_ACTIVITY,
    );
    expect(launches[0]![1]).toMatchObject({ code: "BHP" });
  });

  it("answers privately when the stock is not found", async () => {
    const { handle, launches } = setup(interactive);
    const message = messageOf(
      await handle(inServer(command("stock", { code: "nothing" }))),
    );
    expect(message.flags).toBe(MessageFlags.EPHEMERAL);
    expect(launches).toEqual([]);
  });

  it("posts the message when the Activity is off", async () => {
    const t = setup({ ...interactive, activityEnabled: false });
    const message = await deliveredChart(
      t,
      await t.handle(inServer(command("stock", { code: "BHP" }))),
    );
    expect(chartShown(message)).toBe("attachment://BHP-combined-6m.png");
  });

  it("posts the message, deferred, when the lookup outlasts Discord's window", () =>
    onFakeTime(async () => {
      const data = fakeData({
        stockSummary: jest.fn(async (code: string) => {
          await sleep(300);
          return STOCKS[code] ?? null;
        }),
      });
      const { handle, launches, rest, settle } = setup({
        ...interactive,
        data,
        fastPathMs: 100,
      });
      const response = await handle(
        inServer(command("stock", { code: "BHP" })),
      );
      expect(response.type).toBe(
        InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
      );
      await settle();
      expect(rest.editOriginal).toHaveBeenCalledTimes(1);
      expect(launches).toEqual([]);
    }));
});

describe("/settings", () => {
  it("links a manager to the server's settings, privately", async () => {
    const { handle, grants } = setup({
      settings: { [`guild:${GUILD}`]: { code: "PLS", interactive: true } },
    });
    const message = messageOf(
      await handle(inServer(command("settings"), MANAGE_GUILD)),
    );
    expect(message.flags).toBe(MessageFlags.EPHEMERAL);
    expect(message.embeds![0]!.title).toBe("Settings for this server");
    const fields = message.embeds![0]!.fields!;
    expect(fields.find((f) => f.name === "Default stock")!.value).toBe("PLS");
    expect(fields.find((f) => f.name === "Opens as")!.value).toBe(
      "The interactive chart",
    );
    const button = message.components![0]!.components[0]!;
    expect(button).toMatchObject({ label: "Change settings" });
    expect(grants).toEqual([
      {
        scope: { kind: "guild", id: GUILD },
        by: MEMBER,
        expiresAt: Math.floor(NOW.getTime() / 1000) + 30 * 60,
      },
    ]);
  });

  it("gives a member without Manage Server their own settings", async () => {
    const { handle, grants } = setup();
    const message = messageOf(await handle(inServer(command("settings"))));
    expect(message.embeds![0]!.title).toBe("Your settings");
    expect(grants[0]!.scope).toEqual({ kind: "user", id: MEMBER });
  });

  it("refuses a member the server's settings, and says why", async () => {
    const { handle, grants } = setup();
    const message = messageOf(
      await handle(inServer(command("settings", { for: "server" }))),
    );
    expect(message.content).toContain("Manage Server");
    expect(grants).toEqual([]);
  });

  it("gives a manager their own settings when asked", async () => {
    const { handle, grants } = setup();
    await handle(inServer(command("settings", { for: "me" }), MANAGE_GUILD));
    expect(grants[0]!.scope).toEqual({ kind: "user", id: MEMBER });
  });

  it("is personal in a DM", async () => {
    const { handle, grants } = setup();
    await handle(inDm(command("settings")));
    expect(grants[0]!.scope).toEqual({ kind: "user", id: MEMBER });
    const refused = messageOf(
      await handle(inDm(command("settings", { for: "server" }))),
    );
    expect(refused.content).toContain("no server here");
  });

  it("says so when links cannot be signed", async () => {
    const { handle } = setup({ canSign: false });
    const message = messageOf(
      await handle(inServer(command("settings"), MANAGE_GUILD)),
    );
    expect(message.flags).toBe(MessageFlags.EPHEMERAL);
    expect(message.components).toBeUndefined();
  });

  it("defers privately when the store is slow, then replaces the deferral", () =>
    onFakeTime(async () => {
      const { handle, rest, settle } = setup({
        fastPathMs: 50,
        settingsDelayMs: 200,
      });
      const response = await handle(
        inServer(command("settings"), MANAGE_GUILD),
      );
      expect(response).toEqual({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
        data: { flags: MessageFlags.EPHEMERAL },
      });
      await settle();
      expect(rest.deleteOriginal).not.toHaveBeenCalled();
      expect(rest.editOriginal).toHaveBeenCalledTimes(1);
    }));
});

const DAY = "2026-10-19";
const SHORTS = "2026-10-15";
/** The newest close a card drew on a press, which the anchor carries. */
const PRICES = "2026-10-16";
const ANCHOR = { day: DAY, shorts: SHORTS, prices: PRICES };
/** BHP's latest short report is four trading days behind the posting day. */
const BHP_AS_OF = new Date("2026-10-15T00:00:00Z");

function dataAsOf(asOf: Date | null = BHP_AS_OF): jest.Mocked<DiscordData> {
  return fakeData({
    stockSummary: jest.fn(async (code: string) =>
      STOCKS[code] ? { ...STOCKS[code], asOf } : null,
    ),
  });
}

describe("charts kept as posted", () => {
  it("are on by default: a new chart posts anchored ids and draws its card for the anchor", async () => {
    const t = setup({ anchored: true, data: dataAsOf() });
    const message = await deliveredChart(
      t,
      await t.handle(command("stock", { code: "BHP" })),
    );
    // The close is read before the card, and the card is drawn for the
    // anchor the message carries, so the first card is every redraw's card.
    expect(t.renderChart).toHaveBeenCalledWith({
      code: "BHP",
      view: "short",
      period: "1y",
      anchor: ANCHOR,
    });
    expect(message.files![0]!.name).toBe("BHP-short-1y.png");
    expect(message.embeds![0]!.footer!.text).toBe(
      "Source: ASIC short position reports, short positions as of 15 Oct 2026 · As posted 19 Oct 2026 · shorted.com.au",
    );
    const ids = message.components!.flatMap((row) =>
      row.components.flatMap((c) => (c.custom_id ? [c.custom_id] : [])),
    );
    // The period and view buttons (the Interactive one is off here).
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const parsed = parseCustomId(id);
      expect(parsed?.kind === "chart" || parsed?.kind === "activity").toBe(
        true,
      );
      expect(parsed).toMatchObject({ state: { code: "BHP", anchor: ANCHOR } });
    }
  });

  it("are live when the server turns the setting off", async () => {
    const t = setup({
      anchored: true,
      data: dataAsOf(),
      settings: { [`guild:${GUILD}`]: { asPosted: false } },
    });
    const message = await deliveredChart(
      t,
      await t.handle(inServer(command("stock", { code: "BHP" }))),
    );
    expect(t.renderChart).toHaveBeenCalledWith({
      code: "BHP",
      view: "short",
      period: "1y",
    });
    expect(message.embeds![0]!.footer!.text).not.toContain("As posted");
    const periods = message.components![0]!.components.map((c) =>
      parseCustomId(c.custom_id),
    );
    expect(periods).toContainEqual({
      kind: "chart",
      state: { code: "BHP", view: "short", period: "3m" },
    });
  });

  it("date the short positions by the report, never after the posting day", async () => {
    const t = setup({
      anchored: true,
      data: dataAsOf(new Date("2026-10-30T00:00:00Z")),
    });
    await deliveredChart(t, await t.handle(command("stock", { code: "BHP" })));
    expect(t.renderChart).toHaveBeenCalledWith(
      expect.objectContaining({
        anchor: { day: DAY, shorts: DAY, prices: PRICES },
      }),
    );
  });

  it("keep the anchor through a button press, with figures copied from the message", async () => {
    const data = dataAsOf();
    const t = setup({ anchored: true, data });
    const posted = {
      title: "BHP · BHP Group",
      description: "**0.81%** of shares reported short · ▲ +0.12 pp in 30 days",
      fields: [
        { name: "Days to cover", value: "2.0", inline: true },
        { name: "Industry", value: "Materials", inline: true },
      ],
    };
    const message = await deliveredChart(
      t,
      await t.handle({
        ...component(
          chartCustomId("period", {
            code: "BHP",
            view: "short",
            period: "3m",
            anchor: ANCHOR,
          }),
        ),
        message: { id: "9", embeds: [posted] },
      }),
      InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
    );
    // The stock is not read again: the figures are the message's own.
    expect(data.stockSummary).not.toHaveBeenCalled();
    const embed = message.embeds![0]!;
    expect(embed.title).toBe(posted.title);
    expect(embed.description).toBe(posted.description);
    expect(embed.fields).toEqual([
      { name: "Days to cover", value: "2.0", inline: true },
      { name: "Industry", value: "Materials", inline: true },
    ]);
    expect(embed.footer!.text).toBe(
      "Source: ASIC short position reports, short positions as of 15 Oct 2026 · As posted 19 Oct 2026 · shorted.com.au",
    );
    expect(t.renderChart).toHaveBeenCalledWith({
      code: "BHP",
      view: "short",
      period: "3m",
      anchor: ANCHOR,
    });
    // Neighbours keep the anchor, so their cards are the anchored ones.
    expect(t.warmCharts).toHaveBeenCalledWith({
      code: "BHP",
      view: "short",
      period: "3m",
      anchor: ANCHOR,
    });
    const ids = message.components!.flatMap((row) =>
      row.components.flatMap((c) => (c.custom_id ? [c.custom_id] : [])),
    );
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const parsed = parseCustomId(id);
      expect(parsed && "state" in parsed && parsed.state.anchor).toEqual(
        ANCHOR,
      );
    }
  });

  it("change only the view on a press, footer and card for the new view", async () => {
    const t = setup({ anchored: true });
    const message = await deliveredChart(
      t,
      await t.handle({
        ...component(
          chartCustomId("view", {
            code: "BHP",
            view: "price",
            period: "1y",
            anchor: ANCHOR,
          }),
        ),
        message: {
          embeds: [{ title: "BHP · BHP Group", description: "x", fields: [] }],
        },
      }),
      InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
    );
    expect(message.embeds![0]!.footer!.text).toBe(
      "Source: end-of-day ASX prices · As posted 19 Oct 2026 · shorted.com.au",
    );
    expect(t.renderChart).toHaveBeenCalledWith({
      code: "BHP",
      view: "price",
      period: "1y",
      anchor: ANCHOR,
    });
  });

  it.each([
    ["no embed at all", { embeds: [] }],
    ["an embed with no title", { embeds: [{ fields: "nope" }] }],
  ])(
    "answers privately, reads nothing and edits nothing, on a press with %s",
    async (_label, message) => {
      const data = dataAsOf();
      const t = setup({ anchored: true, data });
      const response = await t.handle({
        ...component(
          chartCustomId("period", {
            code: "BHP",
            view: "short",
            period: "6m",
            anchor: ANCHOR,
          }),
        ),
        message: message as Interaction["message"],
      });
      const notice = messageOf(response);
      expect(notice.flags).toBe(MessageFlags.EPHEMERAL);
      expect(notice.content).toContain("can't be redrawn as posted");
      expect(response.type).toBe(
        InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      );
      await t.settle();
      expect(data.stockSummary).not.toHaveBeenCalled();
      expect(t.rest.editOriginal).not.toHaveBeenCalled();
      expect(t.renderChart).not.toHaveBeenCalled();
    },
  );

  it("keep a press on a live chart live, whatever the setting says", async () => {
    const data = dataAsOf();
    const t = setup({ anchored: true, data });
    await deliveredChart(
      t,
      await t.handle({
        ...component(
          chartCustomId("period", { code: "BHP", view: "short", period: "3m" }),
        ),
        message: { embeds: [{ title: "ignored" }] },
      }),
      InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
    );
    expect(data.stockSummary).toHaveBeenCalledWith("BHP");
    expect(t.renderChart).toHaveBeenCalledWith({
      code: "BHP",
      view: "short",
      period: "3m",
    });
  });

  it("hand the anchor to the Activity the Interactive button opens", async () => {
    const { handle, launches } = setup({
      anchored: true,
      activityEnabled: true,
    });
    const id = activityCustomId({
      code: "CBA",
      view: "combined",
      period: "6m",
      anchor: ANCHOR,
    });
    expect(
      await handle({ ...component(id), channel_id: "1290000000000000003" }),
    ).toEqual({ type: InteractionResponseType.LAUNCH_ACTIVITY });
    expect(launches).toEqual([
      [
        "1290000000000000003",
        { code: "CBA", view: "combined", period: "6m", anchor: ANCHOR },
      ],
    ]);
  });

  it("keep a command's Activity live, whatever the setting says", async () => {
    const { handle, launches } = setup({
      anchored: true,
      activityEnabled: true,
      settings: { [`guild:${GUILD}`]: { interactive: true } },
    });
    await handle(inServer(command("stock", { code: "BHP" })));
    expect(launches).toEqual([
      [CHANNEL, { code: "BHP", view: "short", period: "1y" }],
    ]);
  });

  it("show the setting in /settings", async () => {
    const { handle } = setup({ anchored: true });
    const message = messageOf(
      await handle(inServer(command("settings"), MANAGE_GUILD)),
    );
    const buttons = message.embeds![0]!.fields!.find(
      (f) => f.name === "Buttons",
    );
    expect(buttons!.value).toBe("Keep the chart as posted");
  });
});

describe("a new kept chart reads its close before it draws", () => {
  const embed = {
    title: "BHP · BHP Group",
    description: "**0.81%** of shares reported short",
    fields: [],
  };

  function idsOf(message: MessagePayload): ReturnType<typeof parseCustomId>[] {
    return message.components!.flatMap((row) =>
      row.components.flatMap((c) =>
        c.custom_id ? [parseCustomId(c.custom_id)] : [],
      ),
    );
  }

  it("draws the card once, for the anchor the message records", async () => {
    const t = setup({ anchored: true, data: dataAsOf() });
    const message = await deliveredChart(
      t,
      await t.handle(command("stock", { code: "BHP" })),
    );
    expect(t.renderChart).toHaveBeenCalledTimes(1);
    expect(t.renderChart).toHaveBeenCalledWith(
      expect.objectContaining({ anchor: ANCHOR }),
    );
    for (const parsed of idsOf(message)) {
      expect(parsed).toMatchObject({ state: { anchor: ANCHOR } });
    }
    expect(message.files![0]!.data).toBe(CARD);
  });

  it("reads the close before the card is drawn", async () => {
    const t = setup({ anchored: true, data: dataAsOf() });
    await deliveredChart(t, await t.handle(command("stock", { code: "BHP" })));
    expect(t.data.newestClose).toHaveBeenCalledWith("BHP", DAY);
    expect(t.data.newestClose.mock.invocationCallOrder[0]!).toBeLessThan(
      t.renderChart.mock.invocationCallOrder[0]!,
    );
  });

  it("reuses the early close read when the typed code is the stock's code", async () => {
    const t = setup({ anchored: true, data: dataAsOf() });
    await deliveredChart(t, await t.handle(command("stock", { code: "BHP" })));
    expect(t.data.newestClose).toHaveBeenCalledTimes(1);
  });

  it("reads the close again when the typed code resolves to another stock", async () => {
    const t = setup({ anchored: true, data: dataAsOf() });
    const message = await deliveredChart(
      t,
      await t.handle(command("stock", { code: "PILB" })),
    );
    expect(t.data.newestClose).toHaveBeenNthCalledWith(1, "PILB", DAY);
    expect(t.data.newestClose).toHaveBeenNthCalledWith(2, "PLS", DAY);
    expect(message.embeds![0]!.title).toBe("PLS · Pilbara Minerals");
    for (const parsed of idsOf(message)) {
      expect(parsed).toMatchObject({ state: { code: "PLS" } });
    }
  });

  it("is live when the close is null", async () => {
    const t = setup({
      anchored: true,
      data: fakeData({
        stockSummary: dataAsOf().stockSummary,
        newestClose: jest.fn(async () => null),
      }),
    });
    const message = await deliveredChart(
      t,
      await t.handle(command("stock", { code: "BHP" })),
    );
    expect(t.renderChart).toHaveBeenCalledWith({
      code: "BHP",
      view: "short",
      period: "1y",
    });
    expect(message.embeds![0]!.footer!.text).not.toContain("As posted");
    for (const parsed of idsOf(message)) {
      expect(parsed && "state" in parsed && parsed.state.anchor).toBeFalsy();
    }
  });

  it("posts live when a resolved code's close read misses its budget", () =>
    onFakeTime(async () => {
      // A name that resolves to another code reads its close only after the
      // stock read; a read that never answers must not hold the reply past the
      // function's budget. It posts live once LATE_CLOSE_BUDGET_MS has passed.
      const t = setup({
        anchored: true,
        data: fakeData({
          stockSummary: dataAsOf().stockSummary,
          newestClose: jest.fn((code: string) =>
            code === "PLS"
              ? new Promise<string | null>(() => {})
              : Promise.resolve(PRICES_NEWEST),
          ),
        }),
      });
      const started = Date.now();
      const message = await deliveredChart(
        t,
        await t.handle(command("stock", { code: "PILB" })),
      );
      expect(Date.now() - started).toBeLessThan(LATE_CLOSE_BUDGET_MS + 2000);
      expect(message.embeds![0]!.title).toBe("PLS · Pilbara Minerals");
      expect(message.embeds![0]!.footer!.text).not.toContain("As posted");
      for (const parsed of idsOf(message)) {
        expect(parsed && "state" in parsed && parsed.state.anchor).toBeFalsy();
      }
    }));

  it("keeps a server's settings over a member's own when the server's predate the Buttons choice", async () => {
    // The server saved its settings before asPosted existed; the member chose
    // "latest" for themselves. In the server, the server's settings decide.
    const t = setup({
      anchored: true,
      data: dataAsOf(),
      settings: {
        [`guild:${GUILD}`]: { view: "short", period: "1y" },
        "user:1290000000000000009": { asPosted: false },
      },
    });
    const message = await deliveredChart(
      t,
      await t.handle({ ...command("stock", { code: "BHP" }), guild_id: GUILD }),
    );
    expect(message.embeds![0]!.footer!.text).toContain("As posted");
  });

  it("is live when the report date is unknown, and never anchored to a guess", async () => {
    const t = setup({ anchored: true, data: dataAsOf(null) });
    const message = await deliveredChart(
      t,
      await t.handle(command("stock", { code: "BHP" })),
    );
    expect(t.renderChart).toHaveBeenCalledWith({
      code: "BHP",
      view: "short",
      period: "1y",
    });
    expect(message.embeds![0]!.footer!.text).not.toContain("As posted");
    expect(new URL(chartShown(message)).searchParams.has("asof")).toBe(false);
  });

  it("still posts the chart when the card cannot be drawn, with its anchor", async () => {
    const t = setup({
      anchored: true,
      data: dataAsOf(),
      renderChart: jest.fn(async () => null),
    });
    const message = await deliveredChart(
      t,
      await t.handle(command("stock", { code: "BHP" })),
    );
    expect(message.files).toBeUndefined();
    for (const parsed of idsOf(message)) {
      expect(parsed).toMatchObject({ state: { anchor: ANCHOR } });
    }
    const url = new URL(chartShown(message));
    expect(url.searchParams.get("asof")).toBe(DAY);
    expect(url.searchParams.get("prices")).toBe(PRICES);
  });

  it("warms the neighbours with the anchor the message carries", async () => {
    const t = setup({ anchored: true, data: dataAsOf() });
    await deliveredChart(t, await t.handle(command("stock", { code: "BHP" })));
    expect(t.warmCharts).toHaveBeenCalledWith(
      expect.objectContaining({ anchor: ANCHOR }),
    );
  });

  it("keeps a redraw's anchor as it is, and reads no close", async () => {
    const t = setup({ anchored: true });
    const message = await deliveredChart(
      t,
      await t.handle({
        ...component(
          chartCustomId("view", {
            code: "BHP",
            view: "price",
            period: "1y",
            anchor: ANCHOR,
          }),
        ),
        message: { embeds: [embed] },
      }),
      InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
    );
    expect(t.renderChart).toHaveBeenCalledWith({
      code: "BHP",
      view: "price",
      period: "1y",
      anchor: ANCHOR,
    });
    expect(t.data.newestClose).not.toHaveBeenCalled();
    for (const parsed of idsOf(message)) {
      expect(parsed).toMatchObject({ state: { anchor: ANCHOR } });
    }
  });
});

describe("the Buttons setting copy", () => {
  it("is not read by a press, which keeps the message's own anchor", async () => {
    const t = setup({
      anchored: true,
      settings: { [`guild:${GUILD}`]: { asPosted: false } },
      renderChart: jest.fn(async () => CARD),
    });
    await deliveredChart(
      t,
      await t.handle({
        ...component(
          chartCustomId("period", {
            code: "BHP",
            view: "short",
            period: "3m",
            anchor: ANCHOR,
          }),
        ),
        message: { embeds: [{ title: "BHP · BHP Group", fields: [] }] },
        guild_id: GUILD,
        member: { user: { id: MEMBER }, permissions: "0" },
      }),
      InteractionResponseType.DEFERRED_UPDATE_MESSAGE,
    );
    expect(t.settingsStore.get).not.toHaveBeenCalled();
    expect(t.renderChart).toHaveBeenCalledWith(
      expect.objectContaining({ anchor: ANCHOR }),
    );
  });
});
