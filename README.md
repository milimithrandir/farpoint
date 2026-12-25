<p align="center">
  <img src="./apps/web/public/farpoint.svg" width="72" alt="" />
</p>

<h1 align="center">Farpoint</h1>
<p align="center"><strong>One conversation for the whole project. An agent that can change its mind.</strong></p>

**Unofficial open-source fork of [T3 Code](https://github.com/pingdotgg/t3code).** Farpoint is independent of T3 Tools, Inc. It has no affiliation, endorsement or maintenance from T3 Tools.

Farpoint is for projects that last longer than a single coding session. Ask a question, give the agent work, or change your mind in the same conversation. The coordinator can delegate substantial tasks in the background. Results stay folded until you want the details. Approvals, failures and Stop stay within reach.

## When “keep going” is the wrong advice

Suppose you ask your agent to improve a benchmark score. It keeps adding features, but rerunning the same code changes the score more than any of the features do. A useful intervention might look like this:

> **Meta Review** · The benchmark can't tell whether the last three changes helped. I'll check how reliably it ranks known solutions using the results we already have.

Farpoint can change a tactic within the original goal and permissions. If the goal itself needs replacing, the coordinator should ask. You can redirect it at any time.

## Mac desktop app

Farpoint uses T3 Code’s Electron desktop shell. The app launches its own local server and opens directly to your projects. It uses its own macOS profile and stores project data in `~/.farpoint`. You can keep T3 Code installed alongside it. Sign in to the Codex or Claude Code CLI before starting your first project.

### Build on Apple silicon

Install Node.js 26 (the repository pins 26.15.1), Git, Apple command line tools, Rust and Cargo. From a terminal, run

```sh
git clone https://github.com/milimithrandir/farpoint.git
cd farpoint
npx --yes pnpm@12.26.0 install --frozen-lockfile
FARPOINT_SKIP_APPLE_SPEECH=true npx --yes pnpm@12.26.0 run dist:desktop:artifact \
  --platform mac --arch arm64 --target dir --output-dir release/farpoint-mac
open release/farpoint-mac/mac-arm64/Farpoint.app
```

Drag **Farpoint.app** into Applications to keep it. This local build is ad hoc signed, has no automatic updates and skips Apple’s on-device dictation helper. Omit `FARPOINT_SKIP_APPLE_SPEECH` with a compatible macOS 26 SDK to build the helper.

Choose **New project** and start with a folder or a blank conversation. Usage telemetry is off. Your provider CLIs still use their own accounts and settings.

For browser-based development, quit the desktop app before running `npm run farpoint` with the same data directory. Keep the printed local sign-in URL private.

| Setting                | Default       | Purpose                                           |
| ---------------------- | ------------- | ------------------------------------------------- |
| `FARPOINT_HOME`        | `~/.farpoint` | Separate app state                                |
| `FARPOINT_PORT_OFFSET` | `191`         | Shift development ports                           |
| `FARPOINT_META`        | on            | Set to `off` before launch to disable Meta Review |

### Use your projects in T3 Code on your phone

Farpoint runs as a separate T3 environment. Your phone can open and reply to the same conversations while Farpoint runs on your Mac. Keep the Mac awake. Unsent drafts stay on the device where you wrote them.

1. For a source build, copy the public settings from `.env.example` to `.env` before building. Keep any existing local settings.
2. Open **Settings → Sharing & access** in Farpoint. Sign in to the T3 Connect account you use on your phone. Turn on **T3 Connect** for this Mac.
3. In T3 Code on your phone or desktop, open **Settings → Environments** and select the Farpoint environment. If both hosts have the same name, run `~/.farpoint/bin/t3 environment name Farpoint` on your Mac.

Connected devices can control projects with their existing permissions. Enable **Require approval for new devices** to check each new connection. See [remote access](docs/user/remote-access.md) for private network pairing and how to revoke access.

## Project controls

- **Full access** is the default for new chats. Agents can run commands and edit files without asking first. For less access, change **Default permissions** in Settings or choose a mode for one chat. Project overrides and managed limits still apply.
- **Capacity** in an open project’s header lets you queue one prompt per line. Defaults are three starts, a 30-minute window and a 25% reserve. Farpoint checks the provider’s reported limits before each start. A running turn may exceed those thresholds. Keep the project open. Switching away cancels future starts.
- **Agents** shows who delegated each task, where work overlapped and who needs input now. Move the time marker to see which tasks were active together.
- **Voice Commander** in the sidebar accepts typed commands or configured dictation. Try “What needs me?”, “Read two” or “Tell two to check the tests”. Review the destination and confirm before sending a message or stopping a run. You can have the Mac read a response aloud.

## How steering works

1. **Review every ten turns.** Farpoint checks at the start of eligible project turns 11, 21, 31 and so on in the current context. A turn is a project run, which can include many tool calls. Send **Meta review** on its own for an earlier check.
2. **Separate the goal from the strategy.** Meta Review names the outcome you want, the approach in use and the assumption connecting them. It checks that assumption against reported results. If the work is on track, the review ends quietly.
3. **Confirm a proposed change.** A proposal must cite the project record. Meta-Meta Review sees the assessment and answers only whether it agrees. A confirmed proposal appears in the conversation and guides the coordinator within your existing permissions. Replacing the goal requires your input.

Checks run at turn boundaries. They cannot interrupt a tool in progress. Each review can use **one or two additional model calls** and delay turn startup by up to 90 seconds. Calls and delegated work use your provider allowance and may incur charges. Meta Review currently targets Codex and Claude Code. The Codex review runs read-only and can still read files. Claude review tools are disabled.

The server checks whether to pass on a recommendation. The coordinator decides how to execute it using its existing permissions. This is experimental guidance, with no independent spending cap or guarantee against a shared reasoning mistake. See [Meta Review internals and evidence](docs/farpoint-meta-review.md).

## Development

```sh
npx --no-install vp test run apps/server/src/orchestration-v2/Farpoint.test.ts
```

The [review policy](apps/server/src/orchestration-v2/Farpoint.ts), [coordinator instructions](packages/provider-core/src/server/orchestrationInstructions.ts) and [web conversation](apps/web/src/components/chat) are the main Farpoint changes. The Mac app is currently built from source. There are no notarized downloads or mobile releases. Some inherited settings and technical names still refer to upstream.

[MIT license](LICENSE) · [Upstream trademark policy](TRADEMARK.md)
