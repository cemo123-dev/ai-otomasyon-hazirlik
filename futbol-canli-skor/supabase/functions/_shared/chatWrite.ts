// Retry only the conditional database write. Never generate a second answer.
export async function saveChatReply(
  write: () => PromiseLike<{ error: unknown; data: unknown }>,
) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { error, data } = await write();
      if (!error) return data ? "saved" : "closed";
    } catch {
      // Transport failure may have occurred after the write was committed.
    }
  }
  return "unavailable";
}
