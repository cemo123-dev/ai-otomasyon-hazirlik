import { openLigaFeed } from "../_shared/openLigaFeed.ts";

Deno.test("OpenLiga contact, HTTP backoff, cap and reset", async () => {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  let now = originalNow();
  let calls = 0;
  let status = 429;
  let agent = "";
  Date.now = () => now;
  globalThis.fetch = (_, init) => {
    calls++;
    agent = new Headers(init?.headers).get("User-Agent") ?? "";
    return Promise.resolve(Response.json([], { status }));
  };
  async function check(expected: number) {
    const rows = await openLigaFeed();
    if (rows.length || calls !== expected) {
      throw new Error(`Expected ${expected} requests, got ${calls}`);
    }
  }
  try {
    let expected = 0;
    for (const seconds of [30, 60, 120, 240, 300, 300]) {
      await check(++expected);
      if (
        !agent.includes(
          "https://github.com/cemo123-dev/ai-otomasyon-hazirlik/issues",
        )
      ) {
        throw new Error("Missing contact");
      }
      status = 503;
      now += seconds * 1000 - 1;
      await check(expected);
      now++;
    }
    status = 200;
    await check(++expected);
    status = 500;
    await check(++expected);
    await check(expected);
    now += 30_000;
    status = 200;
    await check(++expected);
  } finally {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
  }
});
