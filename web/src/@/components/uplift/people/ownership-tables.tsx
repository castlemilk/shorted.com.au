"use client";

import { useId, useState } from "react";
import { ModelReadMark } from "~/@/components/ownership/notice-mark";
import { showNoticesLabel } from "~/@/components/ownership/notices-label";
import type { FileHoldingRow, HoldingRow, NoticeRow } from "~/@/lib/ownership/rows";
import { Button, TextLink } from "../primitives";
import { RegisterCell, SourceIcon } from "./bits";

/*
 * The ownership tables. Islands for the reason the current ones are (ownership-tables.tsx): the
 * rows cross as the strings they print, not as an element tree beside their HTML. A change is
 * plain ink: a fall in a notice's figure is not a disposal, and neither way is good or bad.
 */

/** An institution's current substantial holdings. */
export function HoldingsTable({
  rows,
  holder,
  caption,
}: {
  rows: readonly HoldingRow[];
  holder: string;
  caption: string;
}) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table sh-people-notices">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Stock</th>
            <th scope="col" className="is-num">
              Voting power
            </th>
            <th scope="col" className="is-num is-wide">
              Change
            </th>
            <th scope="col" className="is-wide">
              As at
            </th>
            <th scope="col" className="is-wide">
              Notice
            </th>
            <th scope="col" className="is-num">
              Source
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.code}>
              <th scope="row">
                <RegisterCell code={row.code} name={row.company} />
              </th>
              <td className="is-num">
                {row.votingPower}
                <span className="sh-people-phone">{row.change}</span>
                <span className="sh-people-phone">{row.asAt}</span>
              </td>
              <td className="is-num is-wide">{row.change}</td>
              <td className="is-date is-wide">{row.asAt}</td>
              <td className="is-wide">{row.form}</td>
              <td className="is-num">
                <SourceIcon url={row.url} label={`${holder}'s ${row.code} notice on ASX, as at ${row.asAt}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The largest ASX holdings, by value, in an institution's holdings files. */
export function FileHoldingsTable({ rows, caption }: { rows: readonly FileHoldingRow[]; caption: string }) {
  return (
    <div className="sh-table-wrap">
      <table className="sh-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Stock</th>
            <th scope="col">Fund</th>
            <th scope="col" className="is-num">
              Value
            </th>
            <th scope="col" className="is-num">
              Of fund
            </th>
            <th scope="col" className="is-num is-wide">
              Of shares
            </th>
            <th scope="col" className="is-wide">
              As at
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.fund}|${row.code}`}>
              <th scope="row">
                <RegisterCell code={row.code} />
              </th>
              <td className="is-name">{row.fund}</td>
              <td className="is-num">
                {row.value}
                <span className="sh-people-phone">{row.asAt}</span>
              </td>
              <td className="is-num">{row.ofFund}</td>
              <td className="is-num is-wide">{row.ofShares}</td>
              <td className="is-date is-wide">{row.asAt}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Substantial holding notices, newest first. Past `limit` they wait for the button under them. */
export function NoticesTable({
  rows,
  showStock = true,
  showHolder = true,
  caption,
  limit,
  onRecord,
}: {
  rows: readonly NoticeRow[];
  showStock?: boolean;
  showHolder?: boolean;
  caption: string;
  limit?: number;
  /** The notices on record, which can be more than the rows served. */
  onRecord?: number;
}) {
  const body = useId();
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return <p className="sh-people-note">No notices on record.</p>;
  const bounded = limit !== undefined && rows.length > limit;
  const shown = bounded && !open ? rows.slice(0, limit) : rows;
  return (
    <>
      <div className="sh-table-wrap">
        <table className="sh-table sh-people-notices">
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className={showHolder ? "is-wide" : undefined}>
                Released
              </th>
              {showStock && <th scope="col">Stock</th>}
              {showHolder && <th scope="col">Holder</th>}
              <th scope="col" className="is-wide">
                Notice
              </th>
              <th scope="col" className="is-num">
                Voting power
              </th>
              <th scope="col" className="is-num is-wide">
                Change
              </th>
              <th scope="col" className="is-num">
                <span className="sh-visually-hidden">Document</span>
              </th>
            </tr>
          </thead>
          <tbody id={body}>
            {shown.map((row) => (
              <tr key={row.url}>
                <td className={showHolder ? "is-date is-wide" : "is-date"}>{row.released}</td>
                {showStock && (
                  <th scope="row">
                    <RegisterCell code={row.code} />
                  </th>
                )}
                {showHolder && (
                  <td className="is-name">
                    {row.holder?.href ? (
                      <TextLink href={row.holder.href}>{row.holder.name}</TextLink>
                    ) : (
                      row.holder?.name
                    )}
                    <span className="sh-people-phone">
                      {row.form}, <span className="whitespace-nowrap">{row.released}</span>
                    </span>
                  </td>
                )}
                <td className="is-wide">
                  {row.form}
                  {row.readBy === "model" && <ModelReadMark />}
                </td>
                <td className="is-num">
                  {row.votingPower}
                  <span className="sh-people-phone">{showHolder ? row.change : [row.form, row.change].filter(Boolean).join(", ")}</span>
                </td>
                <td className="is-num is-wide">{row.change}</td>
                <td className="is-num">
                  <SourceIcon url={row.url} label={`Notice for ${row.code}, released ${row.released}, on ASX`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {bounded && (
        <p>
          <Button size="sm" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)}>
            {open ? "Show fewer" : showNoticesLabel(rows.length, onRecord)}
          </Button>
        </p>
      )}
    </>
  );
}
