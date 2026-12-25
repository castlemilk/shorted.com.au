import { screenStocks } from "~/app/actions/screenStocks";
import {
  ScreenerSortField,
  SortDirection,
  type ScreenerStock,
} from "~/gen/shorts/v1alpha1/screener_pb";

const DIRECTORY_SIZE = 48;

/** The largest ASX companies, or none when the API is unavailable. */
export async function loadDirectory(): Promise<ScreenerStock[]> {
  try {
    const res = await screenStocks(
      undefined,
      ScreenerSortField.MARKET_CAP,
      SortDirection.DESC,
      DIRECTORY_SIZE,
      0,
    );
    return res?.stocks ?? [];
  } catch {
    return [];
  }
}
