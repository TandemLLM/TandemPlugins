// Client for the Live Weights plugin's routes, relayed by TandemApp's Lab
// (`/v1/engine/lab/live-weights/*`). Vendored from TandemApp's dashboard/src/api/weights.ts: the
// prefix changed, and the dashboard's backend selector is gone (the Lab serves the engine it runs
// on, so there is one).

import { request } from './client';

// The server refuses a session write whose body is not declared JSON (415 json_only), so every
// POST below says so; a browser would otherwise send a string body as text/plain.
const JSON_HEADERS = { 'Content-Type': 'application/json' };

// The studio's own ids are user-facing; the engine contract (TandemEngine engine/live_weights.py
// apply_edit/search_values/list_tensors) takes scope cell/row/col/block/tensor — a row range is
// row with row_end, a column range col with col_end, one element cell — and narrows its tensor
// list only for format exl3/plain. Map both here, at the wire edge, for every caller.
export function engineScope(scope: string): string {
  if (scope === 'element') return 'cell';
  if (scope === 'row_range') return 'row';
  if (scope === 'col_range') return 'col';
  return scope;
}

export function engineFormat(format: string): string {
  return format === 'tensor' ? 'plain' : format;
}

/** A recipe's paper/reference link, when it is safe to put in an `href`: an http(s) URL, else null
 *  (a `javascript:` link from a custom recipe would run in the reader's session). */
export function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value, 'https://invalid.local');
    return u.protocol === 'http:' || u.protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

export type WeightsTab = 'self-rewrite' | 'editor' | 'compare' | 'layers' | 'outliers' | 'diff' | 'patches';

export interface WeightsBackend {
  id: string;
  label: string;
  kind: string;
  url: string;
  state: string;
}

export interface WeightsStatus {
  model: string;
  ready: boolean;
  total_tensors: number;
  exl3_tensors: number;
  plain_tensors: number;
  modified_tensors: number;
  modified_names: string[];
  total_bytes: number;
  num_layers: number;
  num_experts: number;
  exl3_rates: number[];
  timeline_count: number;
}

export interface TensorSummary {
  name: string;
  kind: 'exl3' | 'tensor';
  format: string;
  shape: number[];
  dtype: string;
  kb: number | null;
  bpw: number | null;
  nbytes: number;
  layer: number | null;
  component: string;
  expert_id: number | null;
  modified: boolean;
}

export interface TensorListResponse {
  total: number;
  offset: number;
  limit: number;
  tensors: TensorSummary[];
}

export interface TensorStats {
  min: number;
  max: number;
  mean: number;
  std: number;
  abs_max: number;
  l2: number;
  zero_frac: number;
  outlier_ratio: number;
}

export interface TensorInspection extends TensorSummary {
  rows: number;
  cols: number;
  stats: TensorStats;
  histogram: { counts: number[]; edges: number[] };
  heatmap: { rows: number; cols: number; min: number; max: number; data: number[][] };
  row_slice: {
    row: number;
    col_offset: number;
    col_end: number;
    values: number[];
    original: number[] | null;
  };
  diff: {
    max_abs_diff: number;
    rmse: number;
    changed_elements: number;
    total_elements: number;
  } | null;
  scales: {
    kb: number;
    bpw: number;
    suh_min: number;
    suh_max: number;
    suh_abs_mean: number;
    svh_min: number;
    svh_max: number;
    svh_abs_mean: number;
    suh_spark: number[];
    svh_spark: number[];
  } | null;
}

export interface SearchHit {
  row: number;
  col: number;
  value: number;
}

export interface SearchResponse {
  tensor: string;
  mode: string;
  total_hits: number;
  hits: SearchHit[];
}

export interface EditEvent {
  id: number;
  ts: number;
  tensor: string;
  op: string;
  scope: string;
  params: Record<string, unknown>;
  affected: number;
  quant_error: {
    mode?: string;
    rmse?: number;
    max_abs?: number;
    tiles_reencoded?: number;
  };
}

export interface EditResponse {
  ok: boolean;
  edit: EditEvent;
  modified_tensors: number;
}

export interface RestoreResponse {
  ok: boolean;
  restored: string[];
  restored_count: number;
  remaining_modified: number;
}

export interface DiffItem extends TensorSummary {
  max_abs_diff: number;
  rmse: number;
  l2_diff: number;
  changed_elements: number;
  total_elements: number;
}

export interface DiffResponse {
  modified_count: number;
  tensors: DiffItem[];
}

export interface TimelineResponse {
  total: number;
  events: EditEvent[];
}

export interface LayerTrack {
  layer: number;
  tensor_count: number;
  modified_count: number;
  mean_bpw: number | null;
  mean_std: number | null;
  max_abs: number | null;
  max_outlier_ratio: number | null;
  components: Record<string, number>;
}

export interface LayerTracksResponse {
  num_layers: number;
  tracks: LayerTrack[];
}

export interface OutlierItem {
  tensor: string;
  layer: number | null;
  component: string;
  format: string;
  std: number;
  max_abs: number;
  outlier_ratio: number;
  outlier_count: number;
  peak_row: number;
  peak_col: number;
  peak_value: number;
}

export interface OutlierScanResponse {
  threshold_sigma: number;
  total_flagged: number;
  outliers: OutlierItem[];
}

export interface PromptRun {
  text: string;
  tokens: number;
  elapsed_ms: number;
}

export interface CompareResponse {
  prompt: string;
  has_edits: boolean;
  modified_tensors?: string[];
  original: PromptRun;
  edited: PromptRun;
  changed: boolean;
}

export interface SweepPoint extends PromptRun {
  strength: number;
}

export interface SweepResponse {
  tensor: string;
  prompt: string;
  scope: string;
  results: SweepPoint[];
}

export interface PatchMeta {
  name: string;
  description: string;
  model: string;
  created_at: number;
  tensor_count: number;
  tensors: string[];
  bytes: number;
}

export interface PatchListResponse {
  patches: PatchMeta[];
}

export interface ExportResponse {
  ok: boolean;
  path: string;
  tensor_count: number;
  bytes: number;
}

export interface SelfRewriteRecipe {
  id: string;
  name: string;
  builtin: boolean;
  category: string;
  summary: string;
  paper_url: string;
  reference_url: string;
  min_params_b: number;
  tags: string[];
  signal: {
    source: string;
    good_outcomes: string[];
    bad_outcomes: string[];
    max_examples: number;
  };
  target: {
    tensor_patterns: string[];
    layer_min: number;
    layer_max: number | null;
    fallback_to_output_proj: boolean;
  };
  operation: {
    kind: 'shift_dense' | 'ablate_direction' | 'clip_outliers' | 'scale_svh' | 'scale_suh' | 'agentic_loop';
    values: number[];
    top_k_layers: number | null;
    max_passes?: number;
  };
  gate: {
    holdout_ratio: number;
    min_holdout_delta: number;
    max_regressions: number;
    max_tokens: number;
    auto_save_patch: boolean;
    auto_withdraw_on_fail: boolean;
  };
}

export interface WorkloadSummary {
  enabled: boolean;
  count: number;
  max_items: number;
  counts: Record<string, number>;
}

export interface WorkloadSample {
  id: number;
  ts: number;
  prompt: string;
  response: string;
  outcome: string;
  finish_reason: string;
  tokens: number;
  argloop: boolean;
  reference: string;
  tags: string[];
}

export interface SelfRewriteStatus {
  paper_url: string;
  project_url: string;
  recipes_count: number;
  runs_count: number;
  workload: WorkloadSummary;
  blocked_rules: string[];
  /** what the layer diagnosis really is (a weight-conditioned proxy, not hidden states) */
  probe_method?: string;
  note?: string;
  max_eval_generations?: number;
}

export interface SelfRewriteProbeLayer {
  layer: number;
  hidden_dim: number;
  separation_norm: number;
  cosine_sim: number;
  output_tensors: string[];
}

export interface SelfRewriteRun {
  id: number;
  ts: number;
  elapsed_ms: number;
  recipe_id: string;
  recipe_name: string;
  operation_kind: string;
  source: string;
  verdict: 'accepted' | 'withdrawn' | 'dry_run_pass' | 'dry_run_fail';
  passed_gate: boolean;
  best_value: number;
  targets: string[];
  baseline: { practice_score: number; holdout_score: number };
  holdout: {
    score: number;
    delta: number;
    improved: number;
    regressed: number;
    pairs: { prompt: string; before: string; after: string; before_score: number; after_score: number }[];
  };
  candidates: {
    value: number;
    edits_count: number;
    practice_score: number;
    practice_delta: number;
    improved: number;
    regressed: number;
  }[];
  probe: {
    method?: string;
    note?: string;
    good_count: number;
    bad_count: number;
    top_layer: number | null;
    layers: SelfRewriteProbeLayer[];
  } | null;
  patch_saved: string | null;
  trace: string[];
}

function qUrl(path: string, backend?: string | null, params?: Record<string, string | number | boolean | null | undefined>): string {
  const qs = new URLSearchParams();
  void backend;                                   // one engine: the one the Lab runs on
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== null && v !== undefined && v !== '') qs.set(k, String(v));
    }
  }
  const s = qs.toString();
  return `/v1/engine/lab/live-weights${path}${s ? `?${s}` : ''}`;
}

export const weightsApi = {
  backends(): Promise<{ backends: WeightsBackend[] }> {
    return Promise.resolve({ backends: [{ id: 'lab', label: 'This engine', kind: 'tandemllm', url: '', state: 'ready' }] });
  },
  status(backend?: string | null): Promise<WeightsStatus> {
    return request(qUrl('/status', backend));
  },
  listTensors(
    backend: string | null | undefined,
    opts: {
      q?: string;
      layer?: number | null;
      component?: string | null;
      format?: string | null;
      modified?: boolean;
      expert?: number | null;
      limit?: number;
      offset?: number;
    } = {},
  ): Promise<TensorListResponse> {
    return request(
      qUrl('/tensors', backend, {
        q: opts.q,
        layer: opts.layer,
        component: opts.component,
        format: opts.format ? engineFormat(opts.format) : null,
        modified: opts.modified ? 1 : undefined,
        expert: opts.expert,
        limit: opts.limit ?? 500,
        offset: opts.offset ?? 0,
      }),
    );
  },
  inspectTensor(
    backend: string | null | undefined,
    name: string,
    opts: { row?: number; col_offset?: number; col_limit?: number; preview_h?: number; preview_w?: number } = {},
  ): Promise<TensorInspection> {
    return request(
      qUrl('/tensor', backend, {
        name,
        row: opts.row ?? 0,
        col_offset: opts.col_offset ?? 0,
        col_limit: opts.col_limit ?? 64,
        preview_h: opts.preview_h ?? 40,
        preview_w: opts.preview_w ?? 64,
      }),
    );
  },
  searchValues(
    backend: string | null | undefined,
    body: { name: string; mode: string; value: number; value_hi?: number | null; limit?: number },
  ): Promise<SearchResponse> {
    return request(qUrl('/search', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  },
  applyEdit(
    backend: string | null | undefined,
    body: {
      name: string;
      op: string;
      scope: string;
      value?: number;
      row?: number;
      col?: number;
      row_end?: number | null;
      col_end?: number | null;
      seed?: number | null;
      source_tensor?: string | null;
    },
  ): Promise<EditResponse> {
    return request(qUrl('/edit', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ ...body, scope: engineScope(body.scope) }) });
  },
  restore(
    backend: string | null | undefined,
    body: { tensor?: string; layer?: number; all?: boolean },
  ): Promise<RestoreResponse> {
    return request(qUrl('/restore', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  },
  diff(backend?: string | null): Promise<DiffResponse> {
    return request(qUrl('/diff', backend));
  },
  timeline(backend?: string | null, limit = 200): Promise<TimelineResponse> {
    return request(qUrl('/timeline', backend, { limit }));
  },
  layerTracks(backend?: string | null, quick = true): Promise<LayerTracksResponse> {
    return request(qUrl('/layers', backend, { quick: quick ? 1 : 0 }));
  },
  outlierScan(
    backend: string | null | undefined,
    body: { layer?: number | null; component?: string | null; threshold_sigma?: number; limit?: number },
  ): Promise<OutlierScanResponse> {
    return request(qUrl('/outliers', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  },
  compare(
    backend: string | null | undefined,
    body: { prompt: string; system?: string; max_tokens?: number; temperature?: number },
  ): Promise<CompareResponse> {
    return request(qUrl('/compare', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  },
  sweep(
    backend: string | null | undefined,
    body: {
      name: string;
      prompt: string;
      strengths: number[];
      scope?: string;
      row?: number;
      row_end?: number | null;
      max_tokens?: number;
    },
  ): Promise<SweepResponse> {
    return request(qUrl('/sweep', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ ...body, scope: engineScope(body.scope ?? 'tensor') }) });
  },
  listPatches(backend?: string | null): Promise<PatchListResponse> {
    return request(qUrl('/patches', backend));
  },
  savePatch(
    backend: string | null | undefined,
    body: { name: string; description?: string },
  ): Promise<{ ok: boolean; patch: PatchMeta }> {
    return request(qUrl('/patches/save', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  },
  loadPatch(
    backend: string | null | undefined,
    name: string,
  ): Promise<{ ok: boolean; patch: string; applied: string[]; applied_count: number }> {
    return request(qUrl('/patches/load', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name }) });
  },
  deletePatch(backend: string | null | undefined, name: string): Promise<{ ok: boolean; deleted: string }> {
    return request(qUrl(`/patches/${encodeURIComponent(name)}`, backend), { method: 'DELETE' });
  },
  exportSafetensors(
    backend: string | null | undefined,
    body: { path: string; modified_only?: boolean },
  ): Promise<ExportResponse> {
    return request(qUrl('/export', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  },

  // ---- Self-Rewriting & Declarative Recipes ----
  srStatus(backend?: string | null): Promise<SelfRewriteStatus> {
    return request(qUrl('/self-rewrite/status', backend));
  },
  srListRecipes(backend?: string | null): Promise<{ recipes: SelfRewriteRecipe[] }> {
    return request(qUrl('/self-rewrite/recipes', backend));
  },
  srSaveRecipe(
    backend: string | null | undefined,
    recipe: SelfRewriteRecipe,
  ): Promise<{ ok: boolean; recipe: SelfRewriteRecipe }> {
    return request(qUrl('/self-rewrite/recipes', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(recipe) });
  },
  srDuplicateRecipe(
    backend: string | null | undefined,
    body: { src_id: string; new_id: string; name?: string },
  ): Promise<{ ok: boolean; recipe: SelfRewriteRecipe }> {
    return request(qUrl('/self-rewrite/recipes/duplicate', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  },
  srDeleteRecipe(backend: string | null | undefined, id: string): Promise<{ ok: boolean; deleted: string }> {
    return request(qUrl(`/self-rewrite/recipes/${encodeURIComponent(id)}`, backend), { method: 'DELETE' });
  },
  srWorkload(backend?: string | null, limit = 100): Promise<{ summary: WorkloadSummary; items: WorkloadSample[] }> {
    return request(qUrl('/self-rewrite/workload', backend, { limit }));
  },
  srSetWorkloadCapture(
    backend: string | null | undefined,
    enabled: boolean,
  ): Promise<{ ok: boolean; summary: WorkloadSummary }> {
    return request(qUrl('/self-rewrite/workload/config', backend), {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled }),
    });
  },
  srAddWorkloadSample(
    backend: string | null | undefined,
    body: { prompt: string; response?: string; outcome?: string; reference?: string; tags?: string[] },
  ): Promise<{ ok: boolean; item: WorkloadSample; summary: WorkloadSummary }> {
    return request(qUrl('/self-rewrite/workload/add', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  },
  srClearWorkload(backend?: string | null): Promise<{ ok: boolean; cleared: number; summary: WorkloadSummary }> {
    return request(qUrl('/self-rewrite/workload/clear', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({}) });
  },
  srDeleteWorkloadSample(
    backend: string | null | undefined,
    id: number,
  ): Promise<{ ok: boolean; summary: WorkloadSummary }> {
    return request(qUrl(`/self-rewrite/workload/${id}`, backend), { method: 'DELETE' });
  },
  srRunRecipe(
    backend: string | null | undefined,
    body: { recipe_id: string; overrides?: Record<string, unknown>; dry_run?: boolean },
  ): Promise<SelfRewriteRun> {
    return request(qUrl('/self-rewrite/run', backend), { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  },
  srListRuns(backend?: string | null, limit = 30): Promise<{ runs: SelfRewriteRun[] }> {
    return request(qUrl('/self-rewrite/runs', backend, { limit }));
  },
};
