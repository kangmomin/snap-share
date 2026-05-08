import { customAlphabet } from "nanoid";

const DEFAULT_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * 고유 ID 생성 헬퍼. 충돌 발생 시 최대 maxRetries 회 재시도.
 *
 * @param length    생성할 문자열 길이
 * @param exists    후보가 이미 존재하는지 검사하는 함수
 * @param label     실패 시 에러 메시지에 포함될 라벨 (예: "slug", "공유 코드")
 * @param maxRetries 기본 5
 */
export async function generateUniqueId(
  length: number,
  exists: (candidate: string) => Promise<boolean>,
  label: string,
  maxRetries = 5
): Promise<string> {
  const generator = customAlphabet(DEFAULT_ALPHABET, length);
  for (let i = 0; i < maxRetries; i++) {
    const candidate = generator();
    if (!(await exists(candidate))) return candidate;
  }
  throw new Error(`${label} 생성 실패: ${maxRetries}회 충돌`);
}
