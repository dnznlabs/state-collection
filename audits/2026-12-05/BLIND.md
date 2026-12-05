# What the legs read

The legs ran in a separate tree, not in this repository. The provenance block in `AUDIT.md`
names that tree's commit. This file ties it to the reviewed source.

- reviewed commit (this repository): `9238a8458917954d7882823bf582540a0a57b4fd`
- blind tree commit: `e5217a4c35a8665107ed87447852dbdac1e912df`
- built by `scripts/audit-blind.sh` with `git show 9238a8458917:<path>` for every file below, so no
  uncommitted byte of the project is in it. `lib/` is copied from the checkout, each
  dependency without its own `.git`, and holds no project file; nothing in the tree is a link.
- every model ran under `scripts/audit-sandbox.sh` (bubblewrap 0.12.0): this tree read-write; the skill,
  the CLIs, `/usr`, `/etc` and `/nix` read-only; an empty home holding only credentials; and an
  environment cleared to `PATH`, `HOME` and the locale. Nothing else of the machine was mounted,
  which the probe asserted from inside before the run.

sha256 of every scoped file, `LC_ALL=C` sorted, read from the reviewed commit:

```
83e0c063157a37d9c9147e8de59e6898448972039abf7fa64a9b6e21a28f10ee  scripts/forge/Chunks.s.sol
cddfe868ce07040378cd97c6e1d553001817b2b97f63a8cb0d8d496391fbef97  scripts/forge/Deploy.s.sol
b9cbf9b7c9e48452f8847e304c8548ce512cd479555b98d1552caba80dd7955b  scripts/forge/DeployApp.s.sol
8fb4848822e5f0b164074536d8b3620f6c8f977fd77ea125371fb34240bfe795  src/App.sol
f3c90d189ebc49b003199e14bb423a5e19eb1b77c8295ef2ee688e597944af10  src/State.sol
0984b408e586220f3c1ce6775149f3b2531b3d42b87e04d75f080b2f95e53756  src/WardRenderer.sol
df555e4afa125fa0e5237d8ad9d47881fb5f7e1389e91d78052f5a6076b4cc92  src/interfaces/IWardRenderer.sol
d470f63c2504edb74b4a285dff03407ffa8ec8cde917ca7bb92c5c35d400231d  src/lib/Design.sol
843f11f3cba16196a4fd4c2fc66a72d365e2225dfde3070f445fef08474bbec9  src/lib/Hand.sol
7ad05ff4250397f46012b72037facd554e05ce117803a9cd24796103c0ab1697  src/lib/Num.sol
4b6d90f4a417c0bb92ad4ab15ef02f73a0464f0133e66def91a71a00fba2aaaf  src/lib/Palette.sol
```

The same list, read from the files in the blind tree:

```
83e0c063157a37d9c9147e8de59e6898448972039abf7fa64a9b6e21a28f10ee  scripts/forge/Chunks.s.sol
cddfe868ce07040378cd97c6e1d553001817b2b97f63a8cb0d8d496391fbef97  scripts/forge/Deploy.s.sol
b9cbf9b7c9e48452f8847e304c8548ce512cd479555b98d1552caba80dd7955b  scripts/forge/DeployApp.s.sol
8fb4848822e5f0b164074536d8b3620f6c8f977fd77ea125371fb34240bfe795  src/App.sol
f3c90d189ebc49b003199e14bb423a5e19eb1b77c8295ef2ee688e597944af10  src/State.sol
0984b408e586220f3c1ce6775149f3b2531b3d42b87e04d75f080b2f95e53756  src/WardRenderer.sol
df555e4afa125fa0e5237d8ad9d47881fb5f7e1389e91d78052f5a6076b4cc92  src/interfaces/IWardRenderer.sol
d470f63c2504edb74b4a285dff03407ffa8ec8cde917ca7bb92c5c35d400231d  src/lib/Design.sol
843f11f3cba16196a4fd4c2fc66a72d365e2225dfde3070f445fef08474bbec9  src/lib/Hand.sol
7ad05ff4250397f46012b72037facd554e05ce117803a9cd24796103c0ab1697  src/lib/Num.sol
4b6d90f4a417c0bb92ad4ab15ef02f73a0464f0133e66def91a71a00fba2aaaf  src/lib/Palette.sol
```

Every file in the blind tree before the run (`git ls-files`), with the copied
dependencies under `lib/` counted rather than listed:

```
.gitignore
audits/SCOPE
audits/SKILL_PIN
audits/prompts/leg.md
audits/prompts/rollup.md
foundry.toml
scripts/audit.sh
scripts/forge/Chunks.s.sol
scripts/forge/Deploy.s.sol
scripts/forge/DeployApp.s.sol
src/App.sol
src/State.sol
src/WardRenderer.sol
src/interfaces/IWardRenderer.sol
src/lib/Design.sol
src/lib/Hand.sol
src/lib/Num.sol
src/lib/Palette.sol
lib/  (472 files, 9.8M)
```
