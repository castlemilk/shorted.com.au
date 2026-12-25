import { getStatisticsWithCache, type AboutPageStatistics } from "~/lib/statistics";

const FALLBACK_STATISTICS: AboutPageStatistics = {
  companyCount: 500,
  industryCount: 25,
  latestUpdateDate: null,
};

const STATISTICS_TIMEOUT_MS = 4000;

export async function getStatisticsWithTimeout(): Promise<AboutPageStatistics> {
  return new Promise((resolve) => {
    const timeoutId = setTimeout(() => {
      resolve(FALLBACK_STATISTICS);
    }, STATISTICS_TIMEOUT_MS);

    getStatisticsWithCache()
      .then(({ data }) => {
        clearTimeout(timeoutId);
        if (data.companyCount > 0) {
          resolve(data);
        } else {
          resolve(FALLBACK_STATISTICS);
        }
      })
      .catch(() => {
        clearTimeout(timeoutId);
        resolve(FALLBACK_STATISTICS);
      });
  });
}
