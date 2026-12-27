"use client";

import { useEffect, useState } from "react";
import { Dialog } from "~/@/components/ui/dialog";
import {
  AddStockDialogContent,
  type NewHolding,
} from "~/app/portfolio/components/add-stock-dialog";

/** The current page's form for a new holding. Downloaded when it is first opened. */
export function AddStock({
  onClose,
  ...form
}: {
  onClose: () => void;
  newHolding: NewHolding;
  setNewHolding: (next: NewHolding) => void;
  saving: boolean;
  onAdd: () => Promise<void>;
}) {
  // The dialog knows no button of its own, so the keyboard is given back to what opened it.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => () => void requestAnimationFrame(() => opener?.focus()), [opener]);
  return (
    // Open for as long as it is on the page, so the one change it can report is a close.
    <Dialog open onOpenChange={onClose}>
      <AddStockDialogContent {...form} />
    </Dialog>
  );
}
