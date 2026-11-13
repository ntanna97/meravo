# Meravo Agency OS: design

The full design lives in the claude.ai Project "Meravo" as `claude/DESIGN_Agency_OS.md` (approved by Neil, 2026-11-12), the same way the PRD does (see `docs/README.md`).

In short: Meravo becomes the software Neil's full-channel paid media agency runs on. Five phases:

1. Agency home and client onboarding.
2. Media plan per client and month.
3. Execute by file: proposed change → owner approval with guardrails → bulk-import file → confirmed against the next report.
4. Execute by API (not built; needs write access per platform).
5. Client reporting (built as a private report link; a read-only client login is not built).

The implementation plan is `docs/superpowers/plans/2026-11-12-agency-os.md`.
