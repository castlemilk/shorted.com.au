"use client";

import React, {
  useState,
  useCallback,
  useEffect,
  useRef,
  useMemo,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "~/@/components/ui/dialog";
import { Button } from "~/@/components/ui/button";
import { Input } from "~/@/components/ui/input";
import { Label } from "~/@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/@/components/ui/select";
import { type WidgetConfig } from "~/@/types/dashboard";
import { widgetRegistry } from "@/lib/widget-registry";
import { Badge } from "~/@/components/ui/badge";
import { Switch } from "~/@/components/ui/switch";
import { Checkbox } from "~/@/components/ui/checkbox";
import { X } from "lucide-react";
import { StockFinder } from "./stock-finder";
import { widgetMenuId } from "./widget-wrapper";

interface StockSearchFieldProps {
  label: string;
  stocks: string[];
  maxItems: number;
  onStocksChange: (stocks: string[]) => void;
}

function StockSearchField({
  label,
  stocks,
  maxItems,
  onStocksChange,
}: StockSearchFieldProps) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-2 mb-2">
        {stocks.map((stock, index) => (
          <Badge key={index} variant="secondary" className="pl-2">
            {stock}
            <Button
              variant="ghost"
              size="icon"
              className="h-4 w-4 ml-1 hit-target"
              aria-label={`Remove ${stock}`}
              onClick={() => onStocksChange(stocks.filter((s) => s !== stock))}
            >
              <X className="h-3 w-3" />
            </Button>
          </Badge>
        ))}
      </div>
      {stocks.length < maxItems && (
        <StockFinder
          taken={stocks}
          onAdd={(code) => onStocksChange([...stocks, code])}
        />
      )}
      <p className="text-xs text-muted-foreground">
        {stocks.length}/{maxItems} stocks
      </p>
    </div>
  );
}

interface WidgetConfigDialogProps {
  widget: WidgetConfig | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (config: WidgetConfig) => void;
}

export function WidgetConfigDialog({
  widget,
  open,
  onOpenChange,
  onSave,
}: WidgetConfigDialogProps) {
  const [config, setConfig] = useState<WidgetConfig | null>(widget);

  // Update config when widget prop changes. The page forgets the widget as it closes the dialog:
  // what is drawn then stays while it fades, in place of a moment of "No widget selected".
  React.useEffect(() => {
    if (widget) setConfig(widget);
  }, [widget]);

  const handleSave = () => {
    if (config) {
      onSave(config);
    }
  };

  if (!config) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Configure Widget</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <p className="text-sm text-muted-foreground">No widget selected</p>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  // The menu item that opened this is gone by then.
  const backToTile = (event: Event) => {
    const button = document.getElementById(widgetMenuId(config.id));
    if (!button) return;
    event.preventDefault();
    button.focus();
  };

  const definition = widgetRegistry.getDefinition(config.type);
  const schema = definition?.configSchema as
    | {
        type?: string;
        properties?: Record<string, Record<string, unknown>>;
      }
    | undefined;

  const updateSetting = (key: string, value: unknown) => {
    setConfig({
      ...config,
      settings: {
        ...config.settings,
        [key]: value,
      },
    });
  };

  const renderField = (key: string, fieldSchema: Record<string, unknown>) => {
    const value =
      config.settings?.[key] ??
      (fieldSchema.default as string | number | string[] | boolean);

    if (fieldSchema.type === "boolean") {
      return (
        <div key={key} className="flex items-center justify-between space-x-2">
          <Label htmlFor={key} className="flex-1">
            {(fieldSchema.description as string) ??
              key.replace(/([A-Z])/g, " $1").trim()}
          </Label>
          <Switch
            id={key}
            checked={value as boolean}
            onCheckedChange={(checked) => updateSetting(key, checked)}
          />
        </div>
      );
    }

    if (fieldSchema.enum) {
      return (
        <div key={key} className="space-y-2">
          <Label>{key.replace(/([A-Z])/g, " $1").trim()}</Label>
          <Select
            value={value as string}
            onValueChange={(v) => updateSetting(key, v)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(fieldSchema.enum as string[]).map((option: string) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      );
    }

    if (fieldSchema.type === "number") {
      return (
        <div key={key} className="space-y-2">
          <Label>{key.replace(/([A-Z])/g, " $1").trim()}</Label>
          <Input
            type="number"
            value={value as number}
            onChange={(e) => updateSetting(key, parseInt(e.target.value))}
            min={fieldSchema.minimum as number}
            max={fieldSchema.maximum as number}
          />
        </div>
      );
    }

    // Skip indicator arrays - managed in-widget
    if (fieldSchema.type === "array" && key === "indicators") {
      return (
        <div key={key} className="space-y-2">
          <Label>Indicators</Label>
          <p className="text-xs text-muted-foreground">
            Indicators are configured using the settings panel in the widget
            header.
          </p>
        </div>
      );
    }

    // Stock arrays with string items
    if (
      fieldSchema.type === "array" &&
      (key === "stocks" || key === "watchlist")
    ) {
      return (
        <StockSearchField
          key={key}
          label={
            (fieldSchema.description as string) ||
            key.replace(/([A-Z])/g, " $1").trim()
          }
          stocks={(value as string[]) || []}
          maxItems={(fieldSchema.maxItems as number) || 10}
          onStocksChange={(newStocks) => updateSetting(key, newStocks)}
        />
      );
    }

    // Data types array (checkboxes for shorts/market)
    if (fieldSchema.type === "array" && key === "dataTypes") {
      const currentTypes = (value as string[]) || ["shorts"];
      const itemsSchema = fieldSchema.items as { enum?: string[] } | undefined;
      const availableOptions = itemsSchema?.enum;

      if (!availableOptions) {
        return null;
      }

      return (
        <div key={key} className="space-y-2">
          <Label>
            {(fieldSchema.description as string) ||
              key.replace(/([A-Z])/g, " $1").trim()}
          </Label>
          <div className="space-y-2">
            {availableOptions.map((option) => (
              <div key={option} className="flex items-center space-x-2">
                <Checkbox
                  id={`${key}-${option}`}
                  checked={currentTypes.includes(option)}
                  onCheckedChange={(checked) => {
                    if (checked) {
                      updateSetting(key, [
                        ...currentTypes.filter((t) => t !== option),
                        option,
                      ]);
                    } else {
                      const newTypes = currentTypes.filter((t) => t !== option);
                      // Ensure at least one type is selected
                      if (newTypes.length > 0) {
                        updateSetting(key, newTypes);
                      } else {
                        // If removing last type, keep the other option
                        const otherOption = availableOptions.find(
                          (o) => o !== option,
                        );
                        if (otherOption) {
                          updateSetting(key, [otherOption]);
                        }
                      }
                    }
                  }}
                />
                <Label
                  htmlFor={`${key}-${option}`}
                  className="text-sm font-normal cursor-pointer"
                >
                  {option === "shorts"
                    ? "Show Shorts Data"
                    : option === "market"
                      ? "Show Market Data"
                      : option}
                </Label>
              </div>
            ))}
          </div>
        </div>
      );
    }

    // Stock shorts visibility (object mapping stock codes to boolean)
    if (fieldSchema.type === "object" && key === "stockShortsVisibility") {
      const stocks = (config.settings?.stocks as string[]) || [];
      const visibility = (value as Record<string, boolean>) || {};
      const dataTypes = (config.settings?.dataTypes as string[]) || ["shorts"];
      const showShortsToggle = dataTypes.includes("shorts");

      if (stocks.length === 0) {
        return (
          <div key={key} className="space-y-2">
            <Label>
              {(fieldSchema.description as string) ||
                key.replace(/([A-Z])/g, " $1").trim()}
            </Label>
            <p className="text-xs text-muted-foreground">
              Add stocks above to configure shorts visibility
            </p>
          </div>
        );
      }

      return (
        <div key={key} className="space-y-2">
          <Label>
            {(fieldSchema.description as string) ||
              key.replace(/([A-Z])/g, " $1").trim()}
          </Label>
          <div className="space-y-2 border rounded-md p-3 bg-muted/30">
            {stocks.map((stockCode) => {
              const isVisible = visibility[stockCode] ?? true;
              return (
                <div
                  key={stockCode}
                  className="flex items-center justify-between gap-3 py-2 px-2 rounded-md hover:bg-background/50 transition-colors"
                >
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <Badge variant="secondary" className="font-medium">
                      {stockCode}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    {showShortsToggle && (
                      <div className="flex items-center gap-2">
                        <Label
                          htmlFor={`shorts-visibility-${stockCode}`}
                          className="text-xs text-muted-foreground cursor-pointer"
                        >
                          Show Shorts
                        </Label>
                        <Switch
                          id={`shorts-visibility-${stockCode}`}
                          checked={isVisible}
                          onCheckedChange={(checked) => {
                            updateSetting(key, {
                              ...visibility,
                              [stockCode]: checked,
                            });
                          }}
                        />
                      </div>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground hover:text-destructive"
                      onClick={() => {
                        const newStocks = stocks.filter((s) => s !== stockCode);
                        const newVisibility = { ...visibility };
                        delete newVisibility[stockCode];
                        updateSetting("stocks", newStocks);
                        updateSetting(key, newVisibility);
                      }}
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    return (
      <div key={key} className="space-y-2">
        <Label>{key.replace(/([A-Z])/g, " $1").trim()}</Label>
        <Input
          value={value as string}
          onChange={(e) => updateSetting(key, e.target.value)}
        />
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={backToTile}>
        <DialogHeader>
          <DialogTitle>Configure {config.title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label>Widget Title</Label>
            <Input
              value={config.title}
              onChange={(e) => setConfig({ ...config, title: e.target.value })}
            />
          </div>
          {schema?.properties ? (
            Object.entries(schema.properties).map(([key, fieldSchema]) =>
              renderField(key, fieldSchema),
            )
          ) : (
            <div className="text-sm text-muted-foreground">
              No configurable settings available
            </div>
          )}
          <div className="space-y-2">
            <Label>Refresh Interval (seconds)</Label>
            <Input
              type="number"
              value={config.dataSource.refreshInterval ?? 0}
              onChange={(e) =>
                setConfig({
                  ...config,
                  dataSource: {
                    ...config.dataSource,
                    refreshInterval: parseInt(e.target.value) || undefined,
                  },
                })
              }
              placeholder="0 = No auto-refresh"
              min={0}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave}>Save Changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
