# QA browser agent (from scratch)

A small, from-scratch experiment: an LLM plans browser test cases for a requirement written in plain text, a real headless Chrome runs them against a tiny synthetic shop, and plain code (not the model) decides pass or fail.

Everything here was written for this project. The shop, the requirements and the test data are synthetic. No employer or company material, no third-party source and no real logs are included.

## Layout
- `agent/lib/` planning, validation, coverage gate, replay text, driver.
- `agent/public/` the synthetic shop (notebook, pen, bag; coupon SAVE10).
- `agent/test/` tests, using a scripted stand-in for the model and real headless Chrome (`puppeteer-core`, set `PUPPETEER_PATH` or install it).
- `worker/` a Cloudflare Worker that runs the browser (free plan, with a daily browser-time budget). Not connected to this repo; deployment is a separate step.
- `docs/tricky-matrix.md` 14 odd inputs run against the guards.

## What the verdicts mean
- `PASS` only means "no defect observed in the executed cases". It is not proof of correctness.
- `BUG_FOUND`, `CANNOT_TEST`, `NEEDS_CLARIFICATION` and `INCONCLUSIVE` are separate outcomes. A requirement the shop cannot exercise is never reported as a pass.

## Limits
- Tests use a scripted stand-in model, so they check the guards and the driver, not how well a real model plans.
- The shop-word filter checks words only, not meaning. A rule written with shop words that the cases never exercised can slip past it; read the executed case list.
- The same model family plans the tests and reads the page, so correlated mistakes are possible.
- One small synthetic shop. No accuracy figure is claimed.
