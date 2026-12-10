# VIDEO GENERATOR 3000 — project docs

The spec and design decisions for the app, exported from the planning docs on 24 Nov 2026.

| Doc | What's in it |
|-----|--------------|
| [01 Overview](01-overview.md) | Stack report: the tools picked for each part and why, the architecture, Windows/GPU notes, decisions and the MVP build order |
| [02 Features](02-features.md) | How the app is used and how each feature works: caption designer, batch/single, platform overlays, posting, dashboard, settings, stock browser, calendar |
| [03 Use cases](03-use-cases.md) | Use case diagrams for the four groups, plus the activity diagram from song to published post |
| [04 Data model](04-data-model.md) | The 15 Postgres tables and how they link (code: `src/db/schema.ts`) |
| [05 Buffer metrics](05-buffer-metrics.md) | What Buffer reports per platform, which shapes the dashboard |
| [06 Bands](06-bands.md) | Several bands in one app: what each band has, what's shared, the picker, and how it's built |
| [07 Sound and speed review](07-sound-and-speed-review.md) | How "Align by sound" works and was made precise, proposals for the analyzer, and the front-end speed measurements |
| [Build status](build-status.md) | Which build steps are done, how each part works, and what's next |
| [Changelog](changelog.md) | Fixes and how things were tested, in the order they were made |
| [Mockups](mockups/) | Source of the clickable screen mockups |

## Live versions

These files are snapshots. The originals, which may have moved on, are on claude.ai (private to the owner):

- [Spec doc](https://claude.ai/artifact/5VwtccGkQsoZnq7HHRdtaq) (Overview, Features, Use cases, Data model)
- [Mockups](https://claude.ai/artifact/1DbWhy9dSk1mmYcn49sQvF)
- [Buffer metrics sheet](https://claude.ai/artifact/Gqk7UdewoaiEs43JpG2bsG)

When a decision changes, update the doc here in the same commit as the code.
