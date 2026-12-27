"use client";

import React from "react";
import { Button } from "~/@/components/ui/button";
import { useCopied } from "~/@/hooks/use-copied";
import { Check, Copy, X } from "lucide-react";

interface CopyButtonProps {
  value: string;
}

export function CopyButton({ value }: CopyButtonProps) {
  const { copy, copied, failed } = useCopied();

  return (
    <Button
      size="icon"
      variant="ghost"
      className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted"
      onClick={() => void copy(value)}
    >
      {copied ? <Check className="h-4 w-4" /> : failed ? <X className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      <span className="sr-only">{copied ? "Copied" : failed ? "Copy failed" : "Copy code"}</span>
    </Button>
  );
}
