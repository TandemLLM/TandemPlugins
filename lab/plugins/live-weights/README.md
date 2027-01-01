# Live Weights

Edit the weights of the model that is running, in place, without a reload: the live surgery room.
The plugin finds every editable tensor of the loaded model (EXL3 blocks, fused groups, expert banks
and plain tensors), edits it under a backup, shows the diff and a timeline, runs an A/B compare and
a strength sweep through the engine, and saves and loads patches. A self-rewrite addon proposes
edits from declarative recipes and withdraws them when a holdout check regresses.

## Requirements

- TandemEngine 0.26 or newer, with a model that has editable weights (the session lists them; an
  engine with none shows an empty list).
- The Lab host, which loads this plugin's modules inside the engine when it is enabled.

## Using it

Install it, press Enable (hot: no restart), open the panel from the Lab page. An edit applies to
the next request. **Restore** puts the original bytes back, bit for bit.

- Every mutation takes the engine's single-sequence lock, so an edit never lands in the middle of a
  generation.
- Backups are in memory (8 GiB by default, `TANDEM_LIVE_WEIGHTS_BACKUP_GB`). An edit is lost on
  restart unless it was saved as a patch or exported.
- Patches, exports and recipes live under `<TANDEM_LAB_DIR>/live-weights/`.
- Every route needs the Lab's write rule (`lab_write`): an administrator or the owner.
- Self-rewrite recipes never edit the embedding, the final norm or the output head, and roll back
  on a holdout regression.

## The chat watch (opt-in)

With `TANDEM_LAB_LW_WATCH_CHAT=1` in the engine's environment before the plugin is enabled, the
plugin also feeds the self-rewrite workload from live chat: it owns the engine's `plan` hook, the
only way to hear when a request finishes. The Lab then refuses a second plugin that owns `plan`.
Each turn is recorded with its prompt, outcome (a length finish, the argument-loop guard), token
count and, when the engine's transcript writer keeps them, the answer's ids.

## What it reaches into

This is a deep plugin: its modules import the engine's EXL3 block type, its sampler and the running
app's `generate_stream`. An engine update can break it until the plugin is updated, which is why
the manifest pins the engine version. An import failure is a load error; nothing is patched, so
there is nothing to revert.

## Routes

All under `/v1/lab/live-weights/`:

    GET  status | tensors | tensor | diff | timeline | layers | patches
    POST search | edit | restore | outliers | compare | sweep | clip | export
    POST patches/save | patches/load        DELETE patches/{name}
    GET  self-rewrite/{status,recipes,workload,runs}
    POST self-rewrite/{recipes,recipes/duplicate,workload/config,workload/add,workload/clear,probe,run}

`docs/live-weights.md` describes every route and parameter; `skills/live-weights-surgery/SKILL.md` is
the working procedure for an agent that drives the plugin.

## The panel

`app/panel.js` is the studio, built from `app/src` into one ES module (lit and the dashboard's
stylesheets inside it) that the Lab page loads as `<lab-live-weights>`:

    TANDEMAPP=/path/to/TandemApp ./app/build.sh

`app/src` holds the studio's sources (vendored from TandemApp's dashboard) with small stand-ins for
the dashboard's session, router and HTTP client. Rebuilding needs a TandemApp checkout with
`npm ci` run in `dashboard/`; nothing is linked or copied into the plugin.

## Tests

    python3 -m pytest -q tests            # on CPU, against a TandemEngine checkout
    python3 tests/verify.py --engine http://127.0.0.1:8120    # on a running engine, through the Lab host
