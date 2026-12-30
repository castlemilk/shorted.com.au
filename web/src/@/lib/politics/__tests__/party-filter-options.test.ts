import { partyCodes, partyFilterOptions, partyOptionLabel } from "../party-palette";

const member = (partyAb: string) => ({ partyAb });

it("offers each party once, under one name", () => {
  const options = partyFilterOptions(["LIB", "ALP", "LP", "LNP", "NAT", "NP", ""].map(member));
  expect(options.map((code) => partyOptionLabel(code))).toEqual([
    "Labor",
    "Liberal",
    "Liberal National",
    "Nationals",
  ]);
});

it("finds a party under either of its codes, and leaves another alone", () => {
  expect(partyCodes("LIB").sort()).toEqual(["LIB", "LP"]);
  expect(partyCodes("LNP")).toEqual(["LNP"]);
  expect(partyCodes("NEW")).toEqual(["NEW"]);
});

it("tells two parties without a name apart by their codes", () => {
  expect(partyFilterOptions(["SAL", "EXP", "IND"].map(member)).map(partyOptionLabel)).toEqual([
    "EXP",
    "Independent",
    "SAL",
  ]);
});
