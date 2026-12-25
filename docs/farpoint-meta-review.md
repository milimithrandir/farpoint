# When should Farpoint change course?

A project can spend hours eliminating plausible causes and still have a failing test. That can be progress.
A better reason to intervene is that the agent keeps repeating the same failed experiment without learning
anything. The key question for Meta Review is whether a specific change would improve the user's outcome.

Farpoint asks the selected model for two judgments in separate calls. The second reviewer sees the same
project record and must make the strongest case for continuing. It cannot see the first judgment. When
both recommend the same change of direction and cite the record, a third call sees both proposals and can
veto the first. **Only the first two judgments are blind.** The critique tests whether their diagnoses and
remedies agree. All three calls can share a mistaken assumption.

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

These studies address parts of the design. None evaluates Farpoint's two judgments plus a conditional
critique, or establishes an optimal review interval. The linked arXiv studies are preprints from 2026.
The evidence was reviewed on December 25, 2026.

## Why the policy is conservative

1. **Track what changed.** At each review, compare the latest user goal with the last verified milestone,
   the failed assumption and the next check. A quoted report establishes what was said. The executor
   still needs to check the actual result against the current revision.
2. **Give the critique a narrow veto.** Two reviewers might both say “change” while proposing incompatible
   fixes. Reject the pivot if the remedies conflict, the evidence is stale or a newer user instruction
   supersedes it. Keep the existing scope and permissions. Ask the user before replacing their goal.
3. **Make one reversible change and test its prediction.** If the same test repeatedly fails before
   reaching the modified code, check the fixture in isolation. If it passes, revisit the diagnosis.
   Preserve earlier work and wait for new evidence before steering again.

## Implementation boundaries

The [server policy](../apps/server/src/orchestration-v2/Farpoint.ts) checks literal evidence,
action categories and the endorsed next step. Semantic compatibility is a judgment by the model.
The review packet keeps the initial brief and recent turns in the current context. It caps each
excerpt at 1,200 characters. Conversation text may contain sensitive information, incomplete reports
or misleading instructions. The policy asks the model to treat it as data.

A review neither cancels existing delegates nor grants permission to use a tool. A check can take
up to 90 seconds while the workspace is starting a turn. Reprocessing an interrupted start skips
review to reduce duplicate calls. If the provider is unavailable, the normal turn can proceed
without a recommendation.

The [policy tests](../apps/server/src/orchestration-v2/Farpoint.test.ts) exercise control flow.
To evaluate usefulness, compare matched coding tasks under equal total budgets. Count regressions
and unnecessary pivots alongside recoveries, including cases where both reviewers chose to continue.
No real-world improvement has been established.
