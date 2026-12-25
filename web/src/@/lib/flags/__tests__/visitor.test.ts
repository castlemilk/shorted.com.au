/** @jest-environment node */
import { visitorFrom } from "../visitor";

describe("visitorFrom", () => {
  it("is the member's id, or the token's subject, and their email", () => {
    expect(visitorFrom({ id: "u1", sub: "s1", email: "a@example.com" })).toEqual({
      userId: "u1",
      email: "a@example.com",
    });
    expect(visitorFrom({ sub: "s1" }).userId).toBe("s1");
  });

  it("is nobody when signed out, and leaves out what is not text", () => {
    expect(visitorFrom(null)).toEqual({});
    expect(visitorFrom({ id: 7, email: "" })).toEqual({});
  });
});
