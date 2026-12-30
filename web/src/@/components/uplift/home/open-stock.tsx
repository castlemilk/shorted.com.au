"use client";

import { useEffect, useState } from "react";
import Link, { useLinkStatus } from "next/link";
import { isPlainLeftClick } from "~/@/lib/utils";
import { cx } from "../format";

const SAY_AFTER_MS = 400;
const SLOW_AFTER_MS = 6000;
/** Longer than this has no room in a button on a phone. */
const LONGEST = 20;

/**
 * The button to a stock's page. It holds the press until the page is there: first by its look,
 * then in words, and it says when the wait is long or there is no connection.
 */
export function OpenStock({ code, name, full }: { code: string; name: string; full?: boolean }) {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (!offline) return;
    const back = () => setOffline(false);
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [offline]);
  const short = name.length > LONGEST ? code : name;
  return (
    <Link
      href={`/shorts/${code}`}
      prefetch={false}
      className={cx("sh-btn sh-btn--ink sh-open", full && "sh-btn--full")}
      onClick={(event) => {
        if (!isPlainLeftClick(event)) return;
        setOffline(!navigator.onLine);
        if (!navigator.onLine) event.preventDefault();
      }}
    >
      <Words name={short} offline={offline} />
    </Link>
  );
}

function Words({ name, offline }: { name: string; offline: boolean }) {
  const { pending } = useLinkStatus();
  const [stage, setStage] = useState<"rest" | "opening" | "slow">("rest");
  useEffect(() => {
    if (!pending) {
      setStage("rest");
      return;
    }
    const timers = [
      setTimeout(() => setStage("opening"), SAY_AFTER_MS),
      setTimeout(() => setStage("slow"), SLOW_AFTER_MS),
    ];
    return () => timers.forEach(clearTimeout);
  }, [pending]);
  return (
    <>
      <span role="status">
        {offline
          ? "No connection. Tap to try again."
          : stage === "slow"
            ? "Still opening. Slow connection."
            : `${stage === "opening" ? "Opening" : "Open"} ${name}`}
      </span>
      {pending && stage !== "rest" && <i className="sh-open-line" aria-hidden />}
    </>
  );
}
