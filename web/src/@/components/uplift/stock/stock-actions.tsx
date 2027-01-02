"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { cx } from "../format";
import { Button, ButtonLink } from "../primitives";
import { saveFavourite, useFavourites } from "./favourites";
import { useGo } from "../route-progress";

const ShareDialog = dynamic(
  () => import("~/@/components/ui/embed-dialog-content").then((m) => m.EmbedDialogContent),
  { ssr: false },
);

/** Set alert, share and favourite: three small icons in one row beside the stock's name. */
export function StockActions({
  code,
  name,
  alertHref,
  share: canShare = true,
}: {
  code: string;
  name: string;
  alertHref: string;
  /** Inside another dialog there is no room for the one that shares. */
  share?: boolean;
}) {
  const go = useGo();
  const { status } = useSession();
  const saved = useFavourites().codes?.includes(code) ?? false;
  const [note, setNote] = useState("");
  const [sharing, setSharing] = useState<boolean | null>(null);
  const shareButton = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const say = (text: string) => {
    setNote(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(""), 2600);
  };

  const share = async () => {
    // A phone has its own share sheet. A computer gets the site's, with the chart's picture.
    if (typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches) {
      const url = `${window.location.origin}/shorts/${code}`;
      try {
        await navigator.share({ title: `${name} (${code}) short interest`, url });
        return;
      } catch (error) {
        // Closed without choosing.
        if ((error as Error).name === "AbortError") return;
      }
    }
    setSharing(true);
  };

  const favourite = async () => {
    if (status !== "authenticated") {
      go(`/signin?callbackUrl=${encodeURIComponent(`/shorts/${code}`)}`);
      return;
    }
    const on = !saved;
    say(on ? "Added to favourites" : "Removed from favourites");
    if (!(await saveFavourite(code, on))) say("That did not save. Try again.");
  };

  return (
    <div className="sh-stockacts">
      <ButtonLink
        href={alertHref}
        icon="alert"
        aria-label={`Set an alert for ${code}`}
        title="Set alert"
      />
      {canShare && (
        <Button
          icon="share"
          aria-label={`Share ${code}`}
          title="Share"
          ref={shareButton}
          onClick={() => void share()}
        />
      )}
      <Button
        icon="star"
        aria-label={`Favourite ${code}`}
        aria-pressed={saved}
        title={saved ? "Remove from favourites" : "Add to favourites"}
        className={cx("sh-star", saved && "is-on", saved && note && "is-new")}
        disabled={status === "loading"}
        onClick={() => void favourite()}
      />
      <span role="status" className={cx("sh-stockacts-note", !note && "is-empty")}>
        {note}
      </span>
      {sharing !== null && (
        <ShareDialog
          target={{ kind: "chart", code }}
          open={sharing}
          onOpenChange={(open) => {
            setSharing(open);
            // The dialog knows no button of its own to give the keyboard back to.
            if (!open) requestAnimationFrame(() => shareButton.current?.focus());
          }}
        />
      )}
    </div>
  );
}
