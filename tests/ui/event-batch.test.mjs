import test from "node:test";
import assert from "node:assert/strict";

import { ItemEventBatcher } from "../../scripts/ui/event-batch.js";

test("synchronous pushes coalesce into one flush", async () => {
    let flushes = 0;
    let received = 0;
    const batcher = new ItemEventBatcher((events) => {
        flushes += 1;
        received += events.length;
    }, { schedule: (cb) => queueMicrotask(cb) });

    batcher.push({ kind: "create" });
    batcher.push({ kind: "update" });
    batcher.push({ kind: "delete" });
    await batcher.flushNow();
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(flushes, 1);
    assert.equal(received, 3);
});

test("flushNow is safe with no pending events", async () => {
    let flushes = 0;
    const batcher = new ItemEventBatcher(() => { flushes += 1; });
    await batcher.flushNow();
    assert.equal(flushes, 0);
});
