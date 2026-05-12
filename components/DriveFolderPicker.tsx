"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface PickedFolder {
  folderId: string;
  folderName: string;
}

interface DriveFolderPickerProps {
  /** 폴더 선택 완료 시 호출 */
  onPicked: (folder: PickedFolder) => void;
  /** 트리거 버튼 라벨 (기본: "Drive 폴더 선택") */
  buttonLabel?: string;
  /** 버튼에 추가할 className */
  className?: string;
  /** 비활성화 */
  disabled?: boolean;
}

const GAPI_SCRIPT_SRC = "https://apis.google.com/js/api.js";
const GSI_SCRIPT_SRC = "https://accounts.google.com/gsi/client";
const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

/**
 * <script src=...> 를 <head> 에 1회 삽입한다 (이미 있으면 재사용).
 * 로드 완료 시 resolve.
 */
function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${src}"]`
    );
    if (existing) {
      if (existing.dataset.loaded === "true") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () =>
        reject(new Error(`Failed to load ${src}`))
      );
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => {
      script.dataset.loaded = "true";
      resolve();
    });
    script.addEventListener("error", () =>
      reject(new Error(`Failed to load ${src}`))
    );
    document.head.appendChild(script);
  });
}

/**
 * Google Drive Picker (drive.file scope) 트리거 버튼.
 *
 * 사용자가 버튼을 누르면:
 *  1. gapi + gsi 스크립트를 lazy-load
 *  2. GIS tokenClient 로 drive.file scope의 access token 을 얻음
 *  3. Picker 를 띄워 폴더 1개를 선택받음
 *  4. onPicked({ folderId, folderName }) 호출
 *
 * 필요 env (build 시 빌드되며 NEXT_PUBLIC_* 으로 client 노출):
 *  - NEXT_PUBLIC_GOOGLE_CLIENT_ID
 *  - NEXT_PUBLIC_GOOGLE_API_KEY
 *  - NEXT_PUBLIC_GOOGLE_PROJECT_NUMBER (Cloud Console 프로젝트 번호; Picker appId)
 */
export function DriveFolderPicker({
  onPicked,
  buttonLabel = "Drive 폴더 선택",
  className,
  disabled,
}: DriveFolderPickerProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Picker 인스턴스 — unmount 시 정리
  const pickerRef = useRef<GooglePickerInstance | null>(null);

  // env (client-exposed) — 누락 시 사용자에게 안내
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_API_KEY;
  const appId = process.env.NEXT_PUBLIC_GOOGLE_PROJECT_NUMBER;
  const isConfigured = Boolean(clientId && apiKey && appId);

  useEffect(() => {
    return () => {
      pickerRef.current?.dispose?.();
    };
  }, []);

  const showPicker = useCallback(
    (accessToken: string) => {
      if (!window.google?.picker || !apiKey || !appId) {
        setError("Picker 초기화에 실패했습니다.");
        return;
      }

      const view = new window.google.picker.DocsView()
        .setIncludeFolders(true)
        .setSelectFolderEnabled(true)
        .setMimeTypes("application/vnd.google-apps.folder")
        .setOwnedByMe(false); // 공유받은 폴더도 선택 가능하도록 false (기본값이지만 명시)

      const picker = new window.google.picker.PickerBuilder()
        .addView(view)
        .setOAuthToken(accessToken)
        .setDeveloperKey(apiKey)
        .setAppId(appId)
        .setOrigin(window.location.protocol + "//" + window.location.host)
        .setTitle("공유할 Drive 폴더를 선택하세요")
        .setCallback((response) => {
          if (response.action === window.google!.picker!.Action.PICKED) {
            const doc = response.docs?.[0];
            if (doc?.id && doc.mimeType === "application/vnd.google-apps.folder") {
              onPicked({ folderId: doc.id, folderName: doc.name });
            } else {
              setError("폴더만 선택 가능합니다.");
            }
          }
          if (
            response.action === window.google!.picker!.Action.PICKED ||
            response.action === window.google!.picker!.Action.CANCEL
          ) {
            // Picker 자체는 자동으로 닫힘. dispose 는 unmount 시.
          }
        })
        .build();

      pickerRef.current?.dispose?.();
      pickerRef.current = picker;
      picker.setVisible(true);
    },
    [apiKey, appId, onPicked]
  );

  const handleClick = useCallback(async () => {
    if (!isConfigured) {
      setError(
        "Picker 환경변수가 설정되지 않았습니다. 관리자에게 문의해주세요."
      );
      return;
    }
    setError(null);
    setIsLoading(true);
    try {
      // 1. 스크립트 로드 (병렬)
      await Promise.all([loadScript(GAPI_SCRIPT_SRC), loadScript(GSI_SCRIPT_SRC)]);

      // 2. gapi.picker 모듈 로드
      await new Promise<void>((resolve, reject) => {
        if (!window.gapi) {
          reject(new Error("gapi 로드 실패"));
          return;
        }
        window.gapi.load("picker", () => resolve());
      });

      // 3. GIS tokenClient 로 access token 획득
      const oauth2 = window.google?.accounts?.oauth2;
      if (!oauth2) throw new Error("Google Identity Services 로드 실패");

      const accessToken = await new Promise<string>((resolve, reject) => {
        const tokenClient = oauth2.initTokenClient({
          client_id: clientId!,
          scope: DRIVE_FILE_SCOPE,
          callback: (resp) => {
            if (resp.error || !resp.access_token) {
              reject(new Error(resp.error_description || resp.error || "토큰 획득 실패"));
              return;
            }
            resolve(resp.access_token);
          },
        });
        // 이미 동의한 사용자라면 silent 로 토큰 획득
        tokenClient.requestAccessToken({ prompt: "" });
      });

      // 4. Picker 표시
      showPicker(accessToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Picker 호출 실패");
    } finally {
      setIsLoading(false);
    }
  }, [clientId, isConfigured, showPicker]);

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled || isLoading || !isConfigured}
        className={
          className ??
          "self-start rounded-full border border-zinc-300 bg-white px-5 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
        }
      >
        {isLoading ? "Picker 여는 중..." : buttonLabel}
      </button>
      {!isConfigured && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          Picker 환경변수(NEXT_PUBLIC_GOOGLE_*)가 설정되지 않았습니다.
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
