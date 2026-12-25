# Working on Padux

Padux is an iPad web app that runs ARM64 Linux in a Web Worker. Users can install Debian and Alpine
side by side, with separate disks and resource settings. Only one guest runs at a time.

## Pull requests

**Every pull request must have an English title and an English body.** This applies to drafts and
updates, including summaries, test results, and known limitations. Explain what changed, why it
matters, and how you verified it. After creating or editing a PR, read back the title and body
on GitHub and check that both are in English.

## Releases and GitHub Actions

- Attach both `padux-macos.zip` and `padux-linux.tar.gz` to each published GitHub Release. Both
  archives must contain the executable `padux/install.sh`, source and npm lockfile. The host builds
  the app with Node.js and npm and keeps its signing key and relay password locally.
- Keep [verification and packaging](.github/workflows/check.yml) read-only. Test the extracted
  ZIP on macOS and the tarball on Linux. Require verification and both installer checks to pass
  before attaching either file to a release.
- Only the release upload job gets `contents: write`. Pushes, pull requests and manual checks
  must never publish a release or change its assets. See the [release procedure](docs/development.md#github-releases).

## Where to work

- `src/App.tsx` and `src/ui/` handle installation, settings, terminals, and window layout.
- `src/guest/` handles Linux boot and shutdown, files, resource usage, and development tools.
- `src/core/` manages persistent state, disk access, authentication, and signed updates.
- `src/main.tsx`, `src/sw.ts`, and `public/_headers` control first launch and offline startup.
- `relay/` handles login, sessions and the [private Wisp relay](docs/relay.md).
- `scripts/` contains asset pins, build signing, and deployment staging.

## Development and verification

Run commands from the repository root. CI uses Node.js 26 and npm.

| Task                                                     | Command                                                                            |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Install dependencies from the lockfile                   | `npm ci`                                                                           |
| Build and serve the PWA locally                          | `npm run dev`                                                                      |
| Check TypeScript                                         | `npm run typecheck`                                                                |
| Run Node tests, including both Linux guests              | `npm test`                                                                         |
| Install browsers for the first Playwright run            | `npx playwright install chromium --only-shell` and `npx playwright install webkit` |
| Run Node tests, type checking, builds, and browser tests | `npm run check`                                                                    |

Choose checks that exercise the change. For bug fixes, reproduce the failure, add a regression
test where practical, and rerun the affected checks. For documentation changes, verify links and
commands. See [development and deployment](docs/development.md) for optional live network tests.

For changes to installation, storage, or updates, test a fresh install and an existing disk.
Verify offline restart and file persistence. Use a fresh browser profile for first-launch tests.
Report browser, simulator, and physical iPad results separately.

## Behavior to preserve

- Register the service worker before enabling cross-origin isolation on Safari's first visit.
- Keep imported iPad files read-only. Write to working copies. Never silently replace a missing
  or damaged disk with an empty one.
- Keep offline boot independent of authentication and the relay.
- Verify signatures and asset hashes. Trial-boot each installed distribution before switching
  releases. Preserve the previous working disks for recovery.
- Keep signing keys, credentials, and user backups out of source control and deployment bundles.

## Documentation and versions

Keep [README.md](README.md) focused on first installation. Put technical details in [docs/](docs/).
The [design](docs/DESIGN.md) describes the original scope. Check the [user guide](docs/guide.md)
and [verification record](docs/verification.md) for current behavior and tested environments.

Record user-facing changes under **Unreleased** in [CHANGELOG.md](CHANGELOG.md). Leave the product
version unset until the project owner specifies it. `PADUX_RELEASE` is an internal build sequence.
