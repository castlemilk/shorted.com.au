"use client";

import { X, Funnel, Building2, Coins, Tag, Sparkles } from "lucide-react";
import { Button } from "~/@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/@/components/ui/select";
import type { StockSearchFilters } from "~/@/lib/use-search-filters";
import { cn } from "~/@/lib/utils";
import { INDUSTRIES, MARKET_CAP_RANGES } from "./filter-options";

// Industry icon mapping
const getIndustryIcon = (industry: string) => {
  const icons: Record<string, string> = {
    Banks: "🏦",
    "Financial Services": "🏦",
    Insurance: "🛡️",
    Materials: "⛏️",
    "Health Care Equipment & Services": "🏥",
    "Pharmaceuticals, Biotechnology & Life Sciences": "💊",
    "Software & Services": "💻",
    "Technology Hardware & Equipment": "💻",
    "Semiconductors & Semiconductor Equipment": "💻",
    Energy: "⚡",
    "Real Estate Management & Development": "🏢",
    "Equity Real Estate Investment Trusts (REITs)": "🏢",
    "Consumer Discretionary Distribution & Retail": "🛍️",
    "Consumer Staples Distribution & Retail": "🛒",
    "Food, Beverage & Tobacco": "🛒",
    "Capital Goods": "🏭",
    Transportation: "🚚",
    "Automobiles & Components": "🚗",
    Utilities: "💡",
    "Telecommunication Services": "📡",
  };
  return icons[industry] ?? "📊";
};

interface StockSearchFiltersProps {
  filters: StockSearchFilters;
  onUpdateFilter: (
    key: keyof StockSearchFilters,
    value: string | string[] | null,
  ) => void;
  onClearFilters: () => void;
}

export function StockSearchFiltersView({
  filters,
  onUpdateFilter,
  onClearFilters,
}: StockSearchFiltersProps) {
  const hasActiveFilters =
    (filters.industry !== null && filters.industry !== "") ||
    (filters.marketCap !== null && filters.marketCap !== "") ||
    filters.tags.length > 0;

  const activeFilterCount = [
    filters.industry ? 1 : 0,
    filters.marketCap ? 1 : 0,
    filters.tags.length,
  ].reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-4">
      {/* Filter Row */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Filter Label */}
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <div className="p-1.5 rounded-lg bg-muted">
            <Funnel className="w-3.5 h-3.5" />
          </div>
          <span className="font-medium">Filters</span>
          {activeFilterCount > 0 && (
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold">
              {activeFilterCount}
            </span>
          )}
        </div>

        {/* Industry Filter */}
        <Select
          value={filters.industry ?? "all"}
          onValueChange={(value) =>
            onUpdateFilter("industry", value === "all" ? null : value)
          }
        >
          <SelectTrigger 
            className={cn(
              "w-auto min-w-[160px] max-w-full h-9 rounded-xl border-border/50 bg-muted/50",
              "hover:bg-muted hover:border-border transition-colors duration-200 ease-out",
              "focus:ring-2 focus:ring-ring focus:border-ring",
              filters.industry && "bg-primary/10 border-primary/30 text-primary"
            )}
          >
            <div className="flex min-w-0 items-center gap-2 [&>span]:truncate">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <SelectValue placeholder="Industry" />
            </div>
          </SelectTrigger>
          <SelectContent className="rounded-xl border-border/50 bg-card/95 backdrop-blur-xl shadow-xl">
            <SelectItem value="all" className="rounded-lg">
              <div className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-muted-foreground" />
                <span>All Industries</span>
              </div>
            </SelectItem>
            {INDUSTRIES.map((industry) => (
              <SelectItem key={industry} value={industry} className="rounded-lg">
                <div className="flex items-center gap-2">
                  <span>{getIndustryIcon(industry)}</span>
                  <span>{industry}</span>
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Market Cap Filter */}
        <Select
          value={filters.marketCap ?? "all"}
          onValueChange={(value) =>
            onUpdateFilter("marketCap", value === "all" ? null : value)
          }
        >
          <SelectTrigger 
            className={cn(
              "w-auto min-w-[150px] h-9 rounded-xl border-border/50 bg-muted/50",
              "hover:bg-muted hover:border-border transition-colors duration-200 ease-out",
              "focus:ring-2 focus:ring-ring focus:border-ring",
              filters.marketCap && "bg-orange-500/10 border-orange-500/30 text-orange-700 dark:text-orange-300"
            )}
          >
            <div className="flex items-center gap-2">
              <Coins className="w-3.5 h-3.5" />
              <SelectValue placeholder="Market Cap" />
            </div>
          </SelectTrigger>
          <SelectContent className="rounded-xl border-border/50 bg-card/95 backdrop-blur-xl shadow-xl">
            <SelectItem value="all" className="rounded-lg">
              <div className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-muted-foreground" />
                <span>Any Size</span>
              </div>
            </SelectItem>
            {MARKET_CAP_RANGES.map((range) => (
              <SelectItem key={range.value} value={range.value} className="rounded-lg">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{range.label}</span>
                  <span className="text-muted-foreground text-xs">{range.sublabel}</span>
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Clear All Button */}
        {hasActiveFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onClearFilters}
            className={cn(
              "h-9 px-3 rounded-xl text-muted-foreground",
              "hover:text-destructive hover:bg-destructive/10",
              "transition-colors duration-200 ease-out"
            )}
          >
            <span>Clear all</span>
            <X className="ml-1.5 h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      {/* Active Filters Pills */}
      {hasActiveFilters && (
        <div className="flex flex-wrap gap-2 animate-in fade-in slide-in-from-top-2 duration-300">
          {filters.industry && (
            <div className={cn(
              "inline-flex items-center gap-2 px-3 py-1.5 rounded-full",
              "bg-primary/10",
              "border border-primary/25 text-sm",
              "animate-in fade-in zoom-in-95 duration-200"
            )}>
              <span className="text-primary font-medium">
                {getIndustryIcon(filters.industry)} {filters.industry}
              </span>
              <button
                onClick={() => onUpdateFilter("industry", null)}
                className="p-0.5 rounded-full hover:bg-primary/20 transition-colors"
              >
                <X className="h-3 w-3 text-primary" />
              </button>
            </div>
          )}
          
          {filters.marketCap && (
            <div className={cn(
              "inline-flex items-center gap-2 px-3 py-1.5 rounded-full",
              "bg-orange-500/10",
              "border border-orange-500/25 text-sm",
              "animate-in fade-in zoom-in-95 duration-200"
            )}>
              <Coins className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
              <span className="text-orange-700 dark:text-orange-300 font-medium">
                {MARKET_CAP_RANGES.find((r) => r.value === filters.marketCap)?.label}
              </span>
              <button
                onClick={() => onUpdateFilter("marketCap", null)}
                className="p-0.5 rounded-full hover:bg-orange-500/20 transition-colors"
              >
                <X className="h-3 w-3 text-orange-600 dark:text-orange-400" />
              </button>
            </div>
          )}
          
          {filters.tags.map((tag) => (
            <div 
              key={tag}
              className={cn(
                "inline-flex items-center gap-2 px-3 py-1.5 rounded-full",
                "bg-amber-500/10",
                "border border-amber-500/25 text-sm",
                "animate-in fade-in zoom-in-95 duration-200"
              )}
            >
              <Tag className="w-3 h-3 text-amber-600 dark:text-amber-400" />
              <span className="text-amber-700 dark:text-amber-300 font-medium">
                #{tag}
              </span>
              <button
                onClick={() =>
                  onUpdateFilter(
                    "tags",
                    filters.tags.filter((t) => t !== tag)
                  )
                }
                className="p-0.5 rounded-full hover:bg-amber-500/20 transition-colors"
              >
                <X className="h-3 w-3 text-amber-600 dark:text-amber-400" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
