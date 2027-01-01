---
name: live-weights-surgery
description: "Drive the Live Weights plugin safely: inspect, edit, compare and restore the running model's weights through /v1/lab/live-weights. Use when asked to change a model's weights without a reload, to repair a model that loops or truncates, or to run a self-rewrite recipe."
---

# Live Weights surgery

The Live Weights plugin edits the weights of the model the engine is serving, in place. An edit is
live for every request the engine answers until it is restored. Work one tensor at a time, compare
before keeping, and restore on anything unexpected.

All routes are under `/v1/lab/live-weights/` on the engine (through TandemApp's Lab relay they are
`/v1/engine/lab/live-weights/`), and all need the Lab's write rule: an administrator or the owner.

## Before anything

1. `GET status` — note `exl3_tensors`; with 0 there is nothing editable.
2. `GET diff` — note `modified_count`. It should be 0 unless someone is already working. If it is
   not, ask before touching anything: `POST restore {"all": true}` undoes every edit.

## The loop

1. **Find a tensor:** `GET tensors?q=&layer=&component=&format=exl3&modified=&limit=`.
2. **Look at it:** `GET tensor?name=…&bins=32&preview_h=48&preview_w=64&col_limit=64`.
3. **Edit it:** `POST edit {"name": …, "op": "multiply", "scope": "tensor", "value": 1.5}`.
   Ops: `multiply`, `add`, `set`, `scale`, `noise`, `copy_from`. Scopes: `tensor`, `row` (with
   `row_end`), `col` (with `col_end`), `cell` (`row`, `col`), `block`.
   `POST clip {"name": …, "factor": 15}` clips every weight above 15× the median magnitude, the
   repair of the paper's fault-injection experiment.
4. **Check:** `GET diff` (what changed, by how much), then `POST compare {"prompt": …,
   "max_tokens": 96}` for the answer before and after the edit. `POST sweep {"name": …, "prompt":
   …, "strengths": [0, 0.5, 1, 2]}` for several strengths at once.
5. **Keep or undo:** `POST restore {"tensor": …}` puts the original bytes back, exactly.
   `POST patches/save {"name": …, "description": …}` keeps the edit across restarts;
   `POST patches/load {"name": …}` applies it again.

## Rules

- Never edit `embed_tokens.weight`, the final `norm.weight` or `lm_head` by hand unless the user
  asked for exactly that.
- Backups are in memory (8 GiB by default). An edit is lost on restart unless it was saved as a
  patch or exported (`POST export {"path": …}` writes under the plugin's export directory only).
- Every mutation takes the engine's single-sequence lock. A busy engine answers `409 busy`: wait
  and try again; do not hammer it.
- A compare or sweep generates through the engine; keep `max_tokens` small.
- The panel's "Modified live" counter and the timeline show what the session did.

## Self-rewrite

`GET self-rewrite/status`, `self-rewrite/recipes`, `self-rewrite/runs`, `self-rewrite/workload`;
`POST self-rewrite/run` starts a recipe (practice sweep, then a holdout gate, then keep as a patch
or withdraw), `POST self-rewrite/workload/config` turns the capture on, `POST
self-rewrite/workload/add` adds a sample by hand. Recipes never edit the embedding, the final norm
or the output head, and roll back on a holdout regression.

The workload is fed from live chat only when the plugin was enabled with
`TANDEM_LAB_LW_WATCH_CHAT=1`; otherwise add samples by hand or let the runs record their own.

## Proving the plugin

    python3 "$TANDEM_LAB_PLUGIN_DIR/tests/verify.py" --engine http://127.0.0.1:8120

It enables the plugin if needed, edits one tensor, checks the diff, restores it and checks that
the restore is exact.
