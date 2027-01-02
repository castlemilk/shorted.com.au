"use client";

import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { longDate } from "~/@/lib/uplift/alert-levels";
import { readAlertStart } from "~/@/lib/uplift/alert-start";
import { useAlertEvents, useAlertMonitors } from "~/app/alerts/use-alert-lists";
import { fixed } from "../format";
import { SectorIcon, TextLink } from "../primitives";
import { findStocks } from "../search/data";
import { StockLogo } from "../stock-logo";
import { useFavourites } from "../stock/favourites";
import { AlertChoices } from "./alert-choices";
import { AlertEmails } from "./alert-emails";
import { AlertLevel, SaveLevel } from "./alert-level";
import { AlertList } from "./alert-list";
import { AlertPicker, watchedStock } from "./alert-picker";
import { AlertSaved, LevelMoved } from "./alert-saved";
import { Say } from "./parts";
import { useAlertSetup, type Watched } from "./use-alert-setup";

// Only an account with an unverified address asks for it.
const EmailVerificationPrompt = dynamic(
  () => import("~/@/components/email-verification-prompt").then((m) => m.EmailVerificationPrompt),
  { ssr: false, loading: () => null },
);

const QUICK = 5;
/** The page asks the search for names, one stock at a time, so a long list shows some codes. */
const NAMED = 12;

/** Stocks by their codes, as the search knows them. One that it does not answer is left out. */
function useStocks(codes: readonly string[]): readonly Watched[] {
  const wanted = [...new Set(codes)].slice(0, NAMED);
  const { data } = useQuery({
    queryKey: ["alert-stocks", ...wanted],
    enabled: wanted.length > 0,
    staleTime: 30 * 60 * 1000,
    queryFn: async ({ signal }) => {
      const found = await Promise.all(
        wanted.map((code) =>
          findStocks(code, signal)
            .then((stocks) => stocks.find(({ productCode }) => productCode === code))
            .catch(() => undefined),
        ),
      );
      return found.flatMap((stock) => (stock ? [watchedStock(stock)] : []));
    },
  });
  return data ?? [];
}

/** The alerts page. The address can choose for the reader (`readAlertStart`). */
export function AlertsPanels({
  industryNames,
  most,
}: {
  industryNames: readonly string[];
  /** The most shorted companies, for a reader with no stocks of their own. */
  most: readonly Watched[];
}) {
  const list = useAlertMonitors();
  const monitors = useMemo(() => (list.query.data?.ok ? list.query.data.monitors : []), [list.query.data]);
  const setup = useAlertSetup(monitors);
  const { watch, choose, begin, learn } = setup;
  const [moved, setMoved] = useState(false);

  // Read in the browser, so the page itself stays cached for everyone.
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    const start = readAlertStart(window.location.search, industryNames);
    if (start) begin(start);
  }, [begin, industryNames]);

  // A stock from an address has a code and no name yet.
  const nameless = watch?.scope === "stock" && watch.name === watch.target ? [watch.target] : [];
  const [found] = useStocks(nameless);
  useEffect(() => {
    if (found) learn(found);
    // `learn` is new at every drawing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found]);

  const alertsOn = useMemo(() => {
    const on = new Map<string, number>();
    for (const { status, target } of monitors) if (status === "active") on.set(target, (on.get(target) ?? 0) + 1);
    return on;
  }, [monitors]);

  const pick = (next: Watched) => {
    setMoved(true);
    choose(next);
  };

  return (
    <div className="sh-al">
      <div className="sh-al-grid">
        <section className="sh-al-tile sh-al-open">
          {watch ? (
            <Picked setup={setup} moved={moved} onChange={() => { setMoved(true); setup.leave(); }} />
          ) : (
            <>
              <h1>Alerts</h1>
              <p className="sh-al-big">Which company should we watch?</p>
              <AlertPicker
                industryNames={industryNames}
                alertsOn={alertsOn}
                focused={moved && !setup.result && !setup.moved}
                onPick={pick}
              />
            </>
          )}
        </section>
        {setup.result && <AlertSaved setup={setup} result={setup.result} />}
        {setup.moved && !watch && !setup.result && <LevelMoved {...setup.moved} />}
        {!watch && <QuickPicks most={most} onPick={pick} />}
        {watch?.scope === "stock" && !setup.unlevelled && <AlertLevel setup={setup} />}
        {watch && (setup.editing ? <SaveLevel setup={setup} /> : <AlertChoices setup={setup} />)}
        <ConfirmAddress />
        {list.signedIn ? (
          <Mine
            list={list}
            names={most}
            onChange={(monitor, name) => {
              setMoved(true);
              setup.edit(monitor, name);
            }}
          />
        ) : (
          <HowItWorks />
        )}
      </div>
      <p className="sh-al-links">
        <TextLink href="/portfolio">Watch a whole portfolio</TextLink>
        <TextLink href="/pulse/divergence">Director and holder filings</TextLink>
        <TextLink href="/industry-intelligence">Industry intelligence</TextLink>
      </p>
      <div className="sh-kept">
        <DigestSubscribeStrip context="alerts" stockCode={watch?.scope === "stock" ? watch.target : undefined} />
      </div>
    </div>
  );
}

/** Who is being watched, in place of the question. */
function Picked({
  setup,
  moved,
  onChange,
}: {
  setup: ReturnType<typeof useAlertSetup>;
  /** The reader chose here, so the keyboard's place goes with the choice. */
  moved: boolean;
  onChange: () => void;
}) {
  const name = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (moved) name.current?.focus();
  }, [moved]);
  const watch = setup.watch!;
  const stock = watch.scope === "stock";
  const last = setup.history.points.at(-1);
  return (
    <>
      <h1>{stock ? "Alerts for" : "Alerts for an industry"}</h1>
      <div className="sh-al-who">
        {stock ? <StockLogo code={watch.target} size={84} /> : <SectorIcon industry={watch.target} size={84} />}
        <div>
          <p ref={name} tabIndex={-1} className="sh-al-name">
            {watch.name}
          </p>
          <p>
            {!stock
              ? "Every company in the industry"
              : last
                ? `${fixed(last.value, 2)}% sold short on ${longDate(last.date)}`
                : watch.pct
                  ? `${fixed(watch.pct, 2)}% sold short`
                  : setup.unlevelled
                    ? "No short position reported"
                    : watch.target}
          </p>
        </div>
        <button type="button" onClick={onChange}>
          {stock ? "Change company" : "Change industry"}
        </button>
      </div>
    </>
  );
}

function QuickPicks({ most, onPick }: { most: readonly Watched[]; onPick: (watch: Watched) => void }) {
  const { codes } = useFavourites();
  const own = useStocks((codes ?? []).slice(0, QUICK));
  const stocks = own.length > 0 ? own : most.slice(0, QUICK);
  if (stocks.length === 0) return null;
  return (
    <section className="sh-al-tile sh-al-quick" aria-labelledby="alert-quick">
      <h2 id="alert-quick">
        {own.length > 0 ? "Or one of your stocks" : "Or start with one of the most shorted"}
      </h2>
      <ul>
        {stocks.map((stock) => (
          <li key={stock.target}>
            <button type="button" onClick={() => onPick(stock)}>
              <StockLogo code={stock.target} size={48} />
              <span>
                <b>{stock.name}</b>
                <small>{stock.pct ? `${fixed(stock.pct, 2)}% sold short` : stock.target}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The account's own alerts and the emails they have sent. */
function Mine({
  list,
  names: known,
  onChange,
}: {
  list: ReturnType<typeof useAlertMonitors>;
  names: readonly Watched[];
  onChange: ComponentProps<typeof AlertList>["onChange"];
}) {
  const sent = useAlertEvents().query;
  const mine = list.query.data;
  const events = sent.data;
  const targets =
    mine?.ok ? mine.monitors.filter(({ scope }) => scope === "stock").map(({ target }) => target) : [];
  const stocks = useStocks(targets);
  const names = new Map([...known, ...stocks].map(({ target, name }) => [target, name]));

  return (
    <>
      {list.query.isPending ? (
        <Waiting id="your-alerts" title="Your alerts" className="sh-al-mine" />
      ) : mine?.ok ? (
        <AlertList monitors={mine.monitors} names={names} verified={list.verified} onChange={onChange} />
      ) : (
        <section id="your-alerts" className="sh-al-tile sh-al-mine">
          <h2>Your alerts</h2>
          <Say
            alert
            title="We couldn’t show your alerts."
            action={
              <button type="button" className="sh-al-plain" onClick={() => void list.query.refetch()}>
                Try again
              </button>
            }
          >
            They’re still on, and emails still go out.
          </Say>
        </section>
      )}
      {sent.isPending ? (
        <Waiting title="Emails sent" className="sh-al-sent" />
      ) : events?.ok ? (
        <AlertEmails events={events.events} names={names} checked={mine?.ok ? mine.checkedThroughReportDate : null} />
      ) : (
        <section className="sh-al-tile sh-al-sent">
          <h2>Emails sent</h2>
          <Say
            alert
            title="We couldn’t show these."
            action={
              <button type="button" className="sh-al-plain" onClick={() => void sent.refetch()}>
                Try again
              </button>
            }
          >
            The emails themselves still go out.
          </Say>
        </section>
      )}
    </>
  );
}

/** Each alert has its place before it is here, so nothing jumps. */
function Waiting({ id, title, className }: { id?: string; title: string; className: string }) {
  return (
    <section id={id} className={`sh-al-tile ${className}`} aria-busy>
      <h2>{title}</h2>
      <ul className="sh-al-rows" role="status" aria-label={`Loading: ${title.toLowerCase()}`}>
        {[0, 1, 2].map((row) => (
          <li key={row} aria-hidden>
            <span className="sh-al-wait" />
            <span>
              <span className="sh-al-wait" />
              <span className="sh-al-wait" />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** For an account whose address is not confirmed. Once seen it stays, to say that it worked. */
function ConfirmAddress() {
  const { data: session, status } = useSession();
  const email = session?.user?.email;
  const unverified = status === "authenticated" && !!email && session.user.emailVerified !== true;
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (unverified) setSeen(true);
  }, [unverified]);
  if (!unverified && !seen) return null;
  return (
    <section className="sh-al-tile sh-al-confirm">
      <Say title={unverified ? "We can’t email you yet." : "You’re all set."}>
        {unverified
          ? `Press the link we sent to ${email} when you joined. Until then, alerts are kept here and not emailed.`
          : undefined}
      </Say>
      <div className="sh-kept">
        <EmailVerificationPrompt id="email-verification" />
      </div>
    </section>
  );
}

/** What an alert is, for someone who has none. */
function HowItWorks() {
  return (
    <section className="sh-al-tile sh-al-how" aria-labelledby="alerts-how">
      <div>
        <h2 id="alerts-how">One short email, only when it happens</h2>
        <p>
          ASIC reports every trading day, four days behind. We check each report and write only if
          something you chose has happened.
        </p>
      </div>
      <figure>
        <div>
          <small>From Shorted</small>
          <b>Example Mining went above 10%</b>
          <p>9.84% to 10.12% of its shares are sold short, in ASIC’s newest report.</p>
        </div>
        <figcaption>An example. The company and its figures are made up.</figcaption>
      </figure>
    </section>
  );
}
