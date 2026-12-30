const { test, expect } = require("@playwright/test");
const threadA = "11111111-1111-4111-8111-111111111111";
async function setup(page) {
  const errors = [],
    chats = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    let runtime;
    Object.defineProperty(window, "__AKUN_RUNTIME__", {
      get: () => runtime,
      set: (value) => {
        runtime = { ...value, ai: { ...value.ai, agentEnabled: true } };
      },
    });
    localStorage.setItem("fintrack.token", "agent-fixture-token");
    localStorage.setItem("fintrack.identity", "agent@example.com");
    localStorage.setItem("fintrack.loginAt", String(Date.now()));
    localStorage.setItem("fintrack.host", "http://fixture.invalid");
    sessionStorage.setItem(
      "fintrack.tabs",
      JSON.stringify({
        seq: 2,
        tabs: [{ id: 1, route: "dashboard", params: {}, akunId: 1 }],
        activeId: 1,
      }),
    );
  });
  const history = [
    {
      id: "old-answer",
      role: "assistant",
      parts: [{ type: "text", text: "Riwayat tersimpan dengan aman." }],
    },
  ];
  await page.route("**/__akun/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    const fulfill = (data) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (path === "/__akun/api/v2/user/fetchAuthorizedPermissionProfiles")
      return fulfill([{ userRoles: [{ userRoleFunctions: ["AI Chatbot", "AkunKeuangan", "Transaction", "Category"].map(name => ({ function: { functionName: name }, accessLevel: { accessLevelName: "View" } })) }] }]);
    if (path === "/__akun/agent/threads") {
      if (request.method() === "POST") return fulfill({ threadId: threadA });
      return fulfill({
        threads: [{ id: threadA, title: "Percakapan keuangan" }],
      });
    }
    if (path === `/__akun/agent/threads/${threadA}`)
      return fulfill({ messages: history });
    if (path === "/__akun/agent/chat") {
      const body = request.postDataJSON();
      chats.push({ body, headers: request.headers() });
      const id = `reply-${chats.length}`;
      const text =
        "Pengeluaran September 2026 Rp1.250,55. <img src=x onerror=alert(1)>";
      const chunks = [
        { type: "start", messageId: id },
        { type: "start-step" },
        {
          type: "tool-input-available",
          toolCallId: "call-1",
          toolName: "get_spending_summary",
          input: { from: "2026-09-01", to: "2026-09-30" },
        },
        {
          type: "tool-output-available",
          toolCallId: "call-1",
          output: { expense: "1250.55" },
        },
        { type: "text-start", id: "text" },
        { type: "text-delta", id: "text", delta: text },
        { type: "text-end", id: "text" },
        { type: "finish-step" },
        { type: "finish" },
      ];
      history.push(body.messages[0], {
        id,
        role: "assistant",
        parts: [{ type: "text", text }],
      });
      return route.fulfill({
        contentType: "text/event-stream",
        headers: { "x-vercel-ai-ui-message-stream": "v1" },
        body:
          chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") +
          "data: [DONE]\n\n",
      });
    }
    if (path === "/__akun/ai/config")
      return fulfill({
        enabled: true,
        active: { ready: true, model: "fixture" },
      });
    if (path === "/__akun/api/v1/akunkeuangan")
      return fulfill({ data: [{ id: 1, name: "Utama", saldo: 0 }] });
    return fulfill({ data: [] });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Buka asisten AI", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Analisis AI · baca saja" }),
  ).toBeVisible();
  await expect(page.locator(".chat-message.assistant")).toContainText(
    "Riwayat tersimpan",
  );
  return { chats, errors };
}
test("Mastra chat restores history, streams tool/text parts, regenerates and escapes HTML", async ({
  page,
}) => {
  const { chats, errors } = await setup(page);
  await page
    .getByLabel("Pertanyaan", { exact: true })
    .fill("Berapa pengeluaran September 2026?");
  await page.getByRole("button", { name: "Tanya ↵", exact: true }).click();
  await expect(page.locator(".chat-message.assistant").last()).toContainText(
    "Rp1.250,55",
  );
  await page.screenshot({ path: "test-results/finance-agent-desktop.png" });
  await expect(page.locator(".chat-message.assistant").last()).toContainText(
    "Data berhasil diambil",
  );
  await expect(page.locator(".chat-message img")).toHaveCount(0);
  expect(chats[0].body.threadId).toBe(threadA);
  expect(chats[0].body.messages).toHaveLength(1);
  expect(chats[0].body.messages[0].role).toBe("user");
  expect(JSON.stringify(chats[0].body)).not.toContain("agent-fixture-token");
  expect(chats[0].headers.authorization).toBe("Bearer agent-fixture-token");
  await page
    .getByRole("button", { name: "Ulangi jawaban", exact: true })
    .click();
  await expect.poll(() => chats.length).toBe(2);
  expect(chats[1].body.trigger).toBe("regenerate-message");
  await expect(
    page.getByRole("button", { name: "Ulangi jawaban", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Tutup chat", exact: true }).click();
  await page.getByRole("button", { name: "Buka asisten AI", exact: true }).click();
  await expect(page.locator(".chat-message.assistant").last()).toContainText(
    "Rp1.250,55",
  );
  expect(errors).toEqual([]);
});
test("stop cancels a pending request, and legacy chat remains available", async ({
  page,
}) => {
  const { errors } = await setup(page);
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/__akun/agent/chat", async (route) => {
    await pending;
    await route.abort().catch(() => {});
  });
  await page
    .getByLabel("Pertanyaan", { exact: true })
    .fill("Analisis bulan ini");
  await page.getByRole("button", { name: "Tanya ↵", exact: true }).click();
  await expect(page.getByRole("region", { name: "Proses analisis AI" })).toBeVisible();
  await expect(page.locator(".agent-progress-orbit")).toBeVisible();
  await page.getByLabel("Aktivitas AI: Mengirim pertanyaan…", { exact: true }).click();
  await expect(page.getByRole("list", { name: "Tahapan proses AI" })).toBeVisible();
  await page.screenshot({path:"test-results/agent-progress-desktop.png"});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:"test-results/agent-progress-mobile.png"});
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(page.locator(".agent-progress-orbit")).toHaveCSS("animation-name","none");
  await page
    .getByRole("button", { name: "Hentikan jawaban", exact: true })
    .click();
  release();
  await expect(page.locator(".agent-progress")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Hentikan jawaban", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Chat lama", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Tanya AI · semua kantong" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Analisis baru", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("history restore animates and dropdown aligns on desktop and mobile", async ({ page }) => {
  const { errors } = await setup(page);
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  await page.route(`**/__akun/agent/threads/${threadA}`, async route => {
    await wait;
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({messages:[]}) }).catch(() => {});
  });
  await page.getByRole("button", { name: "Riwayat", exact: true }).click();
  await expect(page.locator(".agent-history-loading")).toBeVisible();
  await expect(page.locator(".agent-history-status").getByRole("status")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Memulihkan percakapan");
  for (const width of [1440, 390]) {
    await page.setViewportSize({width, height:900});
    const select = await page.locator("#agent-thread").boundingBox();
    const arrow = await page.locator(".agent-thread-chevron").boundingBox();
    expect(Math.abs(select.y + select.height / 2 - arrow.y - arrow.height / 2)).toBeLessThan(1);
    await expect(page.locator("#agent-thread")).toHaveCSS("height", width < 1024 ? "44px" : "40px");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({path:`test-results/history-loading-${width}.png`});
  }
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(page.locator(".agent-history-dots i").first()).toHaveCSS("animation-name","none");
  release();
  await expect(page.locator(".agent-history-loading")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("new chat keeps its toolbar and composer usable on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await expect(page.getByLabel("Pertanyaan", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Chat lama", exact: true }),
  ).toBeVisible();
  expect(
    await page
      .locator(".ai-drawer")
      .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
  ).toBe(true);
  await page.screenshot({ path: "test-results/finance-agent-mobile.png" });
});

