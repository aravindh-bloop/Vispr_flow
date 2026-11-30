# Contributing

## Setup

```bash
npm ci                 # Node 20 (as in the Dockerfile and CI)
npm run dev            # server :3000 + Vite :5173
docker compose up      # the real thing, no keys needed
```

Native modules (better-sqlite3) are built for Node 20; on a newer host Node, run tests in a Node 20 container.

## Checks (CI runs all of them)

```bash
npm run lint           # ESLint (typescript-eslint strict, hooks, complexity > 15 warns)
npm run format:check   # Prettier (npm run format to fix)
npm run typecheck      # server + client
npm test               # server (Vitest) + client (Vitest + Testing Library)
npm run test:coverage  # with thresholds for decoder, bandit, learning
npm run build
npm run test:e2e        # Playwright journeys + axe, against a running app (BASE_URL, CHROMIUM_PATH)
npm audit --audit-level=high
```

Other scripts: `npm run simulate:bandit -- --severity severe`, `npm run load-test -w server`.

## Conventions

- Every environment variable is declared in `server/src/config.ts`, `.env.example` and the README table (a test enforces it).
- No `process.env`, `console.*` or non-null assertions in app code; use the logger and narrow types.
- Schema changes are a new numbered file in `server/migrations`; never edit an applied one.
- Voice rule: errors and prompts are shown, never spoken. Don't add speech for system messages.
- Tests that touch speakers must create and delete a throwaway speaker, never use real data.
- Commits: `type(scope): summary` (`feat`, `fix`, `refactor`, `chore`, `ci`, `docs`, `build`), body says *why* and what was measured.
- Never commit secrets; `.env` is git-ignored.
