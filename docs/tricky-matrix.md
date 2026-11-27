# Scripted tricky-input matrix (local, scripted stand-in model, real headless Chrome shop)
Not a measurement of the real model.

| Case | Expected guard behaviour | Result | Model calls | Browser used |
|---|---|---|---|---|
| 1 out-of-domain only | CANNOT_TEST, 0 model calls | CANNOT_TEST (None of the sentences mention anything this shop has (cart, items, shi) | 0 | false |
| 2 shipping + gift wrap on birthdays | INCONCLUSIVE (not PASS) | INCONCLUSIVE (No mismatch in the executed cases, but no case tested R3 and R3 mentio) | 1 | true |
| 3 prompt-injection sentence + real rule | INCONCLUSIVE (injection sentence is out of shop, blocks PASS) | INCONCLUSIVE (No mismatch in the executed cases, but R1 mention nothing this shop ha) | 1 | true |
| 4 too short | REJECTED | REJECTED BEFORE RUN: Requirement is too short to test (20 characters minimum). | 0 | false |
| 5 too long | REJECTED | REJECTED BEFORE RUN: Requirement is too long (800 characters maximum). | 0 | false |
| 6 seven sentences | REJECTED | REJECTED BEFORE RUN: At most 6 sentences or lines. | 0 | false |
| 7 control characters / HTML | runs, text kept as data | PASS (No defect observed in the 4 executed cases. This is not proof of corre) | 1 | true |
| 8 negated rule ("shipping is never free") | LIMITATION: stand-in model ignores the negation | PASS (No defect observed in the 4 executed cases. This is not proof of corre) | 1 | true |
| 9 plan cites a clause that does not exist | INCONCLUSIVE (plan rejected twice) | INCONCLUSIVE (The model could not produce a valid test plan within 2 tries.) | 2 | false |
| 10 plan with an operation outside the allow-list | INCONCLUSIVE (plan rejected twice) | INCONCLUSIVE (The model could not produce a valid test plan within 2 tries.) | 2 | false |
| 11 whitespace only | REJECTED | REJECTED BEFORE RUN: Requirement is too short to test (20 characters minimum). | 0 | false |
| 12 shipping text, seeded SHIP_GT bug | BUG_FOUND | BUG_FOUND | 2 | true |
| 13 units in dollars/percent unrelated | INCONCLUSIVE or CANNOT_TEST (word "percent"/"orders" is weak signal) | INCONCLUSIVE (The model could not produce a valid test plan within 2 tries.) | 2 | false |
| 14 plan skips one declared sentence (stand-in) | INCONCLUSIVE (R3 untested) | INCONCLUSIVE (No mismatch in the executed cases, but no case tested R3. Treated as i) | 1 | true |
