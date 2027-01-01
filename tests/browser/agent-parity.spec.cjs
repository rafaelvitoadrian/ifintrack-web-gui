const { test, expect } = require("@playwright/test");
const { permissionProfiles } = require("./permission-fixture.cjs");

const firstThread = "11111111-1111-4111-8111-111111111111";
const nextThread = "22222222-2222-4222-8222-222222222222";
const savedThreadKey =
  "fintrack.ai.thread:http://fixture.invalid:agent@example.test";

async function setupAgent(
  page,
  { stage2 = false, malformedHistory = false, grants } = {},
) {
  const calls = [],
    errors = [],
    unexpectedWrites = [];
  let created = false;
  let brokenHistory = malformedHistory;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(
    ({ firstThread, savedThreadKey }) => {
      // Enable only this fixture's agent mode, independent of local deployment flags.
      let runtime;
      Object.defineProperty(window, "__AKUN_RUNTIME__", {
        configurable: true,
        get: () => runtime,
        set: (value) => {
          runtime = { ...value, ai: { ...value.ai, agentEnabled: true } };
        },
      });
      localStorage.setItem("fintrack.token", "agent-fixture-token");
      localStorage.setItem("fintrack.identity", "agent@example.test");
      localStorage.setItem("fintrack.host", "http://fixture.invalid");
      localStorage.setItem("fintrack.loginAt", String(Date.now()));
      // A browser that last used the removed chat must open Tebby all the same.
      localStorage.setItem("fintrack.ai.mode", JSON.stringify("legacy"));
      localStorage.setItem(savedThreadKey, firstThread);
      sessionStorage.setItem(
        "fintrack.tabs",
        JSON.stringify({
          seq: 2,
          activeId: 1,
          tabs: [{ id: 1, route: "dashboard", params: {}, akunId: 1 }],
        }),
      );
    },
    { firstThread, savedThreadKey },
  );
  await page.route("**/__akun/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const json = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (pathname.startsWith("/__akun/agent/")) {
      calls.push({
        path: pathname,
        method: request.method(),
        headers: request.headers(),
        body:
          request.postData() && !pathname.endsWith("/attachments")
            ? request.postDataJSON()
            : null,
      });
      if (pathname === "/__akun/agent/threads" && request.method() === "GET")
        return json({
          threads: [
            ...(created ? [{ id: nextThread, title: "Percakapan baru" }] : []),
            { id: firstThread, title: "Riwayat tersimpan" },
          ],
        });
      if (pathname === "/__akun/agent/threads" && request.method() === "POST") {
        created = true;
        return json({ threadId: nextThread });
      }
      if (stage2 && pathname.endsWith("/attachments"))
        return json(
          { id: "document-id", name: "receipt.jpg", ready: true },
          201,
        );
      if (stage2 && pathname.endsWith("/actions/proposal-id"))
        return json(
          request.method() === "GET"
            ? { status: "pending" }
            : { status: "applied", message: "Tersimpan." },
        );
      if (stage2 && pathname === `/__akun/agent/threads/${firstThread}`)
        return json({
          approvalMode: "ask",
          messages: [
            {
              id: "proposal",
              role: "assistant",
              parts: [
                {
                  type: "tool-prepare_finance_change",
                  state: "output-available",
                  toolCallId: "proposal",
                  output: {
                    proposalId: "proposal-id",
                    title: "Buat rekening",
                    tool: "create_account",
                    summary: [{ label: "Nama", value: "Utama" }],
                  },
                },
              ],
            },
          ],
        });
      if (pathname === `/__akun/agent/threads/${firstThread}`)
        return json({
          messages: brokenHistory
            ? null
            : [
                {
                  id: "history-message",
                  role: "assistant",
                  parts: [{ type: "text", text: "Riwayat aman tersimpan." }],
                },
              ],
        });
      if (pathname === `/__akun/agent/threads/${nextThread}`)
        return json({ messages: [] });
      if (pathname === "/__akun/agent/chat") {
        const frames =
          [
            { type: "start", messageId: "streamed-message" },
            { type: "text-start", id: "answer" },
            {
              type: "text-delta",
              id: "answer",
              delta: "Ringkasan fixture berhasil dibaca.",
            },
            { type: "text-end", id: "answer" },
            { type: "finish", finishReason: "stop" },
          ]
            .map((frame) => `data: ${JSON.stringify(frame)}\n\n`)
            .join("") + "data: [DONE]\n\n";
        return route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "text/event-stream",
            "x-vercel-ai-ui-message-stream": "v1",
            "Cache-Control": "no-store",
          },
          body: frames,
        });
      }
      return json({ error: "Unknown fixture route" }, 404);
    }
    if (pathname.startsWith("/__akun/ai")) {
      unexpectedWrites.push(pathname);
      return json({ error: "Only Tebby may be asked" }, 404);
    }
    if (request.method() !== "GET") {
      unexpectedWrites.push(pathname);
      return json(
        { error: "Financial writes are forbidden in this fixture" },
        405,
      );
    }
    if (pathname === "/__akun/api/v2/user/fetchAuthorizedPermissionProfiles")
      return json(permissionProfiles(grants));
    if (pathname === "/__akun/api/v1/akunkeuangan")
      return json({
        data: [
          {
            id: 1,
            name: "Kantong fixture",
            accountNumber: "FIX001",
            saldo: 100000,
          },
        ],
      });
    return json({ data: [] });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Buka asisten AI", exact: true })
    .click();
  const drawer = page.getByRole("complementary", { name: "Tanya AI" });
  await expect(
    drawer.getByRole("heading", {
      name: stage2 ? "Tebby AI" : "Analisis AI · baca saja",
      exact: true,
    }),
  ).toBeVisible();
  return {
    drawer,
    calls,
    errors,
    unexpectedWrites,
    repairHistory: () => {
      brokenHistory = false;
    },
  };
}

test("agent restores thread history, retains minimized drafts, creates a thread and is the only chat", async ({
  page,
}) => {
  const state = await setupAgent(page);
  const { drawer } = state;
  await expect(
    drawer.getByText("Riwayat aman tersimpan.", { exact: true }),
  ).toBeVisible();
  await expect(drawer.getByLabel("Percakapan", { exact: true })).toHaveValue(
    firstThread,
  );
  await drawer
    .getByLabel("Pertanyaan", { exact: true })
    .fill("Draf tetap tersimpan saat diminimalkan");
  const historyRequests = () =>
    state.calls.filter((call) => call.method === "GET").length;
  const beforeMinimize = historyRequests();
  await drawer
    .getByRole("button", { name: "Minimalkan chat", exact: true })
    .click();
  await expect(drawer).not.toBeVisible();
  await page
    .getByRole("button", { name: "Buka asisten AI", exact: true })
    .click();
  await expect(drawer.getByLabel("Pertanyaan", { exact: true })).toHaveValue(
    "Draf tetap tersimpan saat diminimalkan",
  );
  expect(historyRequests()).toBe(beforeMinimize);
  await drawer.getByRole("button", { name: "Baru", exact: true }).click();
  await expect(drawer.getByLabel("Percakapan", { exact: true })).toHaveValue(
    nextThread,
  );
  await expect(drawer.getByLabel("Pertanyaan", { exact: true })).toHaveValue(
    "",
  );
  expect(
    await page.evaluate((key) => localStorage.getItem(key), savedThreadKey),
  ).toBe(nextThread);
  expect(
    state.calls.filter(
      (call) => call.path === "/__akun/agent/threads" && call.method === "POST",
    ),
  ).toHaveLength(1);
  await expect(drawer.getByText(/chat lama/i)).toHaveCount(0);
  expect(state.errors).toEqual([]);
  expect(state.unexpectedWrites).toEqual([]);
});

test("agent malformed history offers retry without crashing", async ({
  page,
}) => {
  const state = await setupAgent(page, { malformedHistory: true });
  await expect(state.drawer.getByRole("alert")).toContainText(
    "Riwayat percakapan belum dapat dibaca",
  );
  state.repairHistory();
  await state.drawer
    .getByRole("button", { name: "Coba muat ulang", exact: true })
    .click();
  await expect(
    state.drawer.getByText("Riwayat aman tersimpan.", { exact: true }),
  ).toBeVisible();
  await expect(state.drawer.getByRole("alert")).toHaveCount(0);
  expect(state.errors).toEqual([]);
  expect(state.unexpectedWrites).toEqual([]);
});

test("agent streams bounded AI SDK fixture frames and sends only the latest user message", async ({
  page,
}) => {
  const state = await setupAgent(page);
  await expect(
    state.drawer.getByText("Riwayat aman tersimpan.", { exact: true }),
  ).toBeVisible();
  await state.drawer
    .getByLabel("Pertanyaan", { exact: true })
    .fill("Ringkas pengeluaran periode ini");
  await state.drawer
    .getByRole("button", { name: "Tanya ↵", exact: true })
    .click();
  await expect(
    state.drawer.getByText("Ringkasan fixture berhasil dibaca.", {
      exact: true,
    }),
  ).toBeVisible();
  const requests = state.calls.filter(
    (call) => call.path === "/__akun/agent/chat",
  );
  expect(requests).toHaveLength(1);
  expect(requests[0].body.threadId).toBe(firstThread);
  expect(requests[0].body.messages).toHaveLength(1);
  expect(requests[0].body.messages[0].role).toBe("user");
  expect(requests[0].headers.authorization).toBe("Bearer agent-fixture-token");
  expect(requests[0].headers["x-akun-target"]).toBe("http://fixture.invalid");
  await expect(
    state.drawer.getByRole("button", { name: "Ulangi jawaban", exact: true }),
  ).toBeEnabled();
  expect(state.errors).toEqual([]);
  expect(state.unexpectedWrites).toEqual([]);
});

test("Tebby stage 2 shows a proposal, waits for approval and sends the attachment ID", async ({
  page,
}) => {
  const state = await setupAgent(page, { stage2: true });
  const decisions = () =>
    state.calls.filter(
      (c) => c.path.endsWith("/actions/proposal-id") && c.method === "POST",
    );
  const approve = state.drawer.getByRole("button", {
    name: "Setujui dan simpan",
  });
  await expect(approve).toBeEnabled();
  expect(decisions()).toHaveLength(0);
  await approve.click();
  await expect(state.drawer.getByText("Tersimpan.")).toBeVisible();
  expect(decisions().map((c) => c.body)).toEqual([{ decision: "approve" }]);
  await state.drawer.locator("input[type=file]").setInputFiles({
    name: "receipt.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("fixture"),
  });
  await state.drawer
    .getByLabel("Pertanyaan", { exact: true })
    .fill("Ringkas struk");
  await state.drawer
    .getByRole("button", { name: "Tanya ↵", exact: true })
    .click();
  await expect(
    state.drawer.getByText("Ringkasan fixture berhasil dibaca."),
  ).toBeVisible();
  expect(
    state.calls.find((c) => c.path.endsWith("/chat")).body.attachmentId,
  ).toBe("document-id");
  expect(state.errors).toEqual([]);
});

test("a View-only user can decline Tebby's proposal but not approve it", async ({
  page,
}) => {
  const state = await setupAgent(page, {
    stage2: true,
    grants: { "AI Chatbot": "View", AkunKeuangan: "View" },
  });
  const choice = (name) => state.drawer.getByRole("button", { name });
  await expect(choice("Tolak")).toBeEnabled();
  await expect(choice("Setujui dan simpan")).toBeDisabled();
  expect(state.calls.filter((call) => call.method === "POST")).toEqual([]);
  expect(state.errors).toEqual([]);
});
