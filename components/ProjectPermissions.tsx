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
      <legend className="mb-2 text-sm font-medium">게스트 권한</legend>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3">
        <input
          type="checkbox"
          checked={allowSelection}
          onChange={(event) =>
            onChange({ allowSelection: event.target.checked, allowDownload })
          }
          className="mt-1"
        />
        <span>
          <span className="block text-sm font-medium">셀렉 허용</span>
          <span className="text-xs text-zinc-500">
            하트와 별점으로 평가하고 최종 제출할 수 있습니다.
          </span>
        </span>
      </label>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3">
        <input
          type="checkbox"
          checked={allowDownload}
          onChange={(event) =>
            onChange({ allowSelection, allowDownload: event.target.checked })
          }
          className="mt-1"
        />
        <span>
          <span className="block text-sm font-medium">다운로드 허용</span>
          <span className="text-xs text-zinc-500">
            별도 체크로 고른 원본을 다운로드할 수 있습니다.
          </span>
        </span>
      </label>
      <p className="text-xs text-zinc-500">
        둘 다 허용하거나 하나만 허용할 수 있습니다. 코드별로 이 범위 안에서
        권한을 제한합니다.
      </p>
    </fieldset>
  );
}
