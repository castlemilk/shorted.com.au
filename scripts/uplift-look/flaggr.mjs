// Stand-in Flaggr for one run on the rig: web-ui-uplift is on for everyone. Loopback only.
import http from "node:http";
const flags = [{ key: "web-ui-uplift", type: "boolean", enabled: true, defaultValue: true, targeting: [], overrides: [] }];
http.createServer((_, r) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ flags })); }).listen(9093, "127.0.0.1");
