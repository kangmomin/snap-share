import { describe, it, expect } from "vitest";
import { extractFolderId } from "@/lib/folderId";

describe("extractFolderId", () => {
  it("폴더 URL /drive/folders/<ID> 에서 ID를 추출한다", () => {
    const result = extractFolderId(
      "https://drive.google.com/drive/folders/1A2B3C4D5E6F7G8H9I0J1K2L3M4N"
    );
    expect(result).toBe("1A2B3C4D5E6F7G8H9I0J1K2L3M4N");
  });

  it("계정 경로가 포함된 URL /drive/u/0/folders/<ID> 에서 ID를 추출한다", () => {
    const result = extractFolderId(
      "https://drive.google.com/drive/u/0/folders/1A2B3C4D5E6F7G8H9I0J1K2L3M4N"
    );
    expect(result).toBe("1A2B3C4D5E6F7G8H9I0J1K2L3M4N");
  });

  it("?id= 쿼리 파라미터에서 ID를 추출한다", () => {
    const result = extractFolderId(
      "https://drive.google.com/open?id=1A2B3C4D5E6F7G8H9I0J1K2L3M4N"
    );
    expect(result).toBe("1A2B3C4D5E6F7G8H9I0J1K2L3M4N");
  });

  it("folderview?id= 쿼리 파라미터에서 ID를 추출한다", () => {
    const result = extractFolderId(
      "https://drive.google.com/folderview?id=1A2B3C4D5E6F7G8H9I0J1K2L3M4N"
    );
    expect(result).toBe("1A2B3C4D5E6F7G8H9I0J1K2L3M4N");
  });

  it("raw ID 문자열을 그대로 반환한다", () => {
    const result = extractFolderId("1A2B3C4D5E6F7G8H9I0J1K2L3M4N");
    expect(result).toBe("1A2B3C4D5E6F7G8H9I0J1K2L3M4N");
  });

  it("언더스코어와 하이픈이 포함된 raw ID를 처리한다", () => {
    const result = extractFolderId("1ABC_DEF-GHI_JKL_MNO");
    expect(result).toBe("1ABC_DEF-GHI_JKL_MNO");
  });

  it("앞뒤 공백을 무시한다", () => {
    const result = extractFolderId(
      "  https://drive.google.com/drive/folders/1A2B3C4D5E6F7G8H9I0J1K2L3M4N  "
    );
    expect(result).toBe("1A2B3C4D5E6F7G8H9I0J1K2L3M4N");
  });

  it("빈 문자열에 대해 null을 반환한다", () => {
    const result = extractFolderId("");
    expect(result).toBeNull();
  });

  it("짧은 문자열에 대해 null을 반환한다", () => {
    const result = extractFolderId("short");
    expect(result).toBeNull();
  });

  it("Google Drive가 아닌 URL에 대해 null을 반환한다", () => {
    const result = extractFolderId("https://example.com/folders/short");
    expect(result).toBeNull();
  });
});
