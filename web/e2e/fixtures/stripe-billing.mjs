import { createServer } from "node:http";

const port = Number(process.argv[2]);
const email = process.env.E2E_TEST_EMAIL ?? "e2e-test@shorted.com.au";

createServer((request, response) => {
  request.resume();
  if (request.method === "GET" && request.url === "/health") {
    response.writeHead(200).end();
    return;
  }
  if (
    request.method !== "POST" ||
    request.url !== "/shorts.v1alpha1.BillingService/GetMySubscription"
  ) {
    response.writeHead(404).end();
    return;
  }
  if (
    request.headers["x-user-id"] !== "e2e-test-user" ||
    request.headers["x-user-email"] !== email
  ) {
    response.writeHead(401).end();
    return;
  }

  // Model a confirmed first purchase. Stripe prices and Checkout are real
  // test-mode calls made by the web app.
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify({ hasSubscription: false }));
}).listen(port, "127.0.0.1");
