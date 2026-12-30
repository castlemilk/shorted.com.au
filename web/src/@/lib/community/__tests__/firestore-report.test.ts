import { adminDb } from "@/lib/firebase-admin-db";
import { createCommunityReport } from "../firestore-community";

jest.mock("@/lib/firebase-admin-db", () => ({ adminDb: { collection: jest.fn() } }));

test("a report with nothing written beside it is one that Firestore accepts", async () => {
  const add = jest.fn(() => Promise.resolve({ id: "r1" }));
  (adminDb.collection as jest.Mock).mockReturnValue({ add });
  await createCommunityReport({ stockCode: "PLS", targetType: "thread", targetId: "t1", reason: "user_report", details: undefined, userId: "u1" });
  expect(Object.entries((add.mock.calls as unknown[][])[0]![0] as object).filter(([, value]) => value === undefined)).toEqual([]);
});
