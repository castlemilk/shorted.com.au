/** @jest-environment node */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const admin = join(__dirname, "..");
const pages = readdirSync(admin, { recursive: true, encoding: "utf8" })
  .filter((file) => /(^|\/)page\.tsx$/.test(file))
  .sort();

// The middleware turns away everyone but an admin. A path its matcher misses still has to.
describe("admin pages", () => {
  it.each(pages)("%s asks for an admin before anything else", (file) => {
    const body = readFileSync(join(admin, file), "utf8").split(/export default (?:async )?function/)[1] ?? "";
    const firstAwait = /await\s+([\w.]+)/.exec(body)?.[1];
    expect(firstAwait).toBe("requireAdmin");
  });
});
