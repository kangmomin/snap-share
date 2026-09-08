import JSZip from "jszip";
import type { ZipEntry, ZipMessage } from "./zip";

self.onmessage = async ({ data }: MessageEvent<ZipEntry[]>) => {
  const send = (message: ZipMessage) => self.postMessage(message);
  try {
    const zip = new JSZip();
    for (const file of data) zip.file(file.name, await file.blob.arrayBuffer());
    // Already compressed media uses STORE; terminating the worker stops all ZIP work.
    const blob = await zip.generateAsync(
      { type: "blob", compression: "STORE" },
      ({ percent }) => send({ progress: percent }),
    );
    send({ blob });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : "ZIP 생성 실패" });
  }
};
