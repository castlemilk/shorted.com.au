"use client";

import { Card, CardContent, CardHeader, CardTitle } from "~/@/components/ui/card";
import { Button } from "~/@/components/ui/button";
import { X, Settings, Maximize2, Minimize2 } from "lucide-react";
import { type WidgetProps } from "~/@/types/dashboard";
import { useEffect, useState, Suspense } from "react";
import { Skeleton } from "~/@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/@/components/ui/dropdown-menu";

interface WidgetWrapperProps extends WidgetProps {
  children: React.ReactNode;
  isEditMode?: boolean;
  isSelected?: boolean;
  onEdit?: () => void;
}

/** The button that a tile's settings dialog gives the keyboard back to. */
export const widgetMenuId = (widgetId: string) => `widget-menu-${widgetId}`;

export function WidgetWrapper({
  config,
  children,
  isEditMode,
  isSelected,
  onRemove,
  onEdit,
  isLoading,
  error,
}: WidgetWrapperProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const isFull = isFullscreen && !isEditMode;

  useEffect(() => {
    if (!isFull) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setIsFullscreen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isFull]);

  return (
    <Card
      // dashboard-grid.css lets a tile with this mark out of the grid.
      data-fullscreen={isFull || undefined}
      className={`h-full transition-shadow hover:shadow-lg ${
        isEditMode ? "cursor-move" : ""
      } ${isSelected ? "ring-2 ring-primary" : ""} ${
        isFull ? "fixed inset-4 z-[60] h-auto shadow-[0_0_0_100vmax_rgb(0_0_0/0.5)] hover:shadow-[0_0_0_100vmax_rgb(0_0_0/0.5)]" : ""
      }`}
    >
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-medium">{config.title}</CardTitle>
          <div className="flex items-center gap-1">
            {!isEditMode && (
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                aria-label={
                  isFullscreen
                    ? `Exit fullscreen for ${config.title}`
                    : `Expand ${config.title} fullscreen`
                }
                onClick={() => setIsFullscreen(!isFullscreen)}
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3 w-3" aria-hidden />
                ) : (
                  <Maximize2 className="h-3 w-3" aria-hidden />
                )}
              </Button>
            )}
            {onEdit && (
              // Not modal, as in dashboard-switcher.tsx: it opens a dialog.
              <DropdownMenu modal={false} open={dropdownOpen} onOpenChange={setDropdownOpen}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    id={widgetMenuId(config.id)}
                    aria-label={`Widget options for ${config.title}`}
                  >
                    <Settings className="h-3 w-3" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem 
                    onClick={() => {
                      setDropdownOpen(false);
                      onEdit();
                    }}
                  >
                    Configure Widget
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {isEditMode && onRemove && (
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                aria-label={`Remove ${config.title}`}
                onClick={onRemove}
              >
                <X className="h-3 w-3" aria-hidden />
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="h-[calc(100%-4rem)] overflow-auto">
        {error ? (
          <div className="flex h-full items-center justify-center text-destructive">
            <p className="text-sm">Failed to load widget</p>
          </div>
        ) : isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-32 w-full" />
              </div>
            }
          >
            {children}
          </Suspense>
        )}
      </CardContent>
    </Card>
  );
}
