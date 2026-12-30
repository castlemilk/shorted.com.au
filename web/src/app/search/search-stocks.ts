import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { SearchService } from "~/gen/shorts/v1alpha1/search_pb";
import { SHORTS_API_URL, serverFetchWithUserAgent } from "~/app/actions/config";

export interface SearchResultStock {
  productCode: string;
  name: string;
  percentageShorted?: number;
}

/** The matches, or null when the search did not answer. That is not "nothing matched". */
export async function searchStocks(query: string): Promise<SearchResultStock[] | null> {
  if (!query) return [];
  try {
    const transport = createConnectTransport({
      fetch: serverFetchWithUserAgent,
      baseUrl: SHORTS_API_URL,
    });
    const client = createClient(SearchService, transport);
    const resp = await client.searchStocks({
      query,
      limit: 30,
      includeDetails: false,
    });
    return resp.stocks.map((s) => ({
      productCode: s.productCode,
      name: s.name,
      percentageShorted: s.percentageShorted,
    }));
  } catch (error) {
    console.error("The stock search failed:", error);
    return null;
  }
}
