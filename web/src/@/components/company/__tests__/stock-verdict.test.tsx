import { render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StockVerdict } from "../stock-verdict";
import { getStockVerdictClient } from "~/app/actions/client/getStockVerdictClient";

jest.mock("~/app/actions/client/getStockVerdictClient", () => ({
  getStockVerdictClient: jest.fn(),
}));

function renderVerdict() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <StockVerdict stockCode="LOT" />
    </QueryClientProvider>,
  );
  return { ...view, client: queryClient };
}

describe("StockVerdict", () => {
  afterEach(() => jest.clearAllMocks());

  it("asks for the stock's verdict", () => {
    jest.mocked(getStockVerdictClient).mockResolvedValue(null as never);
    renderVerdict();
    expect(getStockVerdictClient).toHaveBeenCalledWith("LOT");
  });

  it("draws nothing, and asks once, when the API has it switched off (NotFound)", async () => {
    jest.mocked(getStockVerdictClient).mockRejectedValue(new Error("[not_found] the stock verdict is switched off"));
    const { container, client } = renderVerdict();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(getStockVerdictClient).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
  });
});
