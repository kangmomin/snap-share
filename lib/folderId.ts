/**
 * Google Drive 폴더 URL 또는 ID 문자열에서 폴더 ID를 추출한다.
 *
 * 지원 형식:
 *   - https://drive.google.com/drive/folders/<ID>
 *   - https://drive.google.com/drive/u/0/folders/<ID>
 *   - https://drive.google.com/open?id=<ID>
 *   - https://drive.google.com/folderview?id=<ID>
 *   - 28자 이상의 raw ID 문자열 (alphanumeric + _-)
 */
export function extractFolderId(input: string): string | null {
  const trimmed = input.trim();

  // /folders/<ID> 패턴 — 경로 어디에 있든 추출
  const foldersMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (foldersMatch) return foldersMatch[1];

  // ?id=<ID> 쿼리 파라미터 패턴
  try {
    const url = new URL(trimmed);
    const id = url.searchParams.get("id");
    if (id && /^[a-zA-Z0-9_-]{10,}$/.test(id)) return id;
  } catch {
    // URL 파싱 실패 → raw ID 로 시도
  }

  // raw ID: 영숫자와 _- 만으로 구성된 10자 이상 문자열
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;

  return null;
}
