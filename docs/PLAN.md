# Kestion: project plan

Status: draft, waiting for review (2026-12-11)

## Goal

**Product:** a companion app for interviews, starting with tech interviews.

**Way of working:** you write no code. The agent writes, commits and pushes. You review.

## Stack

- **Web:** React SPA (Vite, TypeScript, React Compiler), local-first with TanStack DB
- **Data, first features:** TanStack DB with QueryCollection over a simple backend. A sync engine comes later.
- **Backend:** authentication, validation of user input, later the sync engine
- **Layout:** monorepo with pnpm workspaces and Turborepo

```
apps/web         React SPA
apps/api         auth, data API, input validation
packages/shared  data schemas, used for both types and runtime validation
```

## Principle

Instructions only guide an AI. Anything that must be guaranteed is enforced where the agent can't edit it.

| Layer | Tools | Role |
|---|---|---|
| Guide | `CLAUDE.md`, skills | Helps the agent get it right |
| Check | Types, lint, tests, local hooks | Fast, deterministic feedback |
| Enforce | GitHub branch rules, CI, your approval | Can't be bypassed by the agent |

## Review gate

### Agent identity

The agent gets its own GitHub App, so it is the PR author and you are the reviewer.

- Allowed: read and write contents, pull requests and workflows; read check results
- Not allowed: administration (it can't change branch rules)

### Rules on `main`

- Changes only through pull requests
- Your approval required on every PR
- A new push cancels an earlier approval
- CI checks must pass
- No force push, no bypass for the agent

### PR size

A PR can change at most **300 lines** (added plus removed, tests included).

- Not counted: `pnpm-lock.yaml`, generated files, and files that are only moved or renamed
- Enforced by a required CI check, and run locally before the agent pushes
- Before coding a larger feature, the agent proposes how to split it into PRs that each work on their own
- Only you can grant an exception, with a label the check accepts only if you added it

### Review loop

Runs locally: an open Claude Code session watches the PR (`/steward`).

1. The agent opens a PR.
2. You approve it or request changes.
3. On a change request, the agent fixes the code **and** adds what prevents the mistake next time: a lint rule if possible, otherwise a line in `CLAUDE.md`, otherwise a skill.
4. Once you approve and checks pass, the PR is merged.

GitHub Actions could later run this loop with your laptop closed. Not now, because of the cost of API tokens.

### Later: approve only protected files

This is opt-in: you turn it on when you feel the harness is good enough. The agent never turns it on. From then on, your approval is only required for these, listed in `CODEOWNERS`:

- Dependencies: `package.json` (all of them), `pnpm-lock.yaml`, `pnpm-workspace.yaml`
- Check configs: `tsconfig*.json`, `.oxlintrc*.json`, `.oxfmtrc.json`, `vite.config.ts`, `vitest.config.ts`, `turbo.json`, `knip.json`
- The harness: `.github/`, `.claude/`, `CLAUDE.md`
- Sensitive code: authentication, database migrations

## Deterministic checks

One command, `pnpm check`, run locally and in CI. Turborepo runs it across packages and caches what hasn't changed.

| Check | Tool |
|---|---|
| Strictest types | TypeScript, with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and the other strict flags |
| Type-aware lint | oxlint with `oxlint-tsgolint` |
| No escape hatches | Lint rules against `any`, `@ts-ignore`, disable comments, skipped tests |
| No comments | Script, which also rules out `@ts-ignore` and lint-disable comments |
| Import boundaries | `web` can never import from `api` |
| Format | oxfmt |
| Tests | Vitest, later Playwright |
| Dead code and unused dependencies | Knip |
| Supply chain | pnpm minimum release age, trust and install-script restrictions; Dependabot for updates |
| Secrets | GitHub push protection, and gitleaks in CI (the repo is public) |

Hooks run lint after each edit and stop the agent from finishing while `pnpm check` fails.

## Skills

Start with zero.

- **Created** only after the agent fails at the same thing twice, and only if neither a lint rule nor a line in `CLAUDE.md` solves it
- **Evaluated** with `claude plugin eval`, comparing results with and without the skill
- **Tracked** by two Claude Code hooks: `PreToolUse` on the `Skill` tool (the agent uses a skill) and `UserPromptExpansion` (you type `/name`). Both append the skill name, who triggered it and the date to a local, uncommitted log. A report command shows use count and last use per skill.
- **Deleted** when unused, or when the model does as well without it

Unrelated global skills and tools are switched off for this project.

## Roadmap

### 1. Gate

- [x] You create the GitHub App (`kestion-bot`) and install it on the repo
- [x] The agent is set up to push and open PRs as the app
- [x] `CODEOWNERS` and a minimal CI workflow, including the PR size check
- [x] Branch rules on `main`

**Done when:** a test PR can't be merged without your approval, including by the agent.

### 2. Checks

- [x] Move to the monorepo layout (pnpm workspaces and Turborepo)
- [ ] Add every check above behind `pnpm check`

**Done when:** deliberately bad code fails each check.

### 3. Agent setup

- [ ] Short `CLAUDE.md`
- [ ] Hooks and permissions
- [ ] Sandbox that blocks access to your personal GitHub credentials

**Done when:** the agent can't finish with a failing check or act as you on GitHub. Until then, the gate relies partly on the agent behaving, because it runs on your Mac.

### 4. Skill loop

- [ ] Usage log
- [ ] Eval setup
- [ ] Monthly cleanup

**Done when:** a skill can be added with a measured score and a usage count.

### 5. First feature

**Done when:** it is merged through the whole pipeline.

## Still open

- Your code style: start from your skills repo, ideally with one project whose code you like
- Sync engine (not needed for the first features)
- Authentication solution
- Backend framework and hosting
- Schema validation library: Zod (recommended) or Valibot
