# State and what is left

## Where the package stands

| | |
|---|---|
| Topics | **776** · 22 domains · 101 families |
| Reference checks | **776 / 776** replayed on every build |
| `api:` contracts | **776 / 776** |
| Worked examples | **776 / 776**, every one executed |
| Build | `tsc` clean |
| Tests | **1,710 pass, 0 fail** |
| Release | [0.13.4](CHANGELOG.md) |

All 776 topics in the release manifest resolve through the package.
All 94 formerly contract-only topics now have reference cases. They include
20 portfolio construction algorithms with 76 cases. The suite also verifies
the breadth separation field using the scale in the input fixture.

## What is actually left

**Independent checks.** Extend the existing reference cases with independent
benchmarks and more adverse inputs. Current coverage measures agreement on
specific cases. It cannot rule out shared assumptions or guarantee every
field for every possible input.

**`D00` typing.** The foundations engine takes and returns `Record<string, any>`.
Its 120 contracts describe the keys each topic really reads, which is honest, but
a caller gets no help from the type. Narrowing it is not free: the engine
validates at family scope before it branches, so a narrow per-topic interface
would typecheck calls that then throw. Worth doing deliberately or not at all.

**Two calling conventions.** Topics that predate the native port take plain
arrays and return bare records; the 152 ported ones take `{ bars, parameters }`
and return an envelope with `series`, `latest` and `ready_at`. Both are correct
and both are fixed by their fixtures. It is a documented split rather than a bug,
but it is the kind of thing that should be resolved in a major version rather
than left to surprise people.

**Package size.** About 28 MB unpacked across roughly 8,000 files, because `src/` ships
alongside `dist/`. That is what makes declaration maps resolve to real sources.
Worth an explicit decision at some point rather than drift.

## Where planning lives

Engineering plans are deliberately outside this repository, at
`edufintech/planning/fintech-algorithms/` — `ROADMAP.md`, `BACKLOG.md` and
`DECISIONS.md`. This file is the public summary; those are the working documents.
