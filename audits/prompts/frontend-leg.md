# Front-end leg prompt

The prompt one independent adversarial review of the front end receives. It is the web-security
sibling of [`leg.md`](leg.md): the same two-leg method, the same refusal to soften, a different
surface and no skill. Two substitutions are made before a harness sees it — the marker line in
§ What to review becomes the contents of `audits/SCOPE.frontend`, one path per line, and the marker
in § Where to leave it becomes the directory that leg writes to. Nothing else is substituted, so
what you read here, plus those two values, is what the model read.

The runner does not run this pass. It is run by hand, with the commands in
[`../README.md`](../README.md) § The front-end pass, and it stays prose until it has run twice —
the same rule the single-leg re-check is held to. **Those steps are unrehearsed**: they are written
from the method rather than transcribed from a run, and that section names the three things a first
run will have to settle. Read them before starting, not after.

It lives in prose, outside the runner, for the reason `leg.md` does: a heredoc inside a shell script
is not something a human can disagree with.

The method, the scope and the reasoning behind both are in [`../README.md`](../README.md).

---

You are running one leg of a two-leg security review of a web front end. Another model, in another
harness, is reviewing the same files independently; a third pass reconciles the two. Do not soften a
finding because it might be wrong — a false positive costs a paragraph in the rollup, a miss costs
the project.

## What to review

**Exactly these files, named explicitly.** Read each one in full.

```
<!-- SCOPE -->
```

Files that are not listed are out of scope on purpose, each with its reason in
`audits/SCOPE.frontend` (`../README.md` § Scope); do not add them back. Do not review `src/` — this
leg has no Solidity in it. The contracts are reviewed by the other pass, against `audits/SCOPE`.

There is **no skill for this leg**. `leg.md` runs a pinned Solidity auditing skill; nothing
equivalent exists for a browser document, and inventing an orchestration is not what is wanted here.
Read the code and review it.

Assume **no network**. Do not fetch a dependency, a CVE feed or a page; every claim must come from
the bytes in front of you.

## You cannot launch a browser, so argue from the source

This leg has no browser, no headless runtime and no page to click. **Every finding is argued from
the source you were given**, and that is a constraint on how a finding is written, not a licence to
guess: name the file and line, the value an attacker controls, and the path it takes from there to
the effect. A claim you could only confirm by loading the page is a claim you must either derive
from the code or label as unverified.

That is also why the fix a finding asks for is specified below in terms this project can execute
without you.

## What this code is, and where it runs

A document and its scripts, built into a single file and **stored on chain in a contract**, then
served to strangers by a **third party's HTTP gateway**. That hosting is the point of the review:

- **The gateway may inject its own script into the document before ours runs.** Our page cannot see
  it coming, cannot remove it, and shares an origin with it.
- **The gateway chooses its own response headers**, including a permissive
  `access-control-allow-origin`, on bytes we cannot change once they are uploaded.
- The document is assembled by a build step rather than served from a directory, and every
  `<script>` in it is inline and attribute-free, because a `src` attribute would become fetch order
  on a host nobody here controls.
- **An upload is final.** There is no patch, no redeploy of the same bytes and no cache to purge; a
  fix is a new document at a new address. Weigh severities with that in mind.

Review it as code that runs in that place, not as code that runs on a site we operate.

## Surfaces this project wants looked at

Not a checklist to tick, and not a boundary: a finding outside this list is still a finding. These
are the classes this method already knows are load-bearing, so a leg that says nothing about them
has not finished.

- **Data reaching markup.** Names, labels, URIs and log data reach the page from a chain anyone can
  write to. Find every sink that takes markup rather than text — `innerHTML`,
  `insertAdjacentHTML`, an attribute write, `srcdoc`, a URL concatenated into an `href` — and decide
  for each whether the project's escaping helper actually guards it, and whether escaping is even the
  right guard for that sink. An attacker-chosen name that reaches an `href` as `javascript:` is not
  fixed by HTML escaping.
- **The identity of the contract being read, checked by code rather than by ABI.** A call that
  decodes cleanly proves the shape of the return data and nothing about who answered. Ask what the
  page does when the configured address is a contract that implements the same interface and lies,
  or no contract at all, and whether anything in the code checks the identity — a codehash, an
  address derived locally, an owner read — before the answer is believed and rendered.
- **Addresses that can be computed are computed locally.** Where an address is derivable — from a
  factory, a salt, a deployer, an initialiser — deriving it in the page is a check; taking it from a
  response, a query parameter or a build substitution is trust. Find each address the page uses,
  say which of the two it is, and say what a wrong one would make the page show or sign.
- **UI validation against contract arithmetic.** Every bound the page enforces — a length, a
  decimal count, a maximum, a rounding rule, a fee — is a restatement of a rule the contract
  enforces too. Compare them. A page that is stricter blocks a legitimate action; a page that is
  looser builds a transaction that reverts, or worse, one that succeeds differently from what the
  user was shown. Treat every off-by-one and every unit mismatch as a finding, not a nit.
- **The chain re-read before a send.** State read when the page loaded is state that may be stale by
  the time the user clicks. Find every action that commits a value — an amount, a nonce, an index, a
  chain id, an owner — and say whether it is re-read immediately before the transaction is built, or
  carried from an earlier read; then say what an attacker who can move that state in between gets.
- **The wallet provider as an input.** The injected provider is shipped by an extension this project
  does not write. Chain ids, accounts, return data, rejections and errors from it are untrusted
  inputs, and so is their order and their absence. Ask what a provider that answers wrongly, slowly
  or twice can make the page do, and what the page does with an account list it did not expect.
- **The build as an injection point.** The build's substitutions put values into the document before
  it is ever uploaded. A value that reaches the page through the build is as interesting as one that
  reaches it through a chain read, and the modules the build imports are in scope for that reason:
  they compute substituted values, or they enforce the guard on what the bundle may contain. Ask
  what a wrong or attacker-influenced input to any of them puts on the page, and what the guard
  would let through.

## Where to leave it

Write **`full-report.md`** into this directory, which already exists:

```
<!-- OUTDIR -->
```

It is outside the repository on purpose: the other leg must not be able to read yours
(`../README.md` § Running it). Write nothing into the repository, and leave the working tree exactly
as you found it — no fixes, no formatter, no scratch files. A leg that dirties the tree costs the
runner a cleanup it cannot distinguish from a real change.

If part of this is something your harness cannot do, **do the review anyway, still write
`full-report.md`**, and say plainly at the top what you could not run. A leg that degrades and says
so is evidence. A leg that produces nothing is a failed pass, and it will be treated as one.

## What a finding must carry

- **A `file:line`.** The rollup deduplicates across two legs that share no vocabulary; a location is
  what makes two descriptions of one bug recognisable as one bug. The rollup opens the file and
  reads the line you cite, so cite one you read.
- **A severity you would defend, stated as a precondition.** Who can do it, what must already be
  true for them, and what it costs them. The other leg's severity for the same finding will be put
  beside yours, and a disagreement is reported rather than averaged.
- **A one-line reproduction** — the input, the click or the chain value that produces the effect.
  "Unsanitised data reaches the DOM" is a category; "a record whose name is `<img src=x onerror=…>`
  executes on load at `index.html:NNN`" is a finding.
- **The two things a fix must carry, named by you.** This pass has no browser, so a finding is not
  closed by a patch alone:
  - **the node test** — the assertion that would fail on the code as it is now and pass after the
    fix, named as a test in the project's `node --test` suite, over the file and the function you
    cite. Say what it asserts, not merely that one is needed.
  - **the recorded browser steps** — the sequence a person follows in a browser to see the effect
    and then to see it gone: the page state to start from, the value to supply, the click, and what
    is on screen at the end. Write it so someone who has not read your finding can follow it.

  A finding whose fix cannot be expressed as those two is still a finding; say which one is
  impossible and why.

State the severity scale you used.

## What this leg is not

It does not fix anything. No edit to the document, the scripts, a test or the build. Triage and
repair are a separate step, and a finding is worth more untouched than it is worth quietly fixed.

It also does not rank the project. No summary posture, no score, no "overall the code is sound" —
the rollup decides what the two legs together mean.
