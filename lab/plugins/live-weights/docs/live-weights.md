# EXL3 Live Weights (`/v1/engine/weights/*`)

Live Weights edits the weights of the **running** engine in process: scale, zero, add, set or route a
group of elements, watch the quantisation error the edit cost, compare the model before and after,
sweep a strength, save the edit as a patch, reload or restore it, and export the edited tensors. It is
served by the engine itself under `/v1/engine/weights/*` (mounted by `server/engine_routes.py`; the
implementation is `engine/live_weights.py` and `server/live_weights_api.py`).

Nothing here loads a second model: edits are applied to the tensors the serving engine already holds.
Only formats the engine can dequantize and re-encode safely are editable: **EXL3Block** weights (a
fused EXL3 group is exposed member by member), EXL3 expert banks, and **plain floating tensors**
(embeddings, norms, logits, biases, ...). Packed formats the editor cannot rewrite — `MXFP8Weight`,
`MXFP4MoEBank`, `FP8Block`, `NVFP4Block` and other objects — are skipped silently: they are never
listed, never mis-exposed, and never crash discovery. On the NemoChonk H2/MXFP4 profile the editable
set is the EXL3 trunk linears plus the EXL3 head; the MXFP4 routed experts stay as loaded.

## What is discovered on a real engine

The server's runtime object (`STATE["engine"]`) is a `JointServing`; its loaded weights are in
`engine.loaded` (`engine/methods/serving/build.py`). `engine/live_weights.py:_extract_weight_dict` looks
for them in this order and exposes each object once (no duplicate views):

| Source | Shape | Names exposed |
|---|---|---|
| `engine.W`, `engine.fn.W`, `engine.fn.model.W`, `engine.fn.desc.W` | flat dict of `EXL3Block` / tensors / expert banks (the FakeEngine and tests; some adapters) | the dict's keys |
| `engine.loaded` / `engine.fn.loaded` (and side-slot copies) — a `LoadedNemoChonk` (`engine/models/nemochonk/names.py`) | `embed`, `norm`, `readout_logit`, `head`, `blocks` (list of dicts keyed by the block's projections), optional `mtp` dict | `embed_tokens.weight`, `norm.weight`, `readout_logit`, `lm_head`; `blocks[i][key]` → `layers.{i}.{key}`; `mtp.{key}` |
| the same attributes holding a `loader.Weights` | `.q` EXL3Blocks, `.g` fused EXL3 groups, `.t` plain tensors | the checkpoint names as keys |
| `engine.weights` / `engine.fn.weights`, an object holding EXL3Blocks/tensors in its attributes | older adapters | attribute names |

- A fused EXL3 group (`EXL3Block` with `sizes`/`names`) is exposed as one entry per member. A dotted
  member name is used as the full name; a bare one (`p0`, ...) is scoped by the group's own name:
  `layers.0.smqa_qkv.p0`, `.p1`, `.p2`. Editing a member writes through to the shared group storage.
- An EXL3 expert bank is exposed as `...experts.{e}` (a dict of EXL3Blocks, e.g. `ExpertBank`) or
  `...experts.{e}.up` / `.down` (`Relu2Bank`, a list of `(up, down)` pairs).
- `draft_head` (the MTP drafter's head) is not exposed; editing speculation is out of scope.
- A tensor name is never listed twice and an object already exposed under one name is not exposed
  again under another.

## Endpoints and access

Every answer is JSON; errors are `{"error": {"type", "message"}}`; every answer carries
`Cache-Control: no-store`. Reads follow the dashboard's rule (`dashboard`); writes are
`conductor_write` (server/api/auth.py). With **no admin password set** (AU1) every rule is `ok`;
with a password, a read needs the dashboard session/admin token and a write needs the admin token (a
trusted-local caller is `ok`). Reads: `GET` routes plus `POST search` and `POST outliers` (they only
read). A route that is not listed is a `404 not_found` before any engine lookup; a known route with
no engine loaded is `503 engine_not_ready`; a generation lock that cannot be taken in 30 s is
`409 busy`; bad input, a cap exceeded, or an export outside its directory is `400 bad_request`; any
other failure inside a weights route (a bug, a CUDA error) is logged with its traceback and answered
as `500 internal_error` JSON, never an empty reply.

| Method and path | Body / query | Answer |
|---|---|---|
| `GET /v1/engine/weights/status` | - | `ready`, `model`, tensor counts (`total_tensors`, `exl3_tensors`, `plain_tensors`, `exl3_rates`, `num_layers`, `num_experts`, `total_bytes`), `modified_tensors`, `modified_names`, `timeline_count` |
| `GET /v1/engine/weights/tensors` | `q`, `layer`, `component`, `format`, `modified`, `expert`, `limit` (1..2000, default 500), `offset` | `{total, offset, limit, tensors: [{name, kind, shape, dtype, kb, bpw, nbytes, layer, component, expert_id, modified, ...}]}` |
| `GET /v1/engine/weights/tensor` | `name` (required), `row`, `col_offset`, `col_limit` (1..256), `preview_h` (1..64), `preview_w` (1..128), `bins` (2..128) | stats, histogram, downsampled heatmap, `row_slice` (with `original` when modified), `diff`, `scales` (EXL3) |
| `POST /v1/engine/weights/search` | `{name, mode: abs_gt|gt|lt|range|changed, value, value_hi?, limit?}` | `{tensor, mode, total_hits, hits: [{row, col, value}]}` (top `limit`, ≤500) |
| `POST /v1/engine/weights/edit` | `{name, op, scope?, value?, row?, col?, row_end?, col_end?, seed?, beam?, source_tensor?}` | `{ok, edit: {id, ts, tensor, op, scope, params, affected, quant_error}, modified_tensors}` |
| `POST /v1/engine/weights/clip` | `{name, factor? (default 15, in (1, 1000]), beam?}` | `{ok, clipped, clipped_fraction?, cap, median_abs, max_abs_before?, max_abs_after?, rows?, edit?, modified_tensors}` — clips every weight whose magnitude exceeds `factor` × the median magnitude (the repair half of a fault-injection test); a tensor with nothing above the cap is left alone |
| `POST /v1/engine/weights/restore` | `{tensor?, layer?, all?}` (one of them) | `{ok, restored, restored_count, remaining_modified}` |
| `GET /v1/engine/weights/diff` | - | `{modified_count, tensors: [{name, ..., max_abs_diff, rmse, l2_diff, changed_elements, total_elements}]}` |
| `GET /v1/engine/weights/timeline` | `limit` (1..500, default 200) | `{total, events}` newest first |
| `GET /v1/engine/weights/layers` | `quick` (default **1**); `quick=0` for full statistics | `{num_layers, tracks: [{layer, tensor_count, modified_count, mean_bpw, mean_std, max_abs, max_outlier_ratio, components}]}`; the three statistics are `null` in quick mode |
| `POST /v1/engine/weights/outliers` | `{layer?, component?, threshold_sigma? (default 5.0), limit? (1..200, default 50)}` | outlier scan over the loaded entries |
| `POST /v1/engine/weights/compare` | `{prompt, system?, max_tokens? (1..2048, default 96, generation capped at 512), temperature?}` | `{prompt, has_edits, modified_tensors?, original, edited, changed}` |
| `POST /v1/engine/weights/sweep` | `{name, prompt, strengths (1..12 finite numbers), scope?, row?, row_end?, max_tokens?, temperature?}` | `{tensor, prompt, scope, results: [{strength, text, tokens, elapsed_ms}]}` |
| `GET /v1/engine/weights/patches` | - | `{"patches": [{name, model, description, created_at, tensor_count, tensors, bytes}]}` only — no `patch_dir`, and a GET never creates the directory |
| `POST /v1/engine/weights/patches/save` | `{name, description?}` | `{ok, patch: meta}` |
| `POST /v1/engine/weights/patches/load` | `{name}` | `{ok, patch, applied, applied_count}` |
| `DELETE /v1/engine/weights/patches/{name}` | - | `{ok, deleted}` |
| `POST /v1/engine/weights/export` | `{path, modified_only? (default true)}` | `{ok, path (absolute), tensor_count, bytes}`; `path` must resolve under the export dir (below) |

Numeric body fields: missing takes the default; `null`, a non-number, a non-finite number (NaN/Inf)
and a JSON **boolean** are `400 bad_request`. `strengths` are checked the same way. `compare` and
`sweep` pass `temperature` through an `engine.sample.Sampler`; 0.26.0's `generate_stream` has no
`temperature=` keyword.

## Ops and scopes (`POST edit`)

| `op` | effect |
|---|---|
| `multiply` | multiply the selection by `value` |
| `zero` | set the selection to 0 |
| `add` / `set` | add `value` / fill with `value` |
| `noise` | add Gaussian noise N(0, `value`); `seed` makes it reproducible |
| `scale_svh` / `scale_suh` | multiply the EXL3 output-channel / input-channel scale directly |
| `copy_from` | copy `source_tensor` (same shape; same kind/rate is an exact trellis copy) |

`scope` is `tensor` (default), `row` (`row`, optional `row_end`), `col` (`col`, optional `col_end`),
`cell` (`row`, `col`) or `block` (`row`, `col`, optional `row_end`/`col_end`). A 1-D tensor is a single
row: it accepts `tensor` and `col`; `row`/`cell`/`block` on a 1-D tensor are a `400`. `op`, `scope`
and a `copy_from` source (existence and shape) are validated **before** the generation lock is taken
and before any backup is made, so an invalid edit changes nothing and leaves no entry marked modified.

On an EXL3Block, `multiply`/`zero` on a `tensor` or `row` scale `svh` (output channels) and on a `col`
scale `suh` (input channels): exact, no re-quantisation (`quant_error.mode = exact_svh_scale` /
`exact_suh_scale`). Any other value edit (add/set/noise on a cell/block, or any op that is not a pure
channel scale) changes the dequantized fp32 slice and re-encodes only the affected 128-wide trellis
tiles (`trellis_reencode`), reporting honest `rmse`/`max_abs_err`. `beam` (1..64) sets the encoder
beam. Plain tensors are edited in place in their own dtype and report the rounding error. Editing a
weight invalidates its cached BF16 dequantization (and its fused group's).

## compare and sweep: the generation lock and memory

`compare` runs the prompt with the edited weights and again with the originals temporarily swapped in,
then restores the edited state; `sweep` applies each strength in turn, runs the prompt, and restores
the exact pre-sweep state. Both hold **`server.app.LOCK`** (the engine's single-sequence generation
lock, `STATE["live_weights_gate"]`) for the **whole** operation — edits and restores hold it too — and
the runner generates under it (the **running** app module's `generate_stream`: `server/app.py` is
started as `python -u server/app.py`, so the live module is `__main__` — the runner resolves the module
whose `STATE` is the request's state instead of importing a second `server.app`; 60 s deadline, at most
512 new tokens). The prompt is tokenized with the **model's own chat template** (thinking asked off
where the template takes the switch; a template that refuses a system role gets the system text in
front of the user's message; a tokenizer without a template gets the plain ChatML text), as **one row
of ids on the engine's device** (`generate_stream` takes `input_ids[0]`, as the warm-up and the chat
path pass it), and the end ids are the chat path's (`eos_ids`: the tokenizer's and the config's, an id
or a list).
A lock that cannot be taken within 30 s is `409 busy`; the operation has changed nothing. While a
compare or sweep runs, chat requests wait for the lock; a sweep runs up to 12 generations.

Failure safety: `compare` snapshots the edited tensors, swaps originals in, runs, and restores the
edited state in `finally` even when the runner raises (restore errors are reported as a `RuntimeError`);
`sweep` restores the pre-sweep state and releases the lock exactly once even when a strength or the
runner raises. Any other error inside a weights route is logged with its traceback and answered as
`500 internal_error` JSON — never an empty reply.

Memory: a modified tensor is held twice while it is being edited (the original backup plus the live
edits); `compare` and `sweep` hold an additional snapshot (and `load_patch` its pre-load snapshot)
while they run. All of these copies count against the backup budget below.

## Repair clip (`POST /clip`)

`{name, factor}` clips every weight of the tensor whose magnitude exceeds `factor` × the median
magnitude (default 15) to that cap. It is the repair half of a fault-injection test: a few rows of
an output projection are multiplied by 200 (the model breaks), and clipping at 15× the median
brings the tensor back into its normal range without the original values. A tensor with nothing
above the cap is left alone (no backup, no timeline record).

On an EXL3 tensor the re-encode checks the stored rows against the requested rows and corrects the
per-row scale when a row's peak is off by more than a third (`quant_error.encode_attempts`,
`quant_error.rescaled_channels`): a row's scale decides how coarsely it is quantized, so after a
large edit inflates it a later edit that shrinks the row back would otherwise be quantized at the
old, coarse step.

## Patches

Saved patches live under `<TANDEM_LIVE_WEIGHTS_DIR>/patches` (default
`~/.tandemllm/live-weights/patches`; `run/state/live-weights` on the side instance): `<name>.safetensors`
holds each modified tensor — EXL3 as `<name>.trellis`, `.suh`, `.svh`, plain tensors by name — and
`<name>.json` holds the metadata. Names are sanitised to `[A-Za-z0-9._-]`; `.`/`..` are refused. A
patch load validates the **whole** patch before copying: every listed tensor that exists in this
engine must have the required keys, the same shapes, an integer trellis and floating scales (a plain
tensor: same shape and floating-ness). Duplicate tensor names in the metadata are de-duplicated: a
tensor is applied once. On any failure during apply, every target is restored from a pre-load snapshot,
backups created by that load are dropped, no timeline record is appended, and the request is `400`.
A patch carrying more bytes than the whole backup budget is refused before anything is applied. A
patch saved on a model whose tensors differ in shape or rate is refused, not partially applied.
`DELETE` removes the `.json` and `.safetensors`; `GET /patches` only lists.

## Export directory

Exports are confined to one directory: `TANDEM_LIVE_WEIGHTS_EXPORT_DIR`, else
`<TANDEM_LIVE_WEIGHTS_DIR>/exports` (default `~/.tandemllm/live-weights/exports`). `path` may be a
**relative filename** (joined under that directory; `sub/name` creates `sub/`) or an **absolute path
that resolves inside it**. `..` parts, an absolute path outside, an empty/blank path, a symlink whose
target resolves outside (a symlinked directory or file), and the export directory itself are `400`
`bad_request`; nothing is written. A missing `.safetensors` suffix is appended. The directory (and any
sub-directory) is created only by an actual export. The answer's `path` is the absolute file written.
Format: the same keys as a patch (`<name>.trellis`/`.suh`/`.svh`/`.mul1` for EXL3, plain tensors by
name) with safetensors metadata `format=tandemllm-exl3-live-weights`, `model`, `modified_only`,
`tensor_count`.

## Caps and limits

| Knob | Default | Meaning |
|---|---|---|
| `TANDEM_LIVE_WEIGHTS_BACKUP_GB` | `8` | Bytes of backups + temporary snapshots held by one session, in GiB; `0` (or negative/invalid) = unlimited. A new backup (or compare/sweep/load_patch snapshot, or a patch whose tensors alone exceed the budget) that would go over is refused with a clear `ValueError` → `400`; nothing is changed, and the bytes are given back on restore/drop and when a failed path's snapshots are released. |
| `TANDEM_LIVE_WEIGHTS_TIMELINE_MAX` | `2000` | Edit records kept; the oldest are trimmed on append (`0` = unlimited). `timeline.total` is the retained count. |
| `TANDEM_LIVE_WEIGHTS_DIR` | `~/.tandemllm/live-weights` | Parent of `patches/` and the default `exports/`. |
| `TANDEM_LIVE_WEIGHTS_EXPORT_DIR` | `<live-weights dir>/exports` | The only directory exports may write to. |
| `TANDEM_LIVE_WEIGHTS_RECIPES` | `~/.qwen38-spark-engine/live_weights_recipes` | Where custom Self-Rewrite recipes are stored (`<id>.json`). The legacy `QWEN38_LIVE_WEIGHTS_RECIPES` still counts, but `serve.env` renames every `QWEN38_*` variable to `TANDEM_ENGINE_*`, so an install must set the `TANDEM_` name. |
| `TANDEM_LIVE_WEIGHTS_CAPTURE` | unset (off) | `1` turns the Self-Rewrite workload buffer on at start (it can be switched at run time with `POST self-rewrite/workload/config`). The legacy `QWEN38_LIVE_WEIGHTS_CAPTURE` still counts. |

Read parameters are clamped so a read cannot allocate unbounded memory: `bins` ≤ 128 in the API (and
≤ 256 inside `inspect_tensor`), `preview_h` ≤ 64, `preview_w` ≤ 128, `col_limit` ≤ 256, `search limit`
≤ 500, `tensors limit` ≤ 2000, `outliers limit` ≤ 200, `timeline limit` ≤ 500, `max_tokens` ≤ 2048
(generation itself ≤ 512), `beam` ≤ 64.

## Read-heavy calls (residual cost)

`GET /tensors` is metadata only. `GET /layers` defaults to **quick** (`quick=1`): no tensor is
dequantized and `mean_std`/`max_abs`/`max_outlier_ratio` are `null`; `quick=0` dequantizes every layer
(expensive on a large model). `GET /tensor` dequantizes the one requested tensor (it also computes
min/max/mean/std/histogram over it). `GET /diff` dequantizes every modified tensor twice (current and
original). `POST /outliers` dequantizes every entry in its scope. The dashboard should keep those
calls on demand, not on a timer.

## Known limits

- Only EXL3Block, EXL3 expert banks and plain floating tensors are editable. Packed MXFP8/MXFP4/FP8/
  NVFP4 weights are neither listed nor editable; a layer whose trunk is MXFP8 (not this profile) has
  nothing editable there.
- Edits are in process and are lost on restart unless saved as a patch; patches are whole-tensor
  snapshots, not diffs, and are stored unencrypted in the patch dir.
- The generation lock is held across compare/sweep; chat waits, and a lock a long generation holds
  for more than 30 s makes the next edit/restore/compare/sweep `409 busy`.
- `export` replaces an existing file of the same (sanitised) name in the export dir; it never deletes.
- Exports/patches of an EXL3 tensor are tied to that tensor's shape and rate; a different model's
  patch is refused at load, not converted.
- Fused-group member names are now scoped by the group (`layers.0.smqa_qkv.p0`, ...). The earlier
  discovery exposed the first bare-named group as `layers.N.p0`; a patch or tensor name saved under
  those old flat names does not match and must be re-saved (no real patches predate this fix).
- Authentication is the engine's: there is no per-user audit of who edited which tensor; the edit
  timeline is in memory only.

## Self-Rewrite: declarative recipes (`/v1/engine/weights/self-rewrite/*`)

A recipe-driven, gradient-free closed loop in the spirit of arXiv:2611.21885 (Fan et al., 2026):
pick a recipe → baseline evaluation → for each candidate value apply the recipe's **fixed** edit to
the target tensors → paired practice A/B → the best candidate is tested **once** on a reserved
holdout slice → accepted (the edits stay live and are saved as a patch when the recipe says so) or
auto-withdrawn (the baseline is put back).

**What it is not.** The model does not choose the edit: there is no agentic reasoning in this
implementation (`agentic_loop` is a recipe that combines a dense shift and a rank-1 ablation). The
layer diagnosis (`read_hidden_states`, `POST self-rewrite/probe`) does **not** read the model's hidden
states: it applies each layer's output matrix to a hash-seeded unit vector of the text, so the
"separation" and the direction are a deterministic proxy (`method: weight_conditioned_proxy` in the
answer). A recipe's `min_params_b` is informational and not enforced.

Safety rails: `embed_tokens`, the final norm and `lm_head` are never edited (`is_blocked_tensor`);
every candidate is evaluated by real generation; the holdout gate can only pass with a non-negative
delta and no regression; a failed gate withdraws the edit; every edit goes through the session's
normal backup, generation-lock and budget path (`ablate_direction`, `clip_outliers` are ordinary
session edits with an `EditRecord`).

Lock and duration: a run holds the **session lock and the generation lock** for its whole duration
(chat waits; a lock that cannot be taken in 30 s is `409 busy` and nothing changed). It generates
`len(samples) + len(values) × len(practice) + len(holdout)` times and is refused above
`MAX_EVAL_GENERATIONS` (96) before it generates. The run's snapshot of already-modified tensors is
charged to the backup budget.

| Method and path | Body / query | Answer |
|---|---|---|
| `GET self-rewrite/status` | - | paper/project links, recipe and run counts, the workload summary, the blocked rules, `probe_method`, `note`, `max_eval_generations` |
| `GET self-rewrite/recipes`, `GET self-rewrite/recipes/{id}` | - | the built-in (read-only) and custom recipes |
| `POST self-rewrite/recipes` | a recipe | saved under the recipes dir; `{ok, recipe}` |
| `POST self-rewrite/recipes/duplicate` | `{src_id, new_id, name?}` | a custom copy of a built-in |
| `DELETE self-rewrite/recipes/{id}` | - | `{ok, deleted}` (built-ins cannot be deleted) |
| `GET self-rewrite/workload` | `outcome`, `limit` (1..200) | `{summary, items}` — the buffered chat turns |
| `POST self-rewrite/workload/config` | `{enabled}` | capture on/off |
| `POST self-rewrite/workload/add` | `{prompt, response?, outcome?, reference?, tags?}` | one manual example |
| `POST self-rewrite/workload/clear`, `DELETE self-rewrite/workload/{id}` | - | forget the buffer / one sample |
| `POST self-rewrite/probe` | `{good_texts, bad_texts, layers?}` | the per-layer proxy separation (no directions) |
| `POST self-rewrite/run` | `{recipe_id, overrides?, custom_samples?, dry_run?}` | the run record (verdict, candidates, holdout pairs, probe, patch, trace) |
| `GET self-rewrite/runs` | `limit` (1..64) | the recent runs, newest first |

Access: the reads are the `dashboard` rule, every `POST`/`DELETE` is `conductor_write` (the engine's
admin token or a trusted-local caller), like the other weights routes.

Workload buffer (opt-in): with capture on, the chat hook in `server/app.py` keeps the last 200 chat
turns' last user message and answer (2000 characters each) in engine memory, and
`GET self-rewrite/workload` returns them to any caller the `dashboard` rule admits — treat it as
logging chat content and leave it off unless you want that.

Recipes: the four built-ins are read-only; custom recipes are JSON files validated on save **and on
every run override** (id pattern, operation kind, at most 8 finite values, at most 16 glob patterns,
layer bounds, holdout ratio 0.1–0.6, `max_tokens` 16–1024, http(s) links only). The built-ins' target
patterns cover the output-projection names of the families the engine serves (`*o_proj*`,
`*down_proj*`, `*smqa_wo*`, `*gdp_wo*`, `*moe_down*`, `*dense_w2*`, `*shared_w2*`) and `*dt_bias*`.
The layer proxy ranks a layer by its representative output matrix (one whose name carries an
output-projection hint, else the layer's first 2-D weight), and the rank-1 ablation uses **each
target tensor's own direction** in that tensor's output dimension. A model whose layers hold no 2-D
weight at all gets `400` from the recipes that need the diagnosis.

`--fake-engine` answers the built-in diagnostic suite's loop-prone prompts with a loop before an edit
and a clean answer after one, so a demo run on the fake engine always shows an improvement; that says
nothing about a real model.

## Tests

`tests/test_live_weights.py` (Trellis roundtrip, exact channel scaling, re-encode, patches/export,
inspect/search/outliers/compare/sweep, HTTP-shim route matching) and
`tests/test_live_weights_regressions.py` (real-runtime discovery on a `LoadedNemoChonk`-like object
and on `loader.Weights`-like `.q/.g/.t`, the generation lock across compare/sweep, session
concurrency, 1-D `400`, read clamps, export confinement and symlink escapes, read-only `GET /patches`,
quick `layers`, backup budget/snapshot refusal and release, patch rollback and duplicate names,
timeline cap, null/boolean numerics, auth rule matrix), `tests/test_self_rewrite.py` (the addon's own
tests: blocked tensors, ablation/clip and restore, the ring buffer, recipe CRUD, accept/withdraw, the
HTTP routes) and `tests/test_self_rewrite_hardening.py` (the port's rails: the whole run under the
generation and session locks, a busy lock, a no-op clip leaving nothing behind, argument and override
validation, http(s)-only links, the proxy note and clamps, the routes, the renamed environment). All
run CPU-only on synthetic 128x128 EXL3 blocks; no weights are loaded.
