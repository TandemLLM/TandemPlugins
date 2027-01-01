// <qse-self-rewrite>: Self-Rewriting LLMs & Declarative Recipes tab inside Live Weights.
// A recipe-driven version of the gradient-free closed-loop workflow of Fan et al.
// (arXiv:2611.21885): pick a recipe -> paired practice sweep -> reserved holdout gate ->
// keep (as a patch) or auto-withdraw. The edit operators are fixed by the recipe and the layer
// diagnosis is a weight-conditioned proxy (not the model's hidden states); see the engine's
// docs/live-weights.md. Every write needs the weights:write permission (admin or owner).

// Vendored from TandemApp's dashboard/src/views/self-rewrite.ts for the Lab plugin's panel; see
// weights.ts beside it for the stand-ins.

import { html, nothing, type TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { describeError } from './client';
import { auth, can, type Me } from './auth';
import {
  weightsApi,
  safeExternalUrl,
  type SelfRewriteRecipe,
  type SelfRewriteRun,
  type SelfRewriteStatus,
  type WorkloadSample,
  type WorkloadSummary,
} from './api';
import { LightElement } from './base';

const READ_ONLY = 'Read-only: running a recipe, the workload buffer and recipe edits need the weights:write permission (admin or owner).';

const OP_KINDS: { id: SelfRewriteRecipe['operation']['kind']; label: string }[] = [
  { id: 'shift_dense', label: 'Dense Shift (+value, e.g. GDN dt_bias)' },
  { id: 'ablate_direction', label: 'Rank-1 Direction Ablation (W - a u u^T W)' },
  { id: 'clip_outliers', label: 'Outlier Row Clipping (sigma * std)' },
  { id: 'scale_svh', label: 'Exact EXL3 Output Scale (svh)' },
  { id: 'scale_suh', label: 'Exact EXL3 Input Scale (suh)' },
  { id: 'agentic_loop', label: 'Recipe loop: shift + rank-1 ablation (fixed operators)' },
];

function emptyCustomRecipe(): SelfRewriteRecipe {
  return {
    id: `custom_recipe_${Date.now().toString(36).slice(-4)}`,
    name: 'My Custom Weight Recipe',
    builtin: false,
    category: 'custom',
    summary: 'Custom gradient-free EXL3 weight recipe gated by a reserved paired holdout test.',
    paper_url: 'https://arxiv.org/abs/2611.21885',
    reference_url: 'https://www.jiajunfan.com/projects/self-rewriting/',
    min_params_b: 4,
    tags: ['custom'],
    signal: {
      source: 'auto',
      good_outcomes: ['ok', 'manual_good'],
      bad_outcomes: ['truncated', 'looped', 'error', 'manual_bad'],
      max_examples: 24,
    },
    target: {
      tensor_patterns: ['*self_attn.o_proj*', '*down_proj*'],
      layer_min: 0,
      layer_max: null,
      fallback_to_output_proj: true,
    },
    operation: {
      kind: 'ablate_direction',
      values: [0.05, 0.1, 0.2],
      top_k_layers: 1,
    },
    gate: {
      holdout_ratio: 0.34,
      min_holdout_delta: 0.01,
      max_regressions: 0,
      max_tokens: 96,
      auto_save_patch: true,
      auto_withdraw_on_fail: true,
    },
  };
}

@customElement('qse-self-rewrite')
export class QseSelfRewrite extends LightElement {
  @property({ type: String }) backend: string | null = null;

  @state() private mode: 'autopilot' | 'advanced' = 'autopilot';
  @state() private status: SelfRewriteStatus | null = null;
  @state() private recipes: SelfRewriteRecipe[] = [];
  @state() private selectedRecipeId: string = 'gdn_dt_bias_loop_fix';
  @state() private workloadSummary: WorkloadSummary | null = null;
  @state() private workloadItems: WorkloadSample[] = [];
  @state() private runs: SelfRewriteRun[] = [];
  @state() private activeRun: SelfRewriteRun | null = null;

  @state() private loading = false;
  @state() private running = false;
  @state() private busyMsg = '';
  @state() private banner: { kind: 'ok' | 'err'; text: string } | null = null;
  @state() private me: Me | null = null;

  /** a run, the workload buffer and recipe edits need weights:write (admin/owner) */
  private get canWrite(): boolean {
    return can(this.me, 'weights:write');
  }

  // Quick workload sample form
  @state() private showAddSample = false;
  @state() private samplePrompt = '';
  @state() private sampleReference = '';
  @state() private sampleOutcome = 'truncated';

  // Recipe editor modal/drawer state
  @state() private editorOpen = false;
  @state() private editorMode: 'form' | 'json' = 'form';
  @state() private draftRecipe: SelfRewriteRecipe | null = null;
  @state() private draftJson = '';

  // Inline Advanced overrides for current run
  @state() private overrideValues = '';
  @state() private overridePatterns = '';
  @state() private overrideLayerMin = '';
  @state() private overrideLayerMax = '';
  @state() private overrideMinDelta = '';

  connectedCallback(): void {
    super.connectedCallback();
    void auth
      .me()
      .then((me) => {
        this.me = me;
      })
      .catch(() => {
        this.me = null;
      });
    void this.refreshAll();
  }

  updated(changed: Map<string, unknown>): void {
    if (changed.has('backend') && changed.get('backend') !== undefined) {
      void this.refreshAll();
    }
  }

  private notifyWeightsChanged(): void {
    this.dispatchEvent(new CustomEvent('weights-changed', { bubbles: true, composed: true }));
  }

  private openPatchesTab(): void {
    this.dispatchEvent(new CustomEvent('open-tab', { detail: 'patches', bubbles: true, composed: true }));
  }

  private async refreshAll(): Promise<void> {
    this.loading = true;
    try {
      const [st, recRes, wbRes, runsRes] = await Promise.all([
        weightsApi.srStatus(this.backend),
        weightsApi.srListRecipes(this.backend),
        weightsApi.srWorkload(this.backend, 60),
        weightsApi.srListRuns(this.backend, 20),
      ]);
      this.status = st;
      this.recipes = recRes.recipes;
      this.workloadSummary = wbRes.summary;
      this.workloadItems = wbRes.items;
      this.runs = runsRes.runs;
      if (!this.activeRun && runsRes.runs.length > 0) {
        this.activeRun = runsRes.runs[0];
      }
      if (!this.recipes.some((r) => r.id === this.selectedRecipeId) && this.recipes.length > 0) {
        this.selectedRecipeId = this.recipes[0].id;
      }
      this.syncOverridePlaceholders();
    } catch (e) {
      this.banner = { kind: 'err', text: describeError(e).message };
    } finally {
      this.loading = false;
    }
  }

  private get selectedRecipe(): SelfRewriteRecipe | undefined {
    return this.recipes.find((r) => r.id === this.selectedRecipeId);
  }

  private syncOverridePlaceholders(): void {
    const r = this.selectedRecipe;
    if (!r) return;
    this.overrideValues = r.operation.values.join(', ');
    this.overridePatterns = r.target.tensor_patterns.join(', ');
    this.overrideLayerMin = String(r.target.layer_min ?? 0);
    this.overrideLayerMax = r.target.layer_max != null ? String(r.target.layer_max) : '';
    this.overrideMinDelta = String(r.gate.min_holdout_delta);
  }

  private selectRecipe(id: string): void {
    this.selectedRecipeId = id;
    this.syncOverridePlaceholders();
  }

  private async toggleCapture(): Promise<void> {
    if (!this.workloadSummary) return;
    if (!this.canWrite) {
      this.banner = { kind: 'err', text: READ_ONLY };
      return;
    }
    try {
      const res = await weightsApi.srSetWorkloadCapture(this.backend, !this.workloadSummary.enabled);
      this.workloadSummary = res.summary;
      this.banner = {
        kind: 'ok',
        text: res.summary.enabled
          ? 'Passive workload capture enabled (0 extra VRAM, opt-in ring buffer).'
          : 'Passive workload capture paused.',
      };
    } catch (e) {
      this.banner = { kind: 'err', text: describeError(e).message };
    }
  }

  private async addSample(): Promise<void> {
    if (!this.samplePrompt.trim()) return;
    if (!this.canWrite) {
      this.banner = { kind: 'err', text: READ_ONLY };
      return;
    }
    try {
      const res = await weightsApi.srAddWorkloadSample(this.backend, {
        prompt: this.samplePrompt.trim(),
        outcome: this.sampleOutcome,
        reference: this.sampleReference.trim(),
      });
      this.workloadSummary = res.summary;
      this.workloadItems = [res.item, ...this.workloadItems];
      this.samplePrompt = '';
      this.sampleReference = '';
      this.showAddSample = false;
      this.banner = { kind: 'ok', text: 'Added example to workload buffer.' };
    } catch (e) {
      this.banner = { kind: 'err', text: describeError(e).message };
    }
  }

  private async clearWorkload(): Promise<void> {
    if (!this.canWrite) {
      this.banner = { kind: 'err', text: READ_ONLY };
      return;
    }
    try {
      const res = await weightsApi.srClearWorkload(this.backend);
      this.workloadSummary = res.summary;
      this.workloadItems = [];
      this.banner = { kind: 'ok', text: `Cleared ${res.cleared} workload sample(s).` };
    } catch (e) {
      this.banner = { kind: 'err', text: describeError(e).message };
    }
  }

  private async runSelected(dryRun = false): Promise<void> {
    const r = this.selectedRecipe;
    if (!r) return;
    if (!this.canWrite) {
      this.banner = { kind: 'err', text: READ_ONLY };
      return;
    }
    this.running = true;
    this.busyMsg = dryRun ? `Dry-running "${r.name}"...` : `Running "${r.name}" with paired holdout gate...`;
    this.banner = null;
    try {
      const overrides: Record<string, unknown> = {};
      if (this.mode === 'advanced') {
        const vals = this.overrideValues
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n));
        if (vals.length > 0) overrides.operation = { values: vals };
        const pats = this.overridePatterns
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const lmin = Number(this.overrideLayerMin);
        const lmax = this.overrideLayerMax.trim() === '' ? null : Number(this.overrideLayerMax);
        overrides.target = {
          ...(pats.length > 0 ? { tensor_patterns: pats } : {}),
          ...(Number.isFinite(lmin) ? { layer_min: lmin } : {}),
          layer_max: lmax != null && Number.isFinite(lmax) ? lmax : null,
        };
        const md = Number(this.overrideMinDelta);
        if (Number.isFinite(md)) overrides.gate = { min_holdout_delta: md };
      }

      const run = await weightsApi.srRunRecipe(this.backend, {
        recipe_id: r.id,
        overrides: Object.keys(overrides).length > 0 ? overrides : undefined,
        dry_run: dryRun,
      });
      this.activeRun = run;
      this.runs = [run, ...this.runs];
      this.banner = {
        kind: run.passed_gate ? 'ok' : 'err',
        text: run.passed_gate
          ? `${dryRun ? 'Dry-run passed' : 'Self-Rewrite ACCEPTED'}: holdout delta ${run.holdout.delta >= 0 ? '+' : ''}${run.holdout.delta.toFixed(3)}${run.patch_saved ? ` (saved patch "${run.patch_saved}")` : ''}.`
          : `Holdout gate failed (delta ${run.holdout.delta >= 0 ? '+' : ''}${run.holdout.delta.toFixed(3)}). Auto-withdrew edit bit-for-bit.`,
      };
      this.notifyWeightsChanged();
    } catch (e) {
      this.banner = { kind: 'err', text: describeError(e).message };
    } finally {
      this.running = false;
      this.busyMsg = '';
    }
  }

  private openNewRecipe(): void {
    const fresh = emptyCustomRecipe();
    this.draftRecipe = fresh;
    this.draftJson = JSON.stringify(fresh, null, 2);
    this.editorMode = 'form';
    this.editorOpen = true;
  }

  private openEditRecipe(r: SelfRewriteRecipe): void {
    const clone: SelfRewriteRecipe = JSON.parse(JSON.stringify(r));
    if (clone.builtin) {
      clone.id = `${clone.id}_custom`;
      clone.name = `${clone.name} (Custom)`;
      clone.builtin = false;
      clone.tags = [...clone.tags.filter((t) => t !== 'paper-default'), 'custom'];
    }
    this.draftRecipe = clone;
    this.draftJson = JSON.stringify(clone, null, 2);
    this.editorMode = 'form';
    this.editorOpen = true;
  }

  private async saveDraftRecipe(): Promise<void> {
    if (!this.draftRecipe) return;
    if (!this.canWrite) {
      this.banner = { kind: 'err', text: READ_ONLY };
      return;
    }
    try {
      const payload: SelfRewriteRecipe =
        this.editorMode === 'json' ? (JSON.parse(this.draftJson) as SelfRewriteRecipe) : this.draftRecipe;
      const res = await weightsApi.srSaveRecipe(this.backend, payload);
      this.editorOpen = false;
      this.draftRecipe = null;
      await this.refreshAll();
      this.selectRecipe(res.recipe.id);
      this.banner = { kind: 'ok', text: `Saved custom recipe "${res.recipe.name}".` };
    } catch (e) {
      this.banner = { kind: 'err', text: describeError(e).message };
    }
  }

  private async deleteCustomRecipe(r: SelfRewriteRecipe): Promise<void> {
    if (r.builtin) return;
    if (!this.canWrite) {
      this.banner = { kind: 'err', text: READ_ONLY };
      return;
    }
    try {
      await weightsApi.srDeleteRecipe(this.backend, r.id);
      await this.refreshAll();
      this.banner = { kind: 'ok', text: `Deleted custom recipe "${r.name}".` };
    } catch (e) {
      this.banner = { kind: 'err', text: describeError(e).message };
    }
  }

  private async rollbackAll(): Promise<void> {
    if (!this.canWrite) {
      this.banner = { kind: 'err', text: READ_ONLY };
      return;
    }
    try {
      const res = await weightsApi.restore(this.backend, { all: true });
      this.banner = { kind: 'ok', text: `Rolled back ${res.restored_count} modified tensor(s) to original EXL3 weights.` };
      this.notifyWeightsChanged();
    } catch (e) {
      this.banner = { kind: 'err', text: describeError(e).message };
    }
  }

  private renderRecipeEditor(): TemplateResult | typeof nothing {
    if (!this.editorOpen || !this.draftRecipe) return nothing;
    const d = this.draftRecipe;
    const setDraft = (patch: Partial<SelfRewriteRecipe>) => {
      this.draftRecipe = { ...d, ...patch };
      this.draftJson = JSON.stringify(this.draftRecipe, null, 2);
    };

    return html`
      <div class="lw-card lw-sr-editor">
        <div class="lw-row-between">
          <div>
            <strong>${d.builtin ? 'Fork Built-in Recipe' : 'Recipe Editor'}</strong>
            <span class="lw-muted"> — declarative JSON schema (no arbitrary Python execution)</span>
          </div>
          <div class="lw-row">
            <button
              class="lw-btn ${this.editorMode === 'form' ? 'lw-btn-primary' : ''}"
              @click=${() => {
                if (this.editorMode === 'json') {
                  try {
                    this.draftRecipe = JSON.parse(this.draftJson) as SelfRewriteRecipe;
                  } catch {
                    // keep current form draft if JSON invalid
                  }
                }
                this.editorMode = 'form';
              }}
            >Form</button>
            <button
              class="lw-btn ${this.editorMode === 'json' ? 'lw-btn-primary' : ''}"
              @click=${() => {
                this.draftJson = JSON.stringify(this.draftRecipe, null, 2);
                this.editorMode = 'json';
              }}
            >Raw JSON</button>
            <button class="lw-btn" @click=${() => { this.editorOpen = false; }}>Close</button>
          </div>
        </div>

        ${this.editorMode === 'json'
          ? html`
              <textarea
                class="lw-sr-json"
                rows="18"
                .value=${this.draftJson}
                @input=${(e: Event) => {
                  this.draftJson = (e.target as HTMLTextAreaElement).value;
                }}
              ></textarea>
            `
          : html`
              <div class="lw-sr-form-grid">
                <label>
                  <span>Recipe ID</span>
                  <input .value=${d.id} @input=${(e: Event) => setDraft({ id: (e.target as HTMLInputElement).value })} />
                </label>
                <label>
                  <span>Name</span>
                  <input .value=${d.name} @input=${(e: Event) => setDraft({ name: (e.target as HTMLInputElement).value })} />
                </label>
                <label>
                  <span>Operation</span>
                  <select
                    .value=${d.operation.kind}
                    @change=${(e: Event) =>
                      setDraft({
                        operation: {
                          ...d.operation,
                          kind: (e.target as HTMLSelectElement).value as SelfRewriteRecipe['operation']['kind'],
                        },
                      })}
                  >
                    ${OP_KINDS.map((o) => html`<option value=${o.id} ?selected=${d.operation.kind === o.id}>${o.label}</option>`)}
                  </select>
                </label>
                <label>
                  <span>Sweep Values (comma-separated)</span>
                  <input
                    .value=${d.operation.values.join(', ')}
                    @input=${(e: Event) => {
                      const vals = (e.target as HTMLInputElement).value
                        .split(',')
                        .map((s) => Number(s.trim()))
                        .filter((n) => Number.isFinite(n));
                      if (vals.length > 0) setDraft({ operation: { ...d.operation, values: vals } });
                    }}
                  />
                </label>
                <label>
                  <span>Target Tensor Globs</span>
                  <input
                    .value=${d.target.tensor_patterns.join(', ')}
                    @input=${(e: Event) =>
                      setDraft({
                        target: {
                          ...d.target,
                          tensor_patterns: (e.target as HTMLInputElement).value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        },
                      })}
                  />
                </label>
                <label>
                  <span>Min Holdout Delta (Gate)</span>
                  <input
                    type="number"
                    step="0.01"
                    .value=${String(d.gate.min_holdout_delta)}
                    @input=${(e: Event) =>
                      setDraft({ gate: { ...d.gate, min_holdout_delta: Number((e.target as HTMLInputElement).value) || 0 } })}
                  />
                </label>
                <label>
                  <span>Paper URL (optional)</span>
                  <input
                    .value=${d.paper_url}
                    @input=${(e: Event) => setDraft({ paper_url: (e.target as HTMLInputElement).value })}
                  />
                </label>
                <label>
                  <span>Project / Reference URL (optional)</span>
                  <input
                    .value=${d.reference_url}
                    @input=${(e: Event) => setDraft({ reference_url: (e.target as HTMLInputElement).value })}
                  />
                </label>
              </div>
              <label class="lw-sr-full">
                <span>Summary</span>
                <textarea
                  rows="2"
                  .value=${d.summary}
                  @input=${(e: Event) => setDraft({ summary: (e.target as HTMLTextAreaElement).value })}
                ></textarea>
              </label>
            `}

        <div class="lw-row" style="margin-top:10px;">
          <button class="lw-btn lw-btn-primary" ?disabled=${!this.canWrite} @click=${() => void this.saveDraftRecipe()}>Save Custom Recipe</button>
          <button class="lw-btn" @click=${() => { this.editorOpen = false; }}>Cancel</button>
        </div>
      </div>
    `;
  }

  private renderRunReport(run: SelfRewriteRun): TemplateResult {
    const badgeCls =
      run.verdict === 'accepted' || run.verdict === 'dry_run_pass' ? 'lw-badge-exact' : 'lw-badge-mod';
    const maxSep = run.probe?.layers.reduce((m, l) => Math.max(m, l.separation_norm), 0) || 1;

    return html`
      <div class="lw-card lw-sr-report">
        <div class="lw-row-between">
          <div>
            <strong>Run #${run.id}: ${run.recipe_name}</strong>
            <span class="lw-badge ${badgeCls}" style="margin-left:8px;">${run.verdict.toUpperCase()}</span>
            <span class="lw-muted" style="margin-left:8px;">${run.elapsed_ms.toFixed(0)} ms · source: ${run.source}</span>
          </div>
          <div class="lw-row">
            ${run.patch_saved
              ? html`<button class="lw-btn lw-btn-primary" @click=${() => this.openPatchesTab()}>
                  Patch: ${run.patch_saved}
                </button>`
              : nothing}
            ${run.verdict === 'accepted'
              ? html`<button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => void this.rollbackAll()}>Rollback Weights</button>`
              : nothing}
          </div>
        </div>

        <div class="lw-stat-grid" style="margin-top:10px;">
          <div class="lw-stat">
            <span>Holdout Score</span>
            <strong>${run.holdout.score.toFixed(3)}</strong>
          </div>
          <div class="lw-stat">
            <span>Holdout Delta</span>
            <strong>${run.holdout.delta >= 0 ? '+' : ''}${run.holdout.delta.toFixed(3)}</strong>
          </div>
          <div class="lw-stat">
            <span>Best Value</span>
            <strong>${run.best_value}</strong>
          </div>
          <div class="lw-stat">
            <span>Holdout Pairs</span>
            <strong>+${run.holdout.improved} / -${run.holdout.regressed}</strong>
          </div>
        </div>

        ${run.probe && run.probe.layers.length > 0
          ? html`
              <div style="margin-top:12px;">
                <div class="lw-subhead">Layer Separation Proxy (weight-conditioned, not hidden states) — Top: Layer ${run.probe.top_layer}</div>
                <div class="lw-sr-bars">
                  ${run.probe.layers.slice(0, 8).map(
                    (l) => html`
                      <div class="lw-sr-bar-row">
                        <span class="lw-mono">L${l.layer}</span>
                        <div class="lw-sr-bar-track">
                          <div class="lw-sr-bar-fill" style="width:${Math.max(4, (l.separation_norm / maxSep) * 100)}%"></div>
                        </div>
                        <span class="lw-mono">${l.separation_norm.toFixed(4)}</span>
                      </div>
                    `,
                  )}
                </div>
              </div>
            `
          : nothing}

        <div style="margin-top:12px;">
          <div class="lw-subhead">Reserved Holdout A/B Verification</div>
          <div class="lw-sr-pairs">
            ${run.holdout.pairs.map(
              (p) => html`
                <div class="lw-sr-pair">
                  <div class="lw-sr-pair-prompt"><strong>Prompt:</strong> ${p.prompt}</div>
                  <div class="lw-compare-grid">
                    <div class="lw-compare-box">
                      <div class="lw-muted">Before (${p.before_score.toFixed(2)})</div>
                      <pre>${p.before}</pre>
                    </div>
                    <div class="lw-compare-box">
                      <div class="lw-muted">After (${p.after_score.toFixed(2)})</div>
                      <pre>${p.after}</pre>
                    </div>
                  </div>
                </div>
              `,
            )}
          </div>
        </div>

        ${this.mode === 'advanced'
          ? html`
              <div style="margin-top:12px;">
                <div class="lw-subhead">Diagnosis Trace</div>
                <ul class="lw-sr-trace">
                  ${run.trace.map((line) => html`<li>${line}</li>`)}
                </ul>
              </div>
            `
          : nothing}
      </div>
    `;
  }

  render(): TemplateResult {
    const sel = this.selectedRecipe;
    const wb = this.workloadSummary;

    return html`
      <div class="lw-sr-wrap">
        <!-- Scientific Paper Reference & Mode Header -->
        <div class="lw-card lw-sr-hero">
          <div class="lw-row-between">
            <div>
              <div class="lw-sr-title">Self-Rewriting LLMs &amp; Recipes</div>
              <div class="lw-muted">
                Gradient-free closed-loop EXL3 weight improvement based on
                <a href="https://arxiv.org/abs/2611.21885" target="_blank" rel="noopener">arXiv:2611.21885</a>
                (Fan et al., 2026) ·
                <a href="https://www.jiajunfan.com/projects/self-rewriting/" target="_blank" rel="noopener">Project Page</a>
              </div>
            </div>
            <div class="lw-row">
              <button
                class="lw-btn ${this.mode === 'autopilot' ? 'lw-btn-primary' : ''}"
                @click=${() => { this.mode = 'autopilot'; }}
              >Autopilot</button>
              <button
                class="lw-btn ${this.mode === 'advanced' ? 'lw-btn-primary' : ''}"
                @click=${() => { this.mode = 'advanced'; }}
              >Advanced</button>
              <button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => this.openNewRecipe()}>+ New Recipe</button>
            </div>
          </div>
          <div class="lw-sr-pills">
            <span class="lw-badge lw-badge-exact">Zero Gradients</span>
            <span class="lw-badge lw-badge-exact">0 Extra VRAM (No Conductor)</span>
            <span class="lw-badge">Protected: embed / final norm / lm_head</span>
            <span class="lw-badge">Paired Seeded Holdout Gate + Auto-Withdraw</span>
          </div>
          ${this.status?.note ? html`<div class="lw-muted" style="margin-top:8px;">${this.status.note}</div>` : nothing}
          ${!this.canWrite ? html`<div class="lw-banner lw-banner-err" style="margin-top:8px;">${READ_ONLY}</div>` : nothing}
        </div>

        ${this.banner
          ? html`<div class="lw-banner ${this.banner.kind === 'err' ? 'lw-banner-err' : 'lw-banner-ok'}">${this.banner.text}</div>`
          : nothing}

        <!-- Opt-in Zero-VRAM Workload Ring Buffer -->
        <div class="lw-card lw-sr-workload">
          <div class="lw-row-between">
            <div>
              <strong>Workload Signal Buffer</strong>
              <span class="lw-muted">
                — ${wb ? `${wb.count}/${wb.max_items} samples` : 'loading...'}
                ${wb && wb.count < 4 ? ' (falls back to built-in diagnostic suite until 4+ samples captured)' : ''}
              </span>
            </div>
            <div class="lw-row">
              <button
                class="lw-btn ${wb?.enabled ? 'lw-btn-primary' : ''}"
                ?disabled=${!this.canWrite}
                @click=${() => void this.toggleCapture()}
              >${wb?.enabled ? 'Capture: ON' : 'Capture: OFF'}</button>
              <button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => { this.showAddSample = !this.showAddSample; }}>+ Add Example</button>
              ${wb && wb.count > 0
                ? html`<button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => void this.clearWorkload()}>Clear</button>`
                : nothing}
            </div>
          </div>
          ${this.showAddSample
            ? html`
                <div class="lw-sr-add-sample">
                  <input
                    placeholder="Prompt that failed, looped, or succeeded..."
                    .value=${this.samplePrompt}
                    @input=${(e: Event) => { this.samplePrompt = (e.target as HTMLInputElement).value; }}
                  />
                  <input
                    placeholder="Expected reference substring (optional)"
                    .value=${this.sampleReference}
                    @input=${(e: Event) => { this.sampleReference = (e.target as HTMLInputElement).value; }}
                  />
                  <select
                    .value=${this.sampleOutcome}
                    @change=${(e: Event) => { this.sampleOutcome = (e.target as HTMLSelectElement).value; }}
                  >
                    <option value="truncated">truncated / ran out of tokens</option>
                    <option value="looped">looped / repeated</option>
                    <option value="manual_bad">bad answer</option>
                    <option value="manual_good">good answer</option>
                  </select>
                  <button class="lw-btn lw-btn-primary" ?disabled=${!this.canWrite} @click=${() => void this.addSample()}>Save</button>
                </div>
              `
            : nothing}
        </div>

        ${this.renderRecipeEditor()}

        <!-- Recipe Cards Grid -->
        <div class="lw-sr-grid">
          ${this.recipes.map(
            (r) => html`
              <div
                class="lw-card lw-sr-card ${r.id === this.selectedRecipeId ? 'lw-sr-card-active' : ''}"
                @click=${() => this.selectRecipe(r.id)}
              >
                <div class="lw-row-between">
                  <strong>${r.name}</strong>
                  <span class="lw-badge ${r.builtin ? 'lw-badge-exl3' : 'lw-badge-exact'}">
                    ${r.builtin ? 'Paper Built-in' : 'Custom'}
                  </span>
                </div>
                <p class="lw-sr-summary">${r.summary}</p>
                <div class="lw-sr-card-meta">
                  <span class="lw-mono">${r.operation.kind}</span>
                  <span>min ${r.min_params_b}B</span>
                  ${safeExternalUrl(r.paper_url)
                    ? html`<a href=${safeExternalUrl(r.paper_url)} target="_blank" rel="noopener" @click=${(e: Event) => e.stopPropagation()}>Paper</a>`
                    : nothing}
                  ${safeExternalUrl(r.reference_url)
                    ? html`<a href=${safeExternalUrl(r.reference_url)} target="_blank" rel="noopener" @click=${(e: Event) => e.stopPropagation()}>Ref</a>`
                    : nothing}
                </div>
                <div class="lw-row" style="margin-top:8px;" @click=${(e: Event) => e.stopPropagation()}>
                  <button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => this.openEditRecipe(r)}>
                    ${r.builtin ? 'Duplicate & Edit' : 'Edit'}
                  </button>
                  ${!r.builtin
                    ? html`<button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => void this.deleteCustomRecipe(r)}>Delete</button>`
                    : nothing}
                </div>
              </div>
            `,
          )}
        </div>

        <!-- Run Controls (Autopilot + Optional Advanced Overrides) -->
        ${sel
          ? html`
              <div class="lw-card">
                <div class="lw-row-between">
                  <div>
                    <strong>Selected: ${sel.name}</strong>
                    <div class="lw-muted">
                      Targets: <span class="lw-mono">${sel.target.tensor_patterns.join(', ')}</span> ·
                      Sweep: <span class="lw-mono">[${sel.operation.values.join(', ')}]</span>
                    </div>
                  </div>
                  <div class="lw-row">
                    <button
                      class="lw-btn"
                      ?disabled=${this.running || !this.canWrite}
                      @click=${() => void this.runSelected(true)}
                    >Dry Run</button>
                    <button
                      class="lw-btn lw-btn-primary"
                      ?disabled=${this.running || !this.canWrite}
                      @click=${() => void this.runSelected(false)}
                    >${this.running ? this.busyMsg || 'Running...' : 'Run & Verify'}</button>
                  </div>
                </div>

                ${this.mode === 'advanced'
                  ? html`
                      <div class="lw-sr-form-grid" style="margin-top:12px;">
                        <label>
                          <span>Sweep Values Override</span>
                          <input
                            .value=${this.overrideValues}
                            @input=${(e: Event) => { this.overrideValues = (e.target as HTMLInputElement).value; }}
                          />
                        </label>
                        <label>
                          <span>Target Tensor Globs</span>
                          <input
                            .value=${this.overridePatterns}
                            @input=${(e: Event) => { this.overridePatterns = (e.target as HTMLInputElement).value; }}
                          />
                        </label>
                        <label>
                          <span>Layer Min</span>
                          <input
                            type="number"
                            .value=${this.overrideLayerMin}
                            @input=${(e: Event) => { this.overrideLayerMin = (e.target as HTMLInputElement).value; }}
                          />
                        </label>
                        <label>
                          <span>Layer Max (blank = all)</span>
                          <input
                            type="number"
                            .value=${this.overrideLayerMax}
                            @input=${(e: Event) => { this.overrideLayerMax = (e.target as HTMLInputElement).value; }}
                          />
                        </label>
                        <label>
                          <span>Min Holdout Delta</span>
                          <input
                            type="number"
                            step="0.01"
                            .value=${this.overrideMinDelta}
                            @input=${(e: Event) => { this.overrideMinDelta = (e.target as HTMLInputElement).value; }}
                          />
                        </label>
                      </div>
                    `
                  : nothing}
              </div>
            `
          : nothing}

        ${this.activeRun ? this.renderRunReport(this.activeRun) : nothing}

        ${this.runs.length > 1
          ? html`
              <div class="lw-card">
                <div class="lw-subhead">Recent Self-Rewrite Runs</div>
                <div class="lw-sr-history">
                  ${this.runs.map(
                    (r) => html`
                      <button
                        class="lw-btn ${this.activeRun?.id === r.id ? 'lw-btn-primary' : ''}"
                        @click=${() => { this.activeRun = r; }}
                      >
                        #${r.id} ${r.recipe_id} (${r.verdict}, ${r.holdout.delta >= 0 ? '+' : ''}${r.holdout.delta.toFixed(2)})
                      </button>
                    `,
                  )}
                </div>
              </div>
            `
          : nothing}
      </div>
    `;
  }
}
