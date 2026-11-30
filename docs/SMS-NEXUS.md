# SMS NEXUS — Phase 1
## Setup (maintainer only)
These are uncompiled GitHub Agentic Workflows source definitions, not active agents. Install GitHub CLI and the gh-aw extension on a trusted development machine. Use a test repository or staging copy first. Do not merge until all definitions compile and security settings are reviewed.

```bash
gh auth login
gh extension install github/gh-aw
git fetch origin
git switch --track origin/feature/sms-nexus-phase1
gh aw compile
git status
```

Follow the official engine authentication instructions at https://github.github.com/gh-aw/ and configure the required Copilot credential as an Actions secret, never in source. Review generated .lock.yml files and permissions; commit only reviewed generated workflows. Confirm compiler-supported configuration and correct base branch before any agent is enabled. Slash commands are intended for maintainers with write access. Do not put student data into any issue or comment. Production deployment is not part of Phase 1 testing.

## Demo
Use synthetic data in a test repository. Create an issue for a small deterministic date/format helper bug. Comment /nexus-plan. After reviewing the plan, use /nexus-fix. Review any draft pull request and CI results, then use /nexus-qa and /nexus-security on the PR. Never merge a patch unless a human reviews it and independent CI passes. Do not use these agents for production data, database changes, authorization changes, or deployment.

## Command center
The downloadable prototype is separate from StudentMonitor. It can read public workflow runs via GitHub REST API without credentials. It does not dispatch agents or merge changes. Private repository support, GitHub App webhooks, durable audit history and orchestration are later phases.

## Status
Four source definitions committed; compiler and live agent execution not verified. Existing archive passed 82 tests and source check locally. Live database and Vite production build not verified.
