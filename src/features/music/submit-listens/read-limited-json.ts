/** Content-Length は送信側の申告なので信用せず、読みながら大きさを確かめる。 */
export async function readLimitedJson({
  request,
  maxBytes,
}: {
  request: Request;
  maxBytes: number;
}): Promise<{ ok: true; body: unknown } | { ok: false; code: 400 | 413; error: string }> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    // ReadableStream の for await は DOM の型に無いので reader で読む
    const reader = request.body?.getReader();
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return { ok: false, code: 413, error: "Payload too large" };
      }
      chunks.push(value);
    }
    return { ok: true, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
  } catch {
    return { ok: false, code: 400, error: "Invalid JSON" };
  }
}
