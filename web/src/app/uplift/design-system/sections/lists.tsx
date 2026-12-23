import { ShortList } from "~/@/components/shorts/short-list";
import { ShortTable } from "~/@/components/shorts/short-table";
import { StockSparkCard } from "~/@/components/shorts/stock-spark-card";
import {
  SAMPLE_AS_AT,
  SAMPLE_DATES,
  SAMPLE_SHORT_ROWS,
} from "~/@/components/shorts/__fixtures__/short-rows";
import { formatDayYear } from "~/@/lib/format-figures";
import { Section, Specimen } from "../showcase";

/* Every figure on this page is the labelled sample in __fixtures__/short-rows.ts. */
const ROWS = SAMPLE_SHORT_ROWS;
const byCode = (code: string) => ROWS.find((row) => row.code === code)!;

const withChange = ROWS.filter((row) => row.change !== null);
const RISERS = [...withChange]
  .sort((a, b) => b.change! - a.change!)
  .slice(0, 5);
const FALLERS = [...withChange]
  .sort((a, b) => a.change! - b.change!)
  .slice(0, 5);

/** Rows chosen to show each state in a short table: n/a changes, an older figure, no trend, no industry. */
const STATES = ["LOT", "ZIP", "GMD", "IPX", "AUB", "GLC"].map(byCode);

const PERIODS = ["1M", "3M", "6M", "1Y", "2Y", "5Y", "MAX"].map((label) => ({
  label,
  href: `/design-system/lists?period=${label.toLowerCase()}`,
  current: label === "3M",
}));

const SOURCE = `Sample data. Source: ASIC short position reports, newest ${formatDayYear(SAMPLE_AS_AT)}.`;

/** The lists part of /design-system: the ranked list, the table and the spark card. */
export function ListsSection() {
  return (
    <>
      <Section
        id="short-list"
        title="Short list"
        intro="The ranked list as a client island. The first 20 rows are server-rendered links; the rest reveal ten at a time as the list nears its end, or with the button. A missing change is n/a with its note, a trend not loaded is a placeholder, and a figure older than the rest carries its date (IPX, rank 28)."
      >
        <Specimen
          name="ShortList"
          note="100 rows, 20 initial, periods as links, 720px"
          className="block"
        >
          <ShortList
            title="Most shorted ASX stocks"
            rows={ROWS}
            dates={SAMPLE_DATES}
            periodLabel="3M"
            periods={PERIODS}
            total={100}
            allHref="/top"
            allLabel="All reported positions"
            asAt={SAMPLE_AS_AT}
          />
        </Specimen>
        <Specimen
          name="ShortList, end state"
          note="12 rows, 10 initial, no period links, 480px"
          className="block max-w-[560px]"
        >
          <ShortList
            title="Short interest, materials"
            rows={ROWS.slice(0, 12)}
            dates={SAMPLE_DATES}
            periodLabel="3M"
            total={12}
            initial={10}
            height={480}
            allHref="/top"
          />
        </Specimen>
      </Section>

      <Section
        id="short-table"
        title="Short table"
        intro="A real table, server-rendered: a caption, column heads with scope, aria-sort on the ordering column, and the stock cell a row head that links to the stock. Numbers align right in tabular figures."
      >
        <Specimen
          name="ShortTable"
          note="default columns and density"
          className="block"
        >
          <ShortTable
            rows={ROWS.slice(0, 8)}
            changeLabel="3-month change"
            caption={SOURCE}
          />
        </Specimen>
        <Specimen
          name={`ShortTable density="compact"`}
          note="movers, sorted by change"
          className="grid gap-4 lg:grid-cols-2"
        >
          <ShortTable
            rows={RISERS}
            columns={["stock", "si", "change", "trend"]}
            density="compact"
            changeLabel="3-month change"
            sortBy="change"
            caption="Short interest rose. Rising short interest is red, falling is green."
          />
          <ShortTable
            rows={FALLERS}
            columns={["stock", "si", "change", "trend"]}
            density="compact"
            changeLabel="3-month change"
            sortBy="change"
            sortDirection="ascending"
            caption="Short interest fell."
          />
        </Specimen>
        <Specimen
          name="ShortTable states"
          note="n/a with a note, an older figure (date column), no trend, no industry"
          className="block"
        >
          <ShortTable
            rows={STATES}
            columns={[
              "rank",
              "stock",
              "industry",
              "si",
              "change",
              "trend",
              "date",
            ]}
            changeLabel="3-month change"
            density="compact"
            sortBy={null}
            caption={SOURCE}
          />
        </Specimen>
        <Specimen
          name="ShortTable, no date column"
          note="the older figure carries its date under the figure"
          className="block max-w-[640px]"
        >
          <ShortTable
            rows={STATES.slice(2, 5)}
            columns={["stock", "si", "change"]}
            changeLabel="3-month change"
            density="compact"
          />
        </Specimen>
      </Section>

      <Section
        id="stock-spark-card"
        title="Stock spark card"
        intro="One stock at a glance, as a link. The trend scales to the card's width; the change is coloured by the short rule."
      >
        <Specimen
          name="StockSparkCard"
          className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <StockSparkCard
            row={byCode("LYC")}
            changeWindow="3M"
            markers
            caption="markers on"
          />
          <StockSparkCard row={byCode("DRO")} changeWindow="3M" />
          <StockSparkCard
            row={byCode("ZIP")}
            changeWindow="3M"
            caption="n/a: share consolidation"
          />
          <StockSparkCard
            row={byCode("GMD")}
            changeWindow="3M"
            caption="no trend loaded"
          />
          <StockSparkCard
            row={byCode("IPX")}
            changeWindow="3M"
            caption="an older figure: its date is shown"
          />
        </Specimen>
      </Section>
    </>
  );
}
