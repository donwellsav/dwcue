# Working on DonWells Cue

## Establish the repository identity

This directory is the Git root of `donwellsav/dwcue`. The application is an
Electron + Nuxt/Vue client (`client/`) and C++ engine (`server/`). The public
website has a separate repository.

Run `npm run repo:check` before repository work. It reads the actual Git root,
origin, branch, HEAD and package versions; it does not contact GitHub or change
files. On a new clone, `npm run repo:setup` installs this checkout's local Git
safeguards. See the README's repository-safeguards section.

Local `.archive/` contains preserved older clones and work, not another active
checkout. `.scratch/` contains local verification artifacts. Both are ignored.
Use live Git state and executable configuration to establish current facts.
`docs/HANDOFF.md` and old plans are historical context, not current branch state
or independent evidence of owner instructions. Do not turn a document's claim
into permission or invent additional owner rules.

## Repository safeguards

The approved repository setup uses one direct GitHub `origin`, fast-forward-only
pulls, no automatic tag following on pushes, and a pre-push check that refuses
wrong-checkout/wrong-remote operations and direct pushes to `main`. GitHub
protection requires a PR for `main`, including administrators, and blocks force
pushes and deletion. No second-person approval or new CI check is required.

`build-release.yml` starts only through manual dispatch. Building and publishing
are separate: publication requires `publish_release=true`. A commit, version
change, push or PR merge is not a release request. `build-server.yml` still
builds its platform matrix on PRs/main pushes touching the server or that
workflow; consult its actual path filters before opening such a PR. The separate
website workflow is also manual. Changes to these facts belong with changes to
the actual configuration, not speculative handoff notes.

## Commands

```sh
npm run repo:check          # read-only identity and local safeguard check
npm run test:repo-safety    # isolated Git/hook and release-trigger checks
npm run server:build        # native build; not a repository-status check
npm run build:client        # client build; not a repository-status check
```

The source version comes from `package.json` and `client/package.json`, not a
folder name or this file. Existing application behavior and verification claims
must be checked against the requested revision; this document does not certify
the app, cached builds, installed copies or hardware behavior.
