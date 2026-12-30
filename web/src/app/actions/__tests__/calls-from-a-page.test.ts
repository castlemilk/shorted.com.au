/** @jest-environment jsdom */
import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { screenStocks } from "../screenStocks";
import { searchStocks } from "../searchStocks";

jest.mock("@connectrpc/connect-web", () => ({ createConnectTransport: jest.fn(() => "transport") }));
jest.mock("@connectrpc/connect", () => ({ createClient: jest.fn() }));

// The API refuses a page's call that names its own User-Agent, as our servers'
// calls do: the search on /stocks and the screener found nothing on the live
// site. A page must ask its own address, which next.config.mjs passes on.
it.each([
  ["the stock search", () => searchStocks("bank")],
  ["the screener", () => screenStocks()],
])("%s asks the page's own address, without our servers' fetch", async (_name, ask) => {
  const answer = { stocks: [] };
  jest.mocked(createClient).mockReturnValue({
    searchStocks: () => Promise.resolve(answer),
    screenStocks: () => Promise.resolve(answer),
  } as never);
  jest.mocked(createConnectTransport).mockClear();

  expect(await ask()).toBe(answer);
  const [options] = jest.mocked(createConnectTransport).mock.calls[0]!;
  expect(options.baseUrl).toBe("");
  // Any fetch of its own sends the page's call as it is, with no User-Agent added.
  const sent = jest.fn().mockResolvedValue({ ok: true });
  global.fetch = sent;
  const call = { method: "POST", headers: { "content-type": "application/proto" } };
  await (options.fetch ?? fetch)("/shorts.v1alpha1.Service/Method", call);
  expect(sent.mock.calls).toEqual([["/shorts.v1alpha1.Service/Method", call]]);
});
