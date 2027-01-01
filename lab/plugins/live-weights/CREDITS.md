# Credits

- **Live Weights editor, session and HTTP API** (`engine/live_weights.py`, `engine/api.py`): written
  for TandemEngine by AgentSparko, 2026-12-29 to 2026-12-30. MIT.
- **Self-rewrite addon** (`engine/self_rewrite.py`): written for TandemEngine by AgentSparko,
  2026-12-30. It implements the closed-loop, gradient-free self-rewriting framework of
  *Language Models Can Rewrite Their Own Weights*, Fan et al., 2026
  (<https://arxiv.org/abs/2611.21885>, project page <https://www.jiajunfan.com/projects/self-rewriting/>).
  The paper's own code was not used.
- **EXL3** is the trellis quantization format of ExLlamaV3 by turboderp
  (<https://github.com/turboderp/exllamav3>); the plugin edits the blocks through TandemEngine's own
  implementation (`tools/exl3_linear.py`).
- **Lab host and plugin protocol**: part of TandemLLM's Lab.
