"use client";

import { useEffect, useState } from "react";
import { X, TriangleAlert, Clock } from "lucide-react";

import { useUiVariant } from "@/hooks/use-ui-variant";
import { cn } from "~/@/lib/utils";

export interface Toast {
  id: string;
  title: string;
  description?: string;
  variant?: "default" | "destructive" | "warning";
  /** Duration in ms before auto-dismiss (default: 5000) */
  duration?: number;
}

let toastListeners: ((toasts: Toast[]) => void)[] = [];
let toasts: Toast[] = [];

export function toast({ title, description, variant = "default", duration = 5000 }: Omit<Toast, "id">) {
  const id = Math.random().toString(36).substr(2, 9);
  const newToast: Toast = { id, title, description, variant, duration };

  toasts = [...toasts, newToast];
  toastListeners.forEach(listener => listener(toasts));

  // Auto-remove after duration
  setTimeout(() => {
    toasts = toasts.filter(t => t.id !== id);
    toastListeners.forEach(listener => listener(toasts));
  }, duration);
}

/**
 * Show a rate limit warning toast
 */
export function toastRateLimit(remaining: number, resetInSeconds?: number) {
  const description = resetInSeconds
    ? `Resets in ${Math.ceil(resetInSeconds)} seconds`
    : "Please slow down your requests";

  toast({
    title: `Rate limit: ${remaining} requests remaining`,
    description,
    variant: "warning",
    duration: 8000,
  });
}

export function Toaster() {
  const [localToasts, setLocalToasts] = useState<Toast[]>([]);
  // Toasts exist only after a client event (the server renders nothing), so
  // the look can be read in JavaScript here without a hydration flash.
  const uplift = useUiVariant() === "uplift";

  useEffect(() => {
    const listener = (newToasts: Toast[]) => setLocalToasts(newToasts);
    toastListeners.push(listener);
    
    return () => {
      toastListeners = toastListeners.filter(l => l !== listener);
    };
  }, []);

  const removeToast = (id: string) => {
    toasts = toasts.filter(t => t.id !== id);
    toastListeners.forEach(listener => listener(toasts));
  };

  if (localToasts.length === 0) return null;

  if (uplift) {
    return <UpliftToasts toasts={localToasts} onDismiss={removeToast} />;
  }

  const getVariantStyles = (variant: Toast["variant"]) => {
    switch (variant) {
      case "destructive":
        return "border-red-500 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100";
      case "warning":
        return "border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100";
      default:
        return "border-border bg-card text-card-foreground";
    }
  };

  const getIcon = (variant: Toast["variant"]) => {
    switch (variant) {
      case "warning":
        return <Clock className="h-5 w-5 text-amber-500" />;
      case "destructive":
        return <TriangleAlert className="h-5 w-5 text-red-500" />;
      default:
        return null;
    }
  };

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
      {localToasts.map((t) => (
        <div
          key={t.id}
          className={`
            relative flex items-start gap-3 rounded-lg border p-4 pr-10 shadow-lg transition-colors duration-200 ease-out
            ${getVariantStyles(t.variant)}
          `}
        >
          {getIcon(t.variant)}
          <div className="flex-1">
            <p className="font-semibold">{t.title}</p>
            {t.description && (
              <p className="mt-1 text-sm opacity-90">{t.description}</p>
            )}
          </div>
          <button
            onClick={() => removeToast(t.id)}
            className="absolute right-2 top-2 rounded-md p-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * The uplift's toast: the banner look (a raised popover surface, a quiet
 * hairline and a 2px rule on the left in the tone's colour), announced as a
 * status (an alert when destructive) inside a labelled region.
 */
function UpliftToasts({
  toasts: items,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: string) => void;
}) {
  const rule = (variant: Toast["variant"]) => {
    switch (variant) {
      case "destructive":
        return "before:bg-loss";
      case "warning":
        return "before:bg-warn";
      default:
        return "before:bg-info";
    }
  };

  const icon = (variant: Toast["variant"]) => {
    switch (variant) {
      case "warning":
        return <Clock className="mt-0.5 h-5 w-5 shrink-0 text-warn" aria-hidden="true" />;
      case "destructive":
        return <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-loss" aria-hidden="true" />;
      default:
        return null;
    }
  };

  return (
    <div
      role="region"
      aria-label="Notifications"
      className="fixed bottom-4 right-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {items.map((t) => (
        <div
          key={t.id}
          role={t.variant === "destructive" ? "alert" : "status"}
          className={cn(
            "relative flex items-start gap-3 overflow-hidden rounded-lg border border-border-subtle bg-popover py-4 pl-5 pr-12 text-popover-foreground shadow-pop",
            "before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:content-['']",
            rule(t.variant),
          )}
        >
          {icon(t.variant)}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-5">{t.title}</p>
            {t.description && (
              <p className="mt-0.5 text-label font-normal leading-normal text-muted-foreground">
                {t.description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
            className="absolute right-2 top-2 rounded-md p-2 text-muted-foreground transition-colors duration-fast ease-out hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
