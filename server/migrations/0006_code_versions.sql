-- 공유 코드별 접근 가능 버전. NULL 이면 공개된 모든 버전(이후 추가되는 버전 포함),
-- 배열이면 나열된 버전만 — 'primary' 는 프로젝트 폴더(기본 버전), 나머지는 project_versions.id.
ALTER TABLE share_codes ADD COLUMN version_ids text[];
