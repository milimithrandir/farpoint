# Contributing to Farpoint

Open [a Farpoint issue](https://github.com/milimithrandir/farpoint/issues) for a bug or proposal.
Please keep reports about this fork here. Use synthetic examples in place of real conversations,
credentials, pairing links or private repositories.

For changes to Meta Review, a useful example shows the goal, the evidence available at the time,
the choice the coordinator made, and what it should have done instead. Include a case where leaving
a productive agent alone is the right choice.

Follow the [setup instructions](README.md#run-locally). Target the `farpoint` branch in this repository.
Keep each change focused, include a regression test when applicable, and describe how you verified it.
Run the relevant tests and `npx --no-install vp run check:changed origin/farpoint` before submitting.
Please identify any live provider use separately from simulated results.

Farpoint retains the upstream [MIT license](LICENSE). See [TRADEMARK.md](TRADEMARK.md)
for the separate policy on upstream branding.
