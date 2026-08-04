# @crafter/neon-cli - Agent Guide

`@crafter/neon-cli` is an agent-friendly, read-only CLI for [Neon](https://neon.tech) Postgres, focused on the questions the dashboard and the official `neonctl` do not answer well: per-project consumption (compute, storage, written bytes, egress), current billing-period running totals, and invoice verification against the consumption API. It also lists projects, branches, and organizations. Every command emits JSON automatically when piped, so agents get machine-readable output with no extra flags. Reach for it to answer "where is my Neon money going", to audit an invoice, or to enumerate projects/branches for automation.

## Install

```bash
# Run without installing
npx @crafter/neon-cli --help
bunx @crafter/neon-cli --help

# Or install globally (installs the `neon` binary)
npm install -g @crafter/neon-cli
```

The published name is `@crafter/neon-cli` (scoped); the installed binary is `neon`. Requires Node with a Neon API key (`neon auth login` or `NEON_API_KEY`).

## Commands

Global options: `--json` (force JSON; auto-on when stdout is piped), `-q, --quiet` (no spinners), `--org <id>` (default organization).

| Command | Description |
|---------|-------------|
| `neon auth login [--api-key <key>]` | Save your Neon API key (from console.neon.tech/app/settings/api-keys). Reads `NEON_API_KEY` if no flag |
| `neon auth logout` | Forget the saved API key |
| `neon auth status` | Show whether an API key is configured |
| `neon auth whoami` | Show the user the current API key belongs to |
| `neon projects` (alias `project`) `[--org <id>]` | List Neon projects |
| `neon project-show <id>` | One project's details and current-period totals |
| `neon branches` (alias `branch`) `[--project <id>] [--org <id>] [--non-default-only]` | List branches across one or all projects |
| `neon orgs` (alias `org`) | List organizations you belong to |
| `neon usage [flags]` | Consumption per project over a time window |
| `neon billing [--org <id>] [--sort transfer\|written\|storage\|name]` | Current billing-period running totals across all projects |
| `neon invoice [flags]` | Verify a Neon invoice against the consumption API |

`neon usage` flags:

| Flag | Description |
|------|-------------|
| `--from <iso>` / `--to <iso>` | Window bounds (default: start of current month UTC -> now) |
| `--last <duration>` | e.g. `24h`, `7d`, `4w`, `3mo` (overridden by `--from`) |
| `--granularity <g>` | `hourly` (last 168h), `daily` (last 60d), `monthly` (last year); default `daily` |
| `--metrics <list>` | Comma-separated v2 metrics; default `compute_unit_seconds,root_branch_bytes_month,child_branch_bytes_month,public_network_transfer_bytes` |
| `--project <id>` | Only this project, with a per-bucket chart |
| `--org <id>` | Scope to an organization |
| `--limit <n>` | Top N projects by compute (default 20) |

`neon invoice` flags: `--month <YYYY-MM>` (default: previous full month UTC), `--plan free|launch|scale|business` (default `launch`), `--org <id>`, `--expected <path>` (JSON file of expected line items), `--expected-total <usd>`, `--by-project`.

## Usage patterns

1. Authenticate once, then list projects as JSON:
   ```bash
   NEON_API_KEY=neon_api_... neon auth login
   neon projects --json
   ```
2. Per-project consumption for the last 24 hours:
   ```bash
   neon usage --granularity hourly --last 24h --json
   ```
3. Current billing-period totals sorted by egress:
   ```bash
   neon billing --sort transfer --json
   ```
4. Verify last month's invoice against a known total:
   ```bash
   neon invoice --month 2026-06 --plan launch --expected-total 38.38 --by-project
   ```

## Decision guide

| Task | Use |
|------|-----|
| Which project is burning compute/money right now | `neon usage --last 24h` or `neon billing` |
| Drill into one project's usage over time | `neon usage --project <id> --granularity hourly` |
| Reconcile an invoice line by line | `neon invoice --month YYYY-MM [--expected file.json]` |
| Enumerate projects / branches / orgs for scripts | `neon projects --json`, `neon branches --json`, `neon orgs --json` |
| Check auth before running anything | `neon auth status`, `neon auth whoami` |
| Create/delete branches, endpoints, databases | Not this tool (read-only); use the official `neonctl` |

## Common mistakes

- Wrong: `npm install neon-cli` or `npm install neon`. Correct: `npm install -g @crafter/neon-cli` (the binary it installs is named `neon`).
- Wrong: expecting resource management. This CLI is deliberately read-only (usage, billing, listing); branch/endpoint creation belongs to the official `neonctl`.
- Wrong: calling commands with no credentials. Correct: run `neon auth login` first or export `NEON_API_KEY`; otherwise commands fail with "no api key".
- Wrong: `--from` together with `--last` expecting both to apply. `--from` overrides `--last`.
- Wrong: `--granularity hourly` over a month. Hourly is limited to the last 168h, daily to the last 60d, monthly to the last year.
- Note: piping already switches output to JSON; `--json` just makes it explicit.
