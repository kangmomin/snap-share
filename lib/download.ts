/** Drive permits duplicate names and path characters; ZIP entries must be unique flat files. */
export function uniqueDownloadNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name, index) => {
    const cleaned =
      Array.from(name.normalize("NFC"), (char) =>
        char.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(char) ? "_" : char,
      )
        .join("")
        .replace(/[. ]+$/g, "") || `image_${index + 1}`;
    const base = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(cleaned)
      ? `_${cleaned}`
      : cleaned;
    const dot = base.lastIndexOf(".");
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const extension = dot > 0 ? base.slice(dot) : "";
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate.toLowerCase()))
      candidate = `${stem} (${suffix++})${extension}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

export function responseFileName(response: Response, fallback: string): string {
  const match = response.headers
    .get("content-disposition")
    ?.match(/filename\*=UTF-8''([^;]+)/i);
  if (match) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      /* Use the fallback for malformed headers. */
    }
  }
  return fallback;
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Allow browsers to begin consuming the URL before releasing it.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readDownloadBody(
  response: Response,
  signal: AbortSignal,
  onProgress: (bytes: number, total?: number) => void,
) {
  signal.throwIfAborted();
  const rawLength = response.headers.get("content-length");
  const length = rawLength === null ? undefined : Number(rawLength);
  const total =
    length !== undefined && Number.isFinite(length) && length >= 0
      ? length
      : undefined;
  if (!response.body) {
    const blob = await response.blob();
    signal.throwIfAborted();
    onProgress(blob.size, total);
    return blob;
  }
  const reader = response.body.getReader();
  const abort = () => {
    void reader.cancel(signal.reason).catch(() => {});
  };
  signal.addEventListener("abort", abort, { once: true });
  const chunks: ArrayBuffer[] = [];
  let bytes = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      chunks.push(new Uint8Array(value).buffer);
      onProgress(bytes, total);
    }
  } finally {
    signal.removeEventListener("abort", abort);
    reader.releaseLock();
  }
  signal.throwIfAborted();
  if (total !== undefined && bytes !== total)
    throw new Error("파일 전송이 중간에 끊겼습니다");
  return new Blob(chunks, {
    type: response.headers.get("content-type") ?? "application/octet-stream",
  });
}
