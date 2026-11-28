# Sentinel Lattice

**Maintainer's note, November 2026.** The [original paper](main.pdf) describes an early research design. Its [architecture table](sections/architecture.tex) distinguishes the implemented pattern scanner from layers that were still proposals. The [evaluation](sections/evaluation.tex) reports a simulation of the proposed stack. The often-quoted 98.5% figure applies to that simulation. We have no measured production detection rate or universal ceiling to report from this experiment.

## How the design evolved

The later design applies information-flow reasoning to a model's proposed output or an agent's next action. Consider an agent allowed to read an internal support ticket. Before it sends a reply, the relevant questions are which data would leave, who would receive them, and whether that transfer was authorized. Recognizing the wording of the original request cannot answer those questions on its own.

There are two limits to this approach. A flow check depends on correctly identifying sensitive data and the destination. A decision to deny a transfer also needs an enforcement point that can stop the operation before anything is sent. A detector match alone establishes neither the destination of the actual bytes nor whether the transfer stopped.

## What readers can check

- The [agent action exercise](https://dmitrl-dev.github.io/AISecurity/agent-action-room.html) illustrates how authority and the source of an instruction affect a tool-use decision.
- [Guard Lab](../../tools/guard-lab/README.md) runs the pinned public pattern scanner on labelled inputs. Its report counts missed attacks, false blocks and execution errors. Its scope is narrower than the Lattice simulation.
- [eval-bounds](../../tools/eval-bounds/README.md) shows how to attach a sampling bound to results from independent trials.
