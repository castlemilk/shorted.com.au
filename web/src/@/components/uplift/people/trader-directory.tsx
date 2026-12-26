"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { InvestorThumbnail } from "~/@/components/ownership/traders/investor-thumbnail";
import { ASX_CODE, TRADERS, directorHref, traderHref } from "~/@/lib/ownership/traders";
import { SearchBox } from "../page/search-box";
import { Button, Section, TextLink } from "../primitives";

/** The managers tracked, and a way to one company's directors (ownership/traders/trader-directory.tsx). */
export function TraderDirectory() {
  const [query, setQuery] = useState("");
  const [code, setCode] = useState("");
  const router = useRouter();
  const wanted = query.trim().toLowerCase();
  const shown = TRADERS.filter(({ name, firm }) => `${name} ${firm}`.toLowerCase().includes(wanted));
  return (
    <div className="sh-people-side">
      <div>
        <Section id="managers" title="Investment managers">
          <SearchBox
            label="Find a manager or firm"
            placeholder="Find a manager or firm"
            value={query}
            onChange={setQuery}
          />
          <ul className="sh-people-hits">
            {shown.map((person) => (
              <li key={person.slug}>
                {/* A plain link, as the current page: a directory, not likely next steps. */}
                <a href={traderHref(person)}>
                  <InvestorThumbnail slug={person.slug} size="graph" />
                  <span className="sh-people-hit">
                    <b>{person.name}</b>
                    <span>{person.firm}</span>
                  </span>
                  <span className="sh-people-hitcount">
                    {person.reporting.market === "ASX" ? "ASX notices" : "SEC 13F"}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          {shown.length === 0 && (
            <p className="sh-people-note" role="status">
              No tracked manager or firm matches this search.
            </p>
          )}
        </Section>
      </div>
      <aside>
        <section className="sh-card sh-people-pane" aria-labelledby="directors">
          <h2 id="directors">ASX directors</h2>
          <p className="sh-people-note">
            Look up a company, then select a director to see changes reported in its Appendix 3Y filings.
          </p>
          <form
            className="sh-people-notes"
            onSubmit={(event) => {
              event.preventDefault();
              const ticker = code.trim().toUpperCase();
              if (ASX_CODE.test(ticker)) router.push(directorHref(ticker));
            }}
          >
            <div className="sh-field">
              <label className="sh-field-label" htmlFor="trader-stock">
                ASX code
              </label>
              <input
                id="trader-stock"
                className="sh-input"
                required
                pattern="[A-Za-z0-9]{3,4}"
                maxLength={4}
                placeholder="e.g. BHP"
                autoCapitalize="characters"
                title="Enter a three or four character ASX code"
                value={code}
                onChange={(event) => setCode(event.currentTarget.value)}
              />
            </div>
            <Button type="submit">Find directors</Button>
          </form>
          <p>
            <TextLink href="/insider-trading">Browse companies</TextLink>
          </p>
        </section>
      </aside>
    </div>
  );
}
