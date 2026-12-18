"use server";

import {
  clampGiftsQuery,
  fetchPoliticianGifts,
  type PoliticianGiftsPageData,
  type PoliticianGiftsQuery,
} from "~/server/parliament-v2";

export async function clampPoliticianGiftsQuery(
  input: Partial<PoliticianGiftsQuery> = {},
): Promise<PoliticianGiftsQuery> {
  return clampGiftsQuery(input);
}

export async function loadPoliticianGifts(
  input: Partial<PoliticianGiftsQuery> = {},
): Promise<PoliticianGiftsPageData> {
  return fetchPoliticianGifts(input);
}
