import test from "node:test";
import assert from "node:assert/strict";
import { errorText, isStaleFile, readable } from "../src/utils/errors.js";
import { API } from "../src/services/api.js";

test("only explanations reach the user, not status names, pages or traces", () => {
  assert.equal(
    readable("Nominal harus lebih dari nol."),
    "Nominal harus lebih dari nol.",
  );
  for (const text of [
    null,
    "",
    "Bad Request",
    "Internal Server Error",
    "<html><body>502 Bad Gateway</body></html>",
    '{"error":"Internal Server Error"}',
    "java.lang.NullPointerException",
    "error returned from database: SQLSTATE 23505",
  ])
    assert.equal(readable(text), "", String(text));
  assert.equal(readable("a".repeat(400)).length, 301);
});

test("a mistake of the program is explained without its own words", () => {
  const error = new TypeError(
    "Cannot read properties of undefined (reading 'map')",
  );
  assert.match(errorText(error), /tidak lengkap/);
  assert.equal(
    errorText(new Error("Pilih dua kantong.")),
    "Pilih dua kantong.",
  );
  assert.match(errorText(undefined), /tidak lengkap/);
  assert.ok(
    isStaleFile(
      new TypeError("Failed to fetch dynamically imported module: /a.js"),
    ),
  );
  assert.ok(!isStaleFile(error));
});

async function failure(answer) {
  const original = globalThis.fetch;
  globalThis.fetch = answer;
  try {
    return await API.login("http://example.test", "a@example.test", "x").then(
      () => assert.fail("the request must fail"),
      (error) => error,
    );
  } finally {
    globalThis.fetch = original;
  }
}

test("the explanation of the server wins over the name of its status", async () => {
  const reply = (body, status) => async () => Response.json(body, { status });
  const error = await failure(
    reply(
      { error: "Bad Request", message: "Nominal harus lebih dari nol." },
      400,
    ),
  );
  assert.equal(error.message, "Nominal harus lebih dari nol.");
  assert.match(
    (await failure(reply({ error: "Internal Server Error" }, 500))).message,
    /Server sedang bermasalah/,
  );
  assert.match(
    (
      await failure(
        async () => new Response("<html>nginx</html>", { status: 502 }),
      )
    ).message,
    /Server sedang bermasalah/,
  );
});

test("an unreachable server is described without its address", async () => {
  const error = await failure(async () => {
    throw new TypeError("fetch failed");
  });
  assert.match(error.message, /tidak dapat dihubungi/);
  assert.doesNotMatch(error.message, /example\.test|proxy|CORS/i);
  assert.match(error.detail, /example\.test/);
});
