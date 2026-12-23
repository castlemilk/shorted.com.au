"use client";

import { useQuery } from "@tanstack/react-query";
import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { NewsService } from "~/gen/shorts/v1alpha1/news_pb";
import { TriangleAlert, ExternalLink } from "lucide-react";
import { NewsSourceBadge } from "~/@/components/ui/news-source-badge";
import Link from "next/link";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { isLinkableStockCode } from "~/@/lib/stock-code";

export function BreakingNewsBanner() {
  const { data } = useQuery({
    queryKey: ["breaking-news"],
    queryFn: async () => {
      const transport = createConnectTransport({
        baseUrl: "",
      });
      const client = createClient(NewsService, transport);
      return client.getMarketNews({ limit: 3, priceSensitiveOnly: true });
    },
    staleTime: 5 * 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
    retry: false,
  });

  if (!data?.articles?.length) return null;

  // The layout wrapper lives INSIDE the component: rendered by the caller it
  // reserved `pb-4` of empty space on every page view that has no price
  // sensitive news, which is most of them.
  return (
    <div className="container mx-auto px-4 pb-4">
      <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/30 rounded-lg p-3 uplift:bg-warn/10 uplift:border-warn/30">
        <div className="flex items-center gap-2 mb-2">
          <TriangleAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 uplift:text-warn" />
          <span className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400 uplift:text-warn">
            Price Sensitive
          </span>
        </div>
        <div className="space-y-2">
          {data.articles.map((article) => {
            const linkableCode = isLinkableStockCode(article.stockCode)
              ? article.stockCode.trim().toUpperCase()
              : null;
            return (
              <div
                key={article.id}
                className="flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <NewsSourceBadge
                    source={article.source}
                    showLogo={true}
                    interactive={false}
                  />
                  {linkableCode && (
                    <Link
                      href={`/shorts/${linkableCode}`}
                      prefetch={false}
                      className="text-xs font-mono font-bold text-primary hover:underline flex-shrink-0"
                    >
                      {linkableCode}
                    </Link>
                  )}
                  <a
                    href={safeExternalHref(article.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 min-w-0 flex-1 group"
                  >
                    <span className="text-sm truncate group-hover:text-primary transition-colors">
                      {article.headline}
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
