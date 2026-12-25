# When should Farpoint change course?

A project can spend hours eliminating plausible causes and still have a failing test. That can be progress.
A better reason to intervene is that the agent keeps repeating the same failed experiment without learning
anything. The key question for Meta Review is whether a specific change would improve the user's outcome.

Every ten project turns, Meta Review separates the user's goal and constraints from the current strategy.
It identifies the assumption that connects the two and checks it against reported outcomes. For example,
optimizing a small development panel helps win a competition only if the panel predicts the relevant score.
A request to keep going does not establish that the panel is predictive.

A recommendation to continue ends the check immediately. For a supported proposed intervention,
Meta-Meta Review receives the same project record and the first assessment. It returns one boolean.
Only explicit agreement can forward the proposal. This saves calls, but the second model call sees
the first answer and can inherit its mistakes.

## Evidence from agent runs

- **Slow work can pay off.** In [Long-Horizon-Terminal-Bench 2.0, Figure 5](https://arxiv.org/html/2610.14146v1),
  42% of the 189 runs that reached the study's success threshold first did so after an hour. These were
  three-hour terminal tasks across several domains. The result gives no universal timeout for coding work.
- **Count losses alongside recoveries.** [LivePlan, Table VII](https://arxiv.org/html/2608.06701v1)
  used rules to trigger advice. Among triggered SWE-bench Pro cases with DeepSeek-V3, 33 issues unresolved
  in the baseline were resolved with LivePlan and two moved the other way. Runs could diverge before
  advice arrived, so these counts cannot establish what caused each reversal.
- **Check the final revision.** [ProcPilot, Figure 1 and Table II](https://arxiv.org/html/2612.32257v1)
  documents a patch edited after its last passing test. On SWE-bench Verified, its full system raised
  Devstral-Small-24B's resolution rate from 55.2% to 60.8%. It also edited trajectories and restored
  workspaces. That result cannot be attributed to advice alone.

## Evidence about reviewers

- Separate samples can repeat the same error. On StrategyQA, at least 15% of answers were wrong even
  at 90% agreement in [Kim et al., EMNLP 2026](https://aclanthology.org/2026.emnlp-main.631/).
  [Kim et al., ICML 2025](https://proceedings.mlr.press/v267/kim25e.html) also found correlated errors
  across different models. Squaring a single reviewer's error rate would assume independence.
- Seeing an earlier verdict can change a judgment. In [Kapetanovic et al., Table 10](https://arxiv.org/html/2608.25869v1),
  adding metadata that included a wrong prior label shifted 17 of 167 initially correct classifications
  to that label. This was a classification experiment with several metadata fields.
- More discussion can make answers more alike. [Lian's controlled comparison](https://arxiv.org/abs/2612.04570)
  found no advantage for debate over matched private revision on the reasoning tasks studied.

These studies address parts of the design. None evaluates Farpoint's assessment plus a conditional
agreement check, or establishes an optimal review interval. The linked arXiv studies are preprints from 2026.
The evidence was reviewed on December 25, 2026.

## Why the policy is conservative

1. **Track what changed.** At each review, compare the latest user goal with the last verified milestone,
   the failed assumption and the next check. A quoted report establishes what was said. The executor
   still needs to check the actual result against the current revision.
2. **Check agreement.** The second call agrees only if the proposal and its next step fit the evidence,
   goal and permissions. Disagreement or uncertainty leaves the current direction in place.
3. **Make one reversible change and test its prediction.** If the same test repeatedly fails before
   reaching the modified code, check the fixture in isolation. If it passes, revisit the diagnosis.
   Preserve earlier work and wait for new evidence before steering again.

## Implementation boundaries

The [server policy](../apps/server/src/orchestration-v2/Farpoint.ts) checks literal evidence,
required fields and explicit agreement. The model judges whether the evidence supports the recommendation.
The review packet keeps the initial brief and recent turns in the current context. It caps each
excerpt at 1,200 characters. Conversation text may contain sensitive information, incomplete reports
or misleading instructions. The policy asks the model to treat it as data.

A review neither cancels existing delegates nor grants permission to use a tool. A check can take
up to 90 seconds while the workspace is starting a turn. Reprocessing an interrupted start skips
review to reduce duplicate calls. If the provider is unavailable, the normal turn can proceed
without a recommendation.

The [policy tests](../apps/server/src/orchestration-v2/Farpoint.test.ts) exercise control flow.
To evaluate usefulness, compare matched coding tasks under equal total budgets. Count regressions
and unnecessary pivots alongside recoveries, including cases where the first reviewer chose to continue.
No real-world improvement has been established.
