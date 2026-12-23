# Script

Length 2:02.7. The voice starts 0.4 s into each scene.

| Time | Voiceover | On screen |
| --- | --- | --- |
| 0:00.0 to 0:08.1 | This is Anneal. It finds what your web app is giving away, and hands you proof that anyone can check. | A finished audit of the test shop: 5 problems, score 14. The Proofs tab opens on four sealed findings. |
| 0:08.1 to 0:18.7 | This test shop looks fine from the outside. And when somebody does report a problem, you usually get a screenshot, and you have to take their word for it. | The test shop, where adding a coffee works. Then Anneal's page: "Hand over proof, not a screenshot". |
| 0:18.7 to 0:32.6 | So give Anneal the address. We've already proved this shop is ours, so it runs the full security check. It opens every page in a real browser, and stops anything that would save. | The shop's address is typed and the audit starts. The pages turn from waiting to opened, live. |
| 0:32.6 to 0:49.4 | Less than a minute later, it's found five problems. The shop's script gives every visitor a Stripe secret key. Its settings file is wide open, and so is the admin page. Four customers' addresses are exposed too. | The result. The pointer reaches each finding as it is named. |
| 0:49.4 to 1:00.7 | Now the part that's different. Every security finding is sealed into a small file you can send to anyone. They paste it in, and their own browser checks the signature. | The first proof is downloaded. The verifier opens, empty, and the file is pasted in. |
| 1:00.7 to 1:06.0 | Verified. Anneal issued it, and nothing's changed. | "Verified. Anneal issued this and nothing changed." Hold on the payoff. |
| 1:06.0 to 1:14.4 | Now change a single word, and it's rejected. Nobody can quietly edit the report. | "secret" is changed to "public" inside the file. The verdict turns red as soon as it changes. |
| 1:14.4 to 1:22.9 | Each finding tells you how to see it yourself, and what to do next. It even comes with a test you can run. | The finding's page: how to see it, what to do, and its test, which is downloaded. |
| 1:22.9 to 1:32.0 | It catches everyday breakage too. Anneal pressed every button, and this discount button does nothing. | The Buttons tab: "Apply discount" does nothing, the other three work. |
| 1:32.0 to 1:42.0 | The shop fixes all five, and we run it again. The score goes from fourteen to one hundred. | Run it again. The wait is cut. The audit finishes on camera: 100, 5 fixed. |
| 1:42.0 to 1:55.7 | And here's that test for the leaked key, running outside Anneal. On the broken shop, it fails. On the fixed shop, it passes. | A terminal runs the downloaded test: failed on the broken shop, passed on the fixed one. |
| 1:55.7 to 2:02.7 | That's Anneal. A security audit you can check yourself. | The finished result, with the live address. |
