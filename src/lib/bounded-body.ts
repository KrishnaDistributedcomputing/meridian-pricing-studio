import "server-only";

export class BodyError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** Count bytes before parsing, even for chunked bodies. Do not retain an array of tiny chunks. */
export async function readBoundedBody(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const encoding = request.headers.get("content-encoding")?.trim().toLowerCase() ?? "identity";
  if (encoding !== "identity") throw new BodyError("Send an uncompressed request.", 415);
  const length = request.headers.get("content-length");
  if (length !== null && !/^\d+$/.test(length)) throw new BodyError("Invalid request length.");
  if (Number(length) > limit) throw new BodyError("Request too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new BodyError("A request body is required.");
  let bytes = new Uint8Array(Math.min(limit, 64 * 1024));
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const next = size + value.byteLength;
      if (next > limit) {
        void reader.cancel().catch(() => {});
        throw new BodyError("Request too large.", 413);
      }
      if (next > bytes.length) {
        const expanded = new Uint8Array(Math.min(limit, Math.max(next, bytes.length * 2)));
        expanded.set(bytes);
        bytes = expanded;
      }
      bytes.set(value, size);
      size = next;
    }
  } catch (error) {
    if (error instanceof BodyError) throw error;
    throw new BodyError("Could not read the request body.");
  } finally {
    reader.releaseLock();
  }
  if (length !== null && Number(length) !== size) throw new BodyError("Invalid request length.");
  return bytes.subarray(0, size);
}

export async function readBoundedJson(request: Request, limit: number): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new BodyError("Send a JSON request.", 415);
  }
  const bytes = await readBoundedBody(request, limit);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new BodyError("Send valid JSON.");
  }
}
