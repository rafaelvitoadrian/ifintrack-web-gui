// Resolve only explicit retries of the latest failed/incomplete turn. A new
// question must never inherit a failed request or its attachment.
export function resolveChatRequest(question, messages = []) {
  const text = question.trim();
  const continuation =
    /^(?:(?:tolong|silakan)\s+)?(?:lanjut(?:kan)?(?:\s+(?:yang\s+)?(?:sebelumnya|tadi|lagi))?|(?:coba\s+)?(?:ulang(?:i)?|lagi)(?:\s+(?:sebelumnya|tadi|lagi))?|coba\s+lagi|retry|try\s+again|continue)[.!?\s]*$/i;
  const latest = messages.at(-1);
  return continuation.test(text) &&
    latest?.role === "assistant" &&
    latest.retryRequest
    ? latest.retryRequest
    : { question: text };
}
