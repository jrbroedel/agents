# CLAUDE.md

Operating rules for Claude Code and other AI coding agents working in this repository.

## Git remote and pull requests (since 2026-12-13)

- `origin` is the homelab Forgejo instance. GitHub (`github.com/jrbroedel/agents`) is a **read-only push mirror** of it: anything pushed straight to GitHub is overwritten or pruned on the next sync, and a PR merged on GitHub breaks the mirror.
- Push work as a branch to Forgejo `origin`. The operator opens and merges the PR in the Forgejo web UI. Don't push to `main` directly.
- Don't use `gh pr` or push to GitHub for this repo. Don't open or merge PRs on GitHub.
- No cloud Claude sessions on this repo: they can't reach Forgejo. Local sessions only, until there is a supported way for cloud sessions to work with mirrored repos.
