"use client";

export function ProjectPermissions({
  allowSelection,
  allowDownload,
  onChange,
}: {
  allowSelection: boolean;
  allowDownload: boolean;
  onChange: (permissions: {
    allowSelection: boolean;
    allowDownload: boolean;
  }) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="field-label mb-2">게스트 권한</legend>
      <label className="choice">
        <input
          type="checkbox"
          checked={allowSelection}
          onChange={(event) =>
            onChange({ allowSelection: event.target.checked, allowDownload })
          }
          className="mt-0.5 size-4 shrink-0"
        />
        <span>
          <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">셀렉 허용</span>
          <span className="mt-0.5 block text-xs text-zinc-500 dark:text-zinc-400">
            하트와 별점으로 평가하고 최종 제출할 수 있습니다.
          </span>
        </span>
      </label>
      <label className="choice">
        <input
          type="checkbox"
          checked={allowDownload}
          onChange={(event) =>
            onChange({ allowSelection, allowDownload: event.target.checked })
          }
          className="mt-0.5 size-4 shrink-0"
        />
        <span>
          <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">다운로드 허용</span>
          <span className="mt-0.5 block text-xs text-zinc-500 dark:text-zinc-400">
            별도 체크로 고른 원본을 다운로드할 수 있습니다.
          </span>
        </span>
      </label>
      <p className="field-hint">
        둘 다 허용하거나 하나만 허용할 수 있습니다. 코드별로 이 범위 안에서
        권한을 제한합니다.
      </p>
    </fieldset>
  );
}
