# cfbridge

[English](./README.md) | [中文](./README.zh.md)

[![npm](https://img.shields.io/npm/v/@wenaixi%2Fcfbridge?label=npm)](https://www.npmjs.com/package/@wenaixi/cfbridge)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![DSH](https://img.shields.io/badge/DSH-0.2.3--alpha.4-7c3aed)](https://github.com/deepseek-ai/deepseek-harness)
[![Node](https://img.shields.io/badge/node-%3E%3D22-5FA04E)](https://nodejs.org)
[![pnpm](https://img.shields.io/badge/pnpm-%3E%3D11-F69220)](https://pnpm.io)

<img src="./icon.png" alt="@wenaixi/cfbridge" width="128" height="128">

A DeepSeek Harness (DSH) global bundle bridging Cloudflare's official Code Mode MCP (`docs` / `search` / `execute`) and 14 on-demand agent skills into all sessions. Mounting it to the `web` profile enables Cloudflare MCP tools across all conversations, paired with local project Wrangler CLI passthrough. Built with TypeScript, published as `lib/cfbridge.js`, distributed natively via `dsh.bundle`.

---

## Install

**Prerequisites**: A runnable DSH installation (`dsh --profile <profile>`); Node and pnpm engines listed in the badges above; a Cloudflare API token — recommended: Account token (`cfat_` with `Account Resources: Read`) or Zone token (`cfut_` for DNS operations).

### Step 1: Provide API Token
Add your token to your private environment file (git-ignored, never commit real credentials):

```dotenv
# %USERPROFILE%\.dsh\.env
CLOUDFLARE_API_TOKEN=your_token_here
```

### Step 2: Install Bundle
Choose one of the installation methods below:

```powershell
# Method A - npm (Recommended)
dsh plugin --profile <profile> add @wenaixi/cfbridge

# Method B - GitHub direct install
dsh plugin --profile <profile> add github:Wenaixi/dsh-cfbridge

# Method C - Local clone & build
git clone https://github.com/Wenaixi/dsh-cfbridge.git; cd dsh-cfbridge
npm install
npm run install:bundle            # Installs to web profile by default; use -- --profile <name> for others
```

Pin a version by appending `@<version>` or `#v<version>` (check `npm view @wenaixi/cfbridge version`).

### Step 3: Restart & Verify
Restart DSH (`dsh --profile <profile>`). New sessions automatically acquire `mcp__cloudflare__docs/search/execute` tools and the `cfbridge` skill.
Verify configuration with:

```powershell
dsh --profile <profile> --dump-config | Select-String "cfbridge"
```

---

## What it is

```text
DSH Bundle (Globally mounted, on-demand activation)
  └─ Installed to web profile (default), auto-mounted across all sessions
       ├─ mcp__cloudflare__docs     ← Semantic documentation search
       ├─ mcp__cloudflare__search   ← OpenAPI endpoint & schema lookup
       ├─ mcp__cloudflare__execute  ← Execution in official isolated sandbox
       ├─ cfbridge SkillProvider    ← 14 skills discovered on demand
       ├─ cfbridge Skill            ← Thin bridge: search-then-execute & approval rules
       ├─ 13 vendored Skills        ← Official Cloudflare skills available offline
       └─ npm run wrangler ...      ← Pinned project Wrangler CLI passthrough
```

- **Two-Stage Progressive Disclosure**: During `list()`, only skill index metadata (`name/description/whenToUse`, ~120–180 tokens/skill, ~1.7–2.5k tokens total) is indexed. Full skill bodies are loaded strictly on demand during `get()` (e.g., `wrangler` ~4.5k tokens), eliminating context window waste.
- **Same-Name Precedence**: The official DSH registry arbitrates same-name collisions by ascending `rank`. This bundle defaults to **`rank: 0`**, having absolute first-priority precedence over project (100/200), custom (300), user (400/500), and system (600) layers.

---

## Operating Modes (`loadMode`)

cfbridge supports two operating modes, togglable via the plugin settings UI or config:

| Mode | Value | Scope & Isolation Boundary |
|---|---|---|
| **Cloudflare Mode** (Default) | `preset` | Dynamically registers dedicated `Cloudflare 模式` agent preset and injects `CFBRIDGE_SYSTEM_INSTRUCTIONS` operational guidelines. Non-cfbridge sessions are isolated from Cloudflare tools via dual-layer defense (`tools.restrict` + `agentCtx.tools.guard`). |
| **Global Mode** | `global` | Cloudflare MCP tools and all 14 skills are globally available in all conversations. |

---

## Settings & Management Console (Web GUI)

In DSH Web UI → **Plugins** → **Cloudflare Bridge** → **Configure**, the console provides:
- **Operating Mode**: a single-row segmented control switching between **Cloudflare Mode (Recommended)** and **Global Mode**, with the selected mode's description shown below;
- **MCP Master Switch**: one-click toggle for Cloudflare Code Mode MCP tools (`docs` / `search` / `execute`);
- **Unified Skill Toggles**: one switch per skill, with category tags (`Core`, `Platform`, `CLI`, `AI / Agents`, `Storage`, `Zero Trust`, etc.) and short summaries, plus a state dot at the row end;
- **Instant Search & Batch Controls**: live keyword filter, plus one-click **Enable All** / **Disable All**;
- **Usage Notes**: a collapsed disclosure row, expandable when needed.

---

## Skills

| Skill | Category | Description | Primary Triggers |
|---|---|---|---|
| `cfbridge` | Core Bridge | Cloudflare Code Mode MCP bridge, workflow & safety approvals | "use cfbridge", "Cloudflare API", "manage Cloudflare" |
| `cloudflare` | Platform | Workers, Pages, KV, D1, R2, Vectorize, Zero Trust, Pulumi/Terraform | Architecture decisions, platform overview |
| `wrangler` | CLI | Workers & Developer Platform CLI command reference | wrangler commands, configuration, deployments |
| `agents-sdk` | AI / Agents | Statefual agents, Durable Objects, WebSockets, Workflows | Agents SDK, state management, autonomous workflows |
| `durable-objects` | Storage / RPC | Stateful coordination, SQLite storage, WebSockets, alarms | Durable Objects, chat rooms, multiplayer games |
| `cloudflare-one` | Zero Trust | Access, Gateway, WARP, Tunnel, DLP, CASB, posture | Zero Trust, SASE, secure access |
| `cloudflare-one-migrations` | Migration | Migrating from Zscaler, Palo Alto, legacy VPN to Cloudflare One | SASE migration, policy mapping |
| `cloudflare-email-service` | Email | Email Sending & Routing, SPF/DKIM/DMARC setup | Email routing, transactional email sending |
| `sandbox-stable` | Containers | Cloudflare Sandbox stable container execution & commands | Sandbox containers, filesystem operations |
| `sandbox-next` | Containers | Cloudflare Sandbox preview SDK features & async execution | Sandbox preview, AI runners, mounts |
| `sandbox-migrate-to-next` | Migration | Upgrading from Sandbox stable to preview SDK | Code migration, package contract updates |
| `turnstile-spin` | Security | Turnstile CAPTCHA-free smart verification & server verify | Form verification, bot protection |
| `web-perf` | Performance | Chrome DevTools MCP analysis, Core Web Vitals optimization | Web performance audit, LCP/INP/CLS tuning |
| `workers-best-practices` | Standards | Production Workers review & anti-pattern checks | Pre-deployment review, streaming checks |

Standalone installation outside DSH is also supported:

```bash
# Claude Code
/plugin marketplace add cloudflare/skills -> /plugin install cloudflare@cloudflare

# Cursor
Settings -> Rules -> Add Rule -> Remote Rule (Github) -> cloudflare/skills

# Any Agent with skills CLI
npx skills add https://github.com/cloudflare/skills
```

---

## Skill Switches & UI Control

Open DSH -> **Plugins** -> **Cloudflare Bridge** card -> **Configure**:

- **Operating Mode**: Toggle between Global Mode and Cloudflare Mode at the top.
- **Unified Skill Switches**: Each skill features a single unified toggle: disabled skills are completely omitted from catalog discovery for both model and user.
- **Deep Controller Architecture (`PanelController`)**:
  - Toggles are powered by an in-memory domain controller (`PanelController`).
  - **Synchronous Mutex Guard**: An in-memory synchronous lock (`_busy`) physically eliminates React asynchronous microtask race conditions, preventing revision optimism lock conflicts caused by rapid double-clicks.
  - **Clean 1-Op Atomic Batch**: Flattens skill toggles into a single atomic 1-op `form.mutate` submission (only mutating `disabledSkills`) with zero legacy baggage.

---

## Configuration (`Config Schema`)

cfbridge exports a standard Schemastery Schema, customizable in your profile's `cordis.patch.yml`:

| Field | Type | Default | Description |
|---|---|---|---|
| `providerName` | string | `'cfbridge'` | Provider identifier (reserved name `'runtime'` is banned) |
| `skillDir` | string | Bundled path | Absolute or relative path to skills directory |
| `rank` | number | `0` | Sorting weight (lower number = higher priority; 0 is highest) |
| `cache` | boolean | `true` | Enable in-memory mtime cache for skill metadata |
| `watchSkills` | boolean | `false` | Watch skill markdown files for live HMR reload in development |
| `loadMode` | string | `'preset'` | Run mode: `'preset'` (default) or `'global'` |
| `mcpEnabled` | boolean | `true` | Enable Cloudflare MCP tools (docs / search / execute) |
| `disabledSkills` | string[] | `[]` | Fully disabled skills (both model and human toggles off) |
| `availableSkills` | string[] | `[]` | Skill catalog snapshot written back by plugin for UI display |

Example configuration overlay:

```yaml
- insert:
    - id: cfbridge
      name: '@wenaixi/cfbridge'
      config:
        loadMode: preset
        rank: 0
        cache: true
        watchSkills: false
        modelHiddenSkills:
          - wrangler
```

---

## Configuration Stability & Auto-Healing

cfbridge features an integrated self-healing engine to recover corrupted or malformed configuration files:

- **Two-Stage Resilient Parser**: Recovers active settings from truncated YAML (e.g. power-cut interruptions) and syntax-shattered files via heuristic line-scanning.
- **Automatic Backup**: Forces a timestamped `.bak.<timestamp>` backup before modifying files on disk.
- **Clean Regeneration**: Regenerates compliant 2-line patch YAML retaining secure dynamic `!!js` token templates.
- **One-Click CLI Tool**:
  ```powershell
  node scripts/repair-config.js                       # Diagnose & heal root cordis.patch.yml
  node scripts/repair-config.js --file <path>         # Heal specified config file
  node scripts/repair-config.js --profile <profile>         # Heal web profile configuration
  node scripts/repair-config.js --dry-run             # Dry-run inspection without modifying files
  ```

---

## Default Workflow: search -> execute

Always adhere to the "search before execute" principle:

```javascript
// 1. Search: Look up Worker script endpoints from OpenAPI schema
async () => Object.entries(spec.paths)
  .filter(([path, item]) => path.includes('workers/scripts') && item.get)
  .slice(0, 10)
  .map(([path, item]) => ({ path, params: Object.keys(item.get.parameters || {}) }))

// 2. Execute: Perform real API call after confirmation
async () => cloudflare.request({
  method: 'GET',
  path: `/accounts/${accountId}/workers/scripts`,
})
```

---

## Verification & Quality Gates

Run the comprehensive validation suite:

```powershell
npm test               # Canonical quality gate: build, typechecks, provider, healer, panel, controller headless tests & security checks
npm run check          # Security audit & repository checks
npm run validate:bundle -- --strict-router  # Bundle structure & metadata validation
npm run test:wrangler  # Wrangler CLI read-only contract verification
npm run dump:config    # Inspect active profile composition layer
```

---

## Performance Notes

`loadMode` / `mcpEnabled` / `disabledSkills` are volatile settings read through
`settings.describe()`. That call re-parses the entire profile configuration tree
(every bundle's `package.json` and `cordis.patch.yml`, with YAML composition and
plugin-compatibility evaluation) — measured at several hundred milliseconds on a
55k-file profile.

These getters sit on two hot paths: `installToolGuard` (every tool invocation) and
`systemPrompt.section` (every prompt build). Calling `describe()` per read left the
host pinned at ~100% of one CPU core and blocked all HTTP requests for over 20
minutes after startup.

Since the performance fix, the three getters share a 2-second TTL snapshot: a single
`describe()` fills all volatile fields, and every getter within the window reads
from memory. Measured result: CPU down to 3–4%, HTTP response from a 20-second
timeout to 2–121 ms.

A pure event-driven cache would not work here: `dsh-settings` only emits
`settings/document-updated` from inside `describe()` — the `update` / `write` paths
do not emit. Without a TTL, a panel change would never invalidate the cache.
`invalidateVolatileCache()` still runs on the event to shorten the normal path,
while the TTL guarantees a refresh within at most 2 seconds.

### Tool-guard echo filter

`syncAgentRestriction` applies `tools.restrict()` and `tools.guard()` whenever the
host emits `tools/change`. The host registers an effect layer and broadcasts
`tools/change` for each of those calls, producing a self-exciting loop:

```
tools/change -> sync -> restrict -> tools/change -> ...
```

Opening the web UI (which creates an agent) reproduced this with a **7,319-frame**
call stack, ~107% CPU, and memory growing from 376 MB to 3,025 MB in three
minutes, leaving HTTP requests unresponsive.

The fix counts in-flight `restrict`/`guard` calls in `selfEmitted` and drops a
`tools/change` event while that count is non-zero — it is our own echo. Genuine
external changes (a late MCP client coming online, plugins loading) arrive with
the counter at 0 and are still handled synchronously, so the security contract
"tool set changed ⇒ re-restrict immediately" is preserved.

After the fix: CPU settles at 1.6–3.8%, memory holds at 415 MB, responses in
1–3 ms.

---

## Management & Removal

```powershell
# Enable
dsh plugin --profile <profile> add @wenaixi/cfbridge

# Disable / Uninstall
dsh plugin --profile <profile> remove @wenaixi/cfbridge
# or: npm run uninstall:bundle -- --profile <profile>
```

---

## License

MIT License. See [LICENSE](./LICENSE) for details.
