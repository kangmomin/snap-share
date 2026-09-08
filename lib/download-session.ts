import { apiFetch } from "./api/client";

export interface DownloadSession {
  id: string;
  check: () => Promise<void>;
  finish: () => Promise<void>;
}

/** Covers fetches and browser ZIP generation; a lost lease cannot deliver a file. */
export async function beginDownloadSession(
  rawEndpointBase: string,
  controller: AbortController,
): Promise<DownloadSession> {
  const endpoint = rawEndpointBase.replace(/\/files$/, "/downloads");
  const job = await apiFetch<{ id: string }>(endpoint, {
    method: "POST",
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
  });
  const path = `${endpoint}/${job.id}`;
  let finished = false;
  let heartbeatPending = false;
  const check = async () => {
    controller.signal.throwIfAborted();
    try {
      await apiFetch(path, {
        method: "PATCH",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3000)]),
      });
      controller.signal.throwIfAborted();
    } catch (error) {
      controller.abort(error);
      throw error;
    }
  };
  const heartbeat = setInterval(async () => {
    if (finished || heartbeatPending || controller.signal.aborted) return;
    heartbeatPending = true;
    try {
      await check();
    } catch {
      /* check aborts all associated work. */
    } finally {
      heartbeatPending = false;
    }
  }, 3000);
  return {
    id: job.id,
    check,
    finish: async () => {
      if (finished) return;
      finished = true;
      clearInterval(heartbeat);
      try {
        await apiFetch(path, {
          method: "DELETE",
          keepalive: true,
          signal: AbortSignal.timeout(3000),
        });
      } catch {
        /* An unreachable client loses its server lease automatically. */
      }
    },
  };
}
