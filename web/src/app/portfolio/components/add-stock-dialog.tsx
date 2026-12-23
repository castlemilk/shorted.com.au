"use client";

import { LoaderCircle } from "lucide-react";
import { Button } from "~/@/components/ui/button";
import { DialogContent, DialogHeader, DialogTitle } from "~/@/components/ui/dialog";
import { Input } from "~/@/components/ui/input";
import { Label } from "~/@/components/ui/label";
import { StockAutocomplete } from "~/@/components/ui/stock-autocomplete";

export interface NewHolding {
  symbol: string;
  shares: string;
  averagePrice: string;
}

/** The form that adds a holding, inside the caller's `Dialog`. */
export function AddStockDialogContent({
  newHolding,
  setNewHolding,
  saving,
  onAdd,
}: {
  newHolding: NewHolding;
  setNewHolding: (next: NewHolding) => void;
  saving: boolean;
  onAdd: () => Promise<void>;
}) {
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Add Stock to Portfolio</DialogTitle>
      </DialogHeader>
      <div className="space-y-4 mt-4">
        <div>
          <Label htmlFor="symbol">Stock Symbol</Label>
          <StockAutocomplete
            value={newHolding.symbol}
            onChange={(value) =>
              setNewHolding({ ...newHolding, symbol: value })
            }
            onSelect={(stock) => {
              setNewHolding({ ...newHolding, symbol: stock.code });
              setTimeout(() => {
                const sharesInput = document.getElementById(
                  "shares",
                ) as HTMLInputElement;
                sharesInput?.focus();
              }, 100);
            }}
            placeholder="Search for a stock (e.g. CBA)"
          />
        </div>
        <div>
          <Label htmlFor="shares">Number of Shares</Label>
          <Input
            id="shares"
            type="number"
            placeholder="100"
            value={newHolding.shares}
            onChange={(e) =>
              setNewHolding({ ...newHolding, shares: e.target.value })
            }
          />
        </div>
        <div>
          <Label htmlFor="price">Average Purchase Price</Label>
          <Input
            id="price"
            type="number"
            step="0.01"
            placeholder="95.50"
            value={newHolding.averagePrice}
            onChange={(e) =>
              setNewHolding({
                ...newHolding,
                averagePrice: e.target.value,
              })
            }
          />
        </div>
        <Button
          onClick={onAdd}
          className="w-full"
          disabled={
            saving ||
            !newHolding.symbol ||
            !newHolding.shares ||
            !newHolding.averagePrice
          }
        >
          {saving ? (
            <>
              <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
              Adding...
            </>
          ) : (
            "Add to Portfolio"
          )}
        </Button>
      </div>
    </DialogContent>
  );
}
