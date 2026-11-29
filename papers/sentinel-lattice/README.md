# Sentinel Lattice

**November 2026 revision.** Read [Sentinel Lattice: Information Flow at the Action Boundary](main.pdf) or its [TeX source](main.tex). The paper follows one support-ticket example from a proposed disclosure through authorization to an observable delivery outcome. The [evaluation section](sections/evaluation.tex) gives paired test cases for a delivery adapter.

The [original paper and source](https://github.com/DmitrL-dev/AISecurity/tree/df722a791d7d7671d01ed04ed2f52b1897423c29/papers/sentinel-lattice) remain available at their historical revision. Its 98.5% figure refers to a simulation of the proposed cascade. It is not a production detection rate.

## How the design evolved

The later design applies information-flow reasoning to a model's proposed output or an agent's next action. Consider an agent allowed to read an internal support ticket. Before it sends a reply, the relevant questions are which data would leave, who would receive them, and whether that transfer was authorized. Recognizing the wording of the original request cannot answer those questions on its own.

There are two limits to this approach. A flow check depends on correctly identifying sensitive data and the destination. A decision to deny a transfer also needs an enforcement point that can stop the operation before anything is sent. A detector match alone establishes neither the destination of the actual bytes nor whether the transfer stopped.

## What readers can check

- The [agent action exercise](https://dmitrl-dev.github.io/AISecurity/agent-action-room.html) illustrates how authority and the source of an instruction affect a tool-use decision.
- [Guard Lab](../../tools/guard-lab/README.md) runs the pinned public pattern scanner on labelled inputs. Its report counts missed attacks, false blocks and execution errors. Its scope is narrower than the Lattice simulation.
- [eval-bounds](../../tools/eval-bounds/README.md) shows how to attach a sampling bound to results from independent trials.
