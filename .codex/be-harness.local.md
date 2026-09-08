---
preset: node
language: ko

buildCommand: "npm run build"
testCommand: "cd server && go test ./..."
lintCommand: "npm run lint"
typeCheckCommand: "npm run typecheck"
makeTestCommand: ""

runServerCommand: "npm run dev"
serverUrl: "http://localhost:3000"
e2eEnabled: true
apiDocsPath: ""
e2eLockDir: ""
reportDir: ""

sourceDirs: ["app/", "components/", "lib/", "server/internal/"]
testDirs: ["tests/", "server/internal/"]

mainBranch: main
featureBranchPrefix: feat/
hotfixBranchPrefix: hotfix/
commitPrefixes: [Add, Fix, Del, Refactor, Doc, Test, Chore, WIP]
commitCoAuthor: ""

projectConventions: ["CLAUDE.md", "AGENTS.md"]
feedbackUpstreamRepo: ""

# topologyModels는 생략하여 플러그인의 기본 배정을 사용한다.
---

# Project Notes

기존 `.claude/fe-harness.local.md`의 검증된 명령과 경로를 사용한다.
프로젝트 구조와 개발 환경은 `README.md` 및 해당 FE profile을 참조한다.

- Next.js static export + Go REST API 프로젝트다.
- `npm run e2e`는 production export 후 Go 정적 미리보기에서 Playwright를 실행한다.
- PostgreSQL 통합 테스트는 테스트 전용 `TEST_DATABASE_URL`과 CREATE DATABASE 권한이 필요하다.
- Next.js API 변경 전 설치된 `node_modules/next/dist/docs/`를 읽는다.
