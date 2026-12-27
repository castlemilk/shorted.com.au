// Fixed, because the site bakes its API address in when it is built. All loopback.
// SHORTED_LOCAL_SHIFT moves all of them, for two copies on one machine: up to 890, in tens.
export const SHIFT = Number(process.env.SHORTED_LOCAL_SHIFT || 0);
if (!Number.isInteger(SHIFT / 10) || SHIFT < 0 || SHIFT > 890) throw new Error("SHORTED_LOCAL_SHIFT goes from 0 to 890, in tens.");
export const PORTS = Object.fromEntries(Object.entries({ site: 3130, next: 3131, gateway: 9130, api: 9131, market: 9132, postgres: 9133, redis: 9134, firestore: 9135 }).map(([name, port]) => [name, port + SHIFT]));
export const SITE = `http://localhost:${PORTS.site}`;
export const GATEWAY = `http://localhost:${PORTS.gateway}`;
