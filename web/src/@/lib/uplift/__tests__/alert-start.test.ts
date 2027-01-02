import { alertAddress, readAlertStart, type AlertStart } from "../alert-start";

const industries = ["Energy", "Food, Beverage & Tobacco", "Materials"];
const read = (search: string) => readAlertStart(search, industries);

describe("the alerts page's address", () => {
  it("reads the links that the rest of the site has", () => {
    expect(read("?stock=lyc&threshold=17.1")).toEqual({
      scope: "stock",
      target: "LYC",
      on: null,
      numbers: { "short-interest-above": 17.1 },
      cadence: "Daily",
    });
    expect(read("?code=BHP&condition=director-trade&utm_source=insider_hub")).toMatchObject({
      target: "BHP",
      on: ["director-trade"],
      numbers: {},
    });
    expect(read("?industry=food-beverage-tobacco&condition=new-top-ten-entry")).toMatchObject({
      scope: "industry",
      target: "Food, Beverage & Tobacco",
      on: ["new-top-ten-entry"],
    });
    expect(read("?condition=cash-runway-below&threshold=3")).toMatchObject({
      target: "",
      numbers: { "cash-runway-below": 3 },
    });
    expect(read("?industry=unheard-of")).toMatchObject({ target: "Unheard Of" });
  });

  it("asks for nothing when the address does not", () => {
    for (const search of ["", "?verify=1", "?tab=digest"]) expect(read(search)).toBeNull();
    expect(read("?stock=BHP&threshold=-4")).toMatchObject({ numbers: {} });
    expect(read("?stock=BHP&condition=new-top-ten-entry")).toMatchObject({ on: null });
  });

  it("brings every choice back after a sign-in", () => {
    const start: AlertStart = {
      scope: "stock",
      target: "LYC",
      on: ["short-interest-above", "short-interest-rises", "director-trade"],
      numbers: { "short-interest-above": 18, "short-interest-rises": 1 },
      cadence: "Weekly",
    };
    expect(alertAddress(start)).toBe(
      "/alerts?stock=LYC&with=short-interest-above:18,short-interest-rises:1,director-trade&cadence=weekly",
    );
    const place: AlertStart = { scope: "industry", target: industries[1]!, on: null, numbers: {}, cadence: "Daily" };
    for (const one of [start, place]) expect(read(alertAddress(one).slice("/alerts".length))).toEqual(one);
  });
});
