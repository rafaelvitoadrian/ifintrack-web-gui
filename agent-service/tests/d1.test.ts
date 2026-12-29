import test from "node:test";
import assert from "node:assert/strict";
import {
  Miniflare,
  convertV4MiniflareOptions,
} from "../../node_modules/miniflare/dist/src/index.js";
import { D1Store } from "@mastra/cloudflare-d1";
import { Memory } from "@mastra/memory";
import { d1RateLimiter } from "../src/security.js";

test("real local D1 persists Mastra threads/messages across adapter instances and enforces an atomic rate limit", async (t) => {
  const local = new Miniflare(
    convertV4MiniflareOptions({
      name: "d1-test",
      modules: true,
      script: 'export default {fetch(){return new Response("ok")}}',
      compatibilityDate: "2026-10-17",
      d1Databases: { DB: "agent-test-database" },
    }),
  );
  t.after(() => local.dispose());
  const db = await local.getD1Database("DB");
  const first = new D1Store({
    id: "d1-one",
    binding: db as any,
    tablePrefix: "test_",
  });
  await first.init();
  const memory = new Memory({
    storage: first,
    options: {
      semanticRecall: false,
      workingMemory: { enabled: false },
      observationalMemory: false,
      generateTitle: false,
    },
  });
  const thread = await memory.createThread({
    threadId: crypto.randomUUID(),
    resourceId: "user-a",
    title: "Test",
  });
  await memory.saveMessages({
    messages: [
      {
        id: crypto.randomUUID(),
        role: "user",
        threadId: thread.id,
        resourceId: "user-a",
        createdAt: new Date(),
        type: "text",
        content: {
          format: 2,
          parts: [{ type: "text", text: "Pesan tersimpan" }],
        },
      },
    ],
  });
  await memory.settled();
  const second = new D1Store({
    id: "d1-two",
    binding: db as any,
    tablePrefix: "test_",
  });
  await second.init();
  const restored = new Memory({
    storage: second,
    options: {
      semanticRecall: false,
      workingMemory: { enabled: false },
      observationalMemory: false,
    },
  });
  assert.equal(
    (await restored.getThreadById({ threadId: thread.id }))?.resourceId,
    "user-a",
  );
  assert.equal(
    (await restored.recall({ threadId: thread.id, resourceId: "user-a" }))
      .messages.length,
    1,
  );
  assert.deepEqual(
    (await restored.listThreads({ filter: { resourceId: "user-b" } })).threads,
    [],
  );
  await db.exec(
    "CREATE TABLE agent_rate_limits(resource TEXT NOT NULL, window INTEGER NOT NULL, requests INTEGER NOT NULL, PRIMARY KEY(resource, window));",
  );
  const limiter = d1RateLimiter(db as any, 2);
  const attempts = await Promise.allSettled([
    limiter("a"),
    limiter("a"),
    limiter("a"),
  ]);
  assert.equal(
    attempts.filter((result) => result.status === "fulfilled").length,
    2,
  );
  assert.equal(
    (
      attempts.find(
        (result) => result.status === "rejected",
      ) as PromiseRejectedResult
    ).reason.status,
    429,
  );
  await limiter("b");
});
