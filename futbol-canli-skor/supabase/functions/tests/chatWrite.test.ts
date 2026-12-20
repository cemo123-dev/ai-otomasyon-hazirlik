import { assertEquals } from "jsr:@std/assert@1";
import { saveChatReply } from "../_shared/chatWrite.ts";
Deno.test("D50 retries a failed chat write once", async () => {
  let n = 0;
  const result = await saveChatReply(() =>
    Promise.resolve(
      ++n === 1 ? { error: {}, data: null } : { error: null, data: { id: 1 } },
    )
  );
  assertEquals([n, result], [2, "saved"]);
});
Deno.test("D50 no retry on settled row; no false success on failed transport", async () => {
  let n = 0;
  assertEquals(
    await saveChatReply(() => {
      n++;
      return Promise.resolve({ error: null, data: null });
    }),
    "closed",
  );
  assertEquals(n, 1);
  assertEquals(
    await saveChatReply(() => {
      n++;
      return Promise.reject(new Error());
    }),
    "unavailable",
  );
  assertEquals(n, 3);
});
