// Fixed, because the site bakes its API address in when it is built. All loopback.
export const PORTS = { site: 3130, next: 3131, gateway: 9130, api: 9131, market: 9132, postgres: 9133, redis: 9134, firestore: 9135 };
export const SITE = `http://localhost:${PORTS.site}`;
export const GATEWAY = `http://localhost:${PORTS.gateway}`;
