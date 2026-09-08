/**
 * 게스트 셀렉 평가 캐시 키 — GalleryView/CodeEntryForm/SlugClient 가 공유한다.
 * selectionsEndpoint 문자열이 세 곳에서 바이트 동일해야 캐시가 정확히 일치한다.
 */
export function guestSelectionsQueryKey(selectionsEndpoint: string | undefined, codeId?: string) {
  return codeId ? ["guest-selections", selectionsEndpoint, codeId] as const : ["guest-selections", selectionsEndpoint] as const;
}
