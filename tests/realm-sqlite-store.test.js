import { describe, expect, it } from "vitest";
import { createSqliteStore } from "../app/lib/realm/sqlite-store.js";

// Tracks how many connection calls run at once, like the plugin's thread pool.
function makeConnection({ busyBegins = 0 } = {}) {
  let active = 0;
  let maxActive = 0;
  let begins = 0;
  let calls = 0;
  const step = async (value) => {
    calls += 1;
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 1));
    active -= 1;
    return value;
  };
  return {
    get maxActive() {
      return maxActive;
    },
    get begins() {
      return begins;
    },
    get calls() {
      return calls;
    },
    query: () => step({ values: [] }),
    run: () => step({ changes: { changes: 1, lastId: 1 } }),
    execute: () => step({ changes: { changes: 0 } }),
    async beginTransaction() {
      begins += 1;
      if (begins <= busyBegins) {
        throw new Error(
          "Failed in beginTransactiondatabase is locked (code 5)",
        );
      }
      return step({ changes: { changes: 0 } });
    },
    commitTransaction: () => step({ changes: { changes: 0 } }),
    rollbackTransaction: () => step({ changes: { changes: 0 } }),
  };
}

describe("sqlite store", () => {
  it("never lets two connection calls run at the same time", async () => {
    const connection = makeConnection();
    const store = createSqliteStore(connection);
    await Promise.all([
      store.upsertCells([{ x: 1, y: 1 }]),
      store.addTrackPoints([{ expeditionId: 1, lat: 34, lng: 36 }]),
      store.getCellCount(),
    ]);
    expect(connection.maxActive).toBe(1);
  });

  it("inserts a large batch in a few native calls, not one per cell", async () => {
    const connection = makeConnection();
    const store = createSqliteStore(connection);
    const cells = Array.from({ length: 450 }, (_, i) => ({
      x: 100 + i,
      y: 200,
    }));
    const result = await store.upsertCells(cells);
    expect(result.inserted).toBe(450);
    expect(connection.calls).toBeLessThanOrEqual(8);
  });

  it("retries a transaction that hits the locked busy error", async () => {
    const connection = makeConnection({ busyBegins: 1 });
    const store = createSqliteStore(connection);
    const result = await store.upsertCells([{ x: 1, y: 1 }]);
    expect(result.inserted).toBe(1);
    expect(connection.begins).toBe(2);
  });
});
