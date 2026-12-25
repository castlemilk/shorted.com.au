import type { ReactNode } from "react";
import {
  BALANCE_SHEET_SERIES,
  CREDIT_SERIES,
  MEASURE_TILES,
  RATE_SERIES,
  RENT_WAGE_SERIES,
} from "~/@/components/housing/affordability-series";
import { ChartCard, Section } from "../primitives";
import { HousingLines } from "./lazy";
import { Facts } from "./parts";

function Card({
  id,
  title,
  sub,
  source,
  children,
}: {
  id: string;
  title: string;
  sub: string;
  source: string;
  children: ReactNode;
}) {
  return (
    <ChartCard id={id} title={title} sub={sub} foot={`Source: ${source}, CC BY 4.0`}>
      {children}
    </ChartCard>
  );
}

/** What homes cost to buy and to owe on: rates, credit, incomes and the household balance sheet. */
export function Affordability() {
  return (
    <Section
      id="affordability-credit-heading"
      title="Affordability and credit"
      sub="Follow the rates, credit, income and household balance-sheet measures that shape how affordable Australian housing feels. Monthly series load only as this section approaches the viewport."
    >
      <Card
        id="rates-chart"
        title="Cash and mortgage rates"
        sub="The RBA cash-rate target against outstanding owner-occupier and investor housing rates."
        source="RBA Tables F1.1 & F6"
      >
        <HousingLines
          regionCode="AUS"
          series={RATE_SERIES}
          label="Australian cash and mortgage rates"
          format="percent"
          align="intersection"
          zero
        />
      </Card>
      <div className="sh-pl-charts">
        <Card
          id="credit-split-chart"
          title="Credit growth by borrower"
          sub="Annual growth in owner-occupier and investor housing credit on a shared scale."
          source="RBA Table D1"
        >
          <HousingLines
            regionCode="AUS"
            series={CREDIT_SERIES}
            label="Australian housing credit growth by borrower"
            format="percent"
          />
        </Card>
        <Card
          id="credit-chart"
          title="Total housing credit growth"
          sub="Annual growth in the RBA's total housing credit aggregate."
          source="RBA Table D1"
        >
          <HousingLines
            regionCode="AUS"
            series={[{ measure: "housing_credit_growth", label: "Housing credit" }]}
            label="Australian total housing credit growth"
            format="percent"
          />
        </Card>
        <Card
          id="rent-wage-chart"
          title="Rents and wages"
          sub="Annual movement calculated against the same month or quarter one year earlier."
          source="ABS CPI and WPI"
        >
          <HousingLines
            regionCode="AUS"
            series={RENT_WAGE_SERIES}
            label="Australian rents and wages annual change"
            format="percent"
            transform="yoy"
          />
        </Card>
        <Card
          id="price-income-chart"
          title="Price to income"
          sub="National mean dwelling prices relative to the Wage Price Index, rebased to 2015 = 100."
          source="Shorted-derived from ABS RES_DWELL_ST and WPI"
        >
          <HousingLines
            regionCode="AUS"
            series={[{ measure: "price_to_income", label: "Price to income" }]}
            label="Australian housing price to income index"
            format="index"
          />
        </Card>
        <Card
          id="investor-chart"
          title="Investor share of new lending"
          sub="Investor commitments as a share of owner-occupier and investor housing commitments."
          source="ABS LEND_HOUSING"
        >
          <HousingLines
            regionCode="AUS"
            series={[{ measure: "investor_loan_share", label: "Investor share" }]}
            label="Australian investor share of new housing lending"
            format="percent"
          />
        </Card>
        <Card
          id="balance-chart"
          title="Household assets, net worth and liabilities"
          sub="The dwelling asset base in context with total household net worth and liabilities."
          source="RBA Table E1"
        >
          <HousingLines
            regionCode="AUS"
            series={BALANCE_SHEET_SERIES}
            label="Australian household balance sheet"
            format="aud"
            zero
          />
        </Card>
      </div>
      <Facts
        columns
        items={MEASURE_TILES.map(({ label, detail, description }) => ({
          label,
          value: description,
          note: detail,
        }))}
      />
    </Section>
  );
}
