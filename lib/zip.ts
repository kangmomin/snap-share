export type ZipEntry = { name: string; blob: Blob };
export type ZipMessage =
  | { progress: number }
  | { blob: Blob }
  | { error: string };

export function generateZip(
  files: ZipEntry[],
  signal: AbortSignal,
  onProgress: (percent: number) => void,
): Promise<Blob> {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./zip.worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      signal.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    worker.onmessage = ({ data }: MessageEvent<ZipMessage>) => {
      if (signal.aborted) return;
      if ("progress" in data) onProgress(data.progress);
      else {
        cleanup();
        if ("blob" in data) resolve(data.blob);
        else reject(new Error(data.error));
      }
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error("ZIP 파일을 만들지 못했습니다."));
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.postMessage(files);
  });
}
