import { describe, expect, it } from "vitest";
import { pgClientConfig } from "./db.js";

describe("pgClientConfig", () => {
  it("enables TLS for remote Supabase URLs without sslmode query param", () => {
    const cfg = pgClientConfig(
      "postgresql://postgres:secret@aws-0-ap-southeast-2.pooler.supabase.com:6543/postgres",
      {},
    );
    expect(cfg.ssl).toEqual({ rejectUnauthorized: false });
    expect(cfg.keepAlive).toBe(true);
  });

  it("strips sslmode=require so pg-connection-string does not override ssl config", () => {
    const cfg = pgClientConfig(
      "postgresql://postgres:secret@aws-0-ap-southeast-2.pooler.supabase.com:6543/postgres?sslmode=require",
      {},
    );
    expect(cfg.connectionString).not.toContain("sslmode=");
    expect(cfg.ssl).toEqual({ rejectUnauthorized: false });
  });

  it("leaves localhost unencrypted when sslmode is unset", () => {
    const cfg = pgClientConfig("postgresql://postgres:postgres@localhost:5432/shorts", {});
    expect(cfg.ssl).toBeUndefined();
  });

  it("respects explicit sslmode=disable even on remote hosts", () => {
    const cfg = pgClientConfig(
      "postgresql://postgres:secret@db.internal:5432/shorts?sslmode=disable",
      {},
    );
    expect(cfg.ssl).toBeUndefined();
  });

  it("enforces certificate verification for verify-full", () => {
    const cfg = pgClientConfig(
      "postgresql://postgres:secret@db.supabase.co:5432/postgres?sslmode=verify-full",
      {},
    );
    expect(cfg.ssl).toEqual({ rejectUnauthorized: true });
  });
});
