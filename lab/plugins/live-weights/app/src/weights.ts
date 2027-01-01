// <qse-live-weights>: EXL3 Live Weights studio — inspect loaded EXL3 & plain tensors,
// apply reversible in-place edits (exact suh/svh channel scaling or EXL3 trellis
// re-quantization), compare original vs. edited outputs, run strength sweeps,
// analyze layer tracks & outliers, and manage EXL3 patches & safetensors export.
//
// Vendored from TandemApp's dashboard/src/views/weights.ts for the Lab plugin's panel: the
// dashboard's own modules are replaced by the small stand-ins beside this file (client, auth,
// router) and the routes go to the plugin's prefix.

import { html, nothing, svg, type TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { describeError } from './client';
import {
  weightsApi,
  type CompareResponse,
  type DiffResponse,
  type EditEvent,
  type LayerTracksResponse,
  type OutlierScanResponse,
  type PatchListResponse,
  type SearchResponse,
  type SweepResponse,
  type TensorInspection,
  type TensorListResponse,
  type TensorSummary,
  type WeightsBackend,
  type WeightsStatus,
  type WeightsTab,
} from './api';
import { auth, can, type Me } from './auth';
import { bytes } from './format';
import { navigate, parseHash } from './router';
import { LightElement, type Loadable } from './base';
import { emptyState, errorState, skeleton } from './bits';
import './self-rewrite';

const READ_ONLY = 'Read-only: weight edits need the weights:write permission (admin or owner).';

const TABS: { id: WeightsTab; label: string }[] = [
  { id: 'editor', label: 'Editor' },
  { id: 'self-rewrite', label: 'Self-Rewrite' },
  { id: 'compare', label: 'Compare & Sweep' },
  { id: 'layers', label: 'Layers & MoE' },
  { id: 'outliers', label: 'Outliers' },
  { id: 'diff', label: 'Diff & Timeline' },
  { id: 'patches', label: 'Patches & Export' },
];

const COMPONENTS = ['attn', 'mlp', 'moe', 'gdn', 'mamba', 'norm', 'embed', 'head', 'other'];

const EDIT_OPS: { id: string; label: string; exactHint: string }[] = [
  { id: 'multiply', label: 'Multiply (×)', exactHint: 'Exact via svh on tensor/row, exact via suh on col' },
  { id: 'scale_svh', label: 'Scale svh (output channel)', exactHint: 'Always exact (0 quant error)' },
  { id: 'scale_suh', label: 'Scale suh (input channel)', exactHint: 'Always exact (0 quant error)' },
  { id: 'zero', label: 'Zero / Ablate', exactHint: 'Exact via svh on tensor/row, trellis re-quant on element' },
  { id: 'add', label: 'Add (+)', exactHint: 'EXL3 trellis re-quantization' },
  { id: 'set', label: 'Set (=)', exactHint: 'EXL3 trellis re-quantization' },
  { id: 'noise', label: 'Gaussian Noise (σ)', exactHint: 'EXL3 trellis re-quantization' },
  { id: 'copy_from', label: 'Copy From Tensor', exactHint: 'Exact EXL3 copy if compatible' },
];

const SCOPES: { id: string; label: string }[] = [
  { id: 'tensor', label: 'Whole Tensor' },
  { id: 'row', label: 'Output Row' },
  { id: 'row_range', label: 'Row Range' },
  { id: 'col', label: 'Input Col' },
  { id: 'col_range', label: 'Col Range' },
  { id: 'element', label: 'Single Element' },
];

function isExactExl3Edit(kind: string, op: string, scope: string): boolean {
  if (kind !== 'exl3') return true;
  if (op === 'scale_svh' || op === 'scale_suh' || op === 'copy_from') return true;
  if ((op === 'multiply' || op === 'zero') && (scope === 'tensor' || scope === 'row' || scope === 'row_range' || scope === 'col' || scope === 'col_range')) {
    return true;
  }
  return false;
}

function fmtNum(v: number | null | undefined, digits = 4): string {
  if (v == null || !Number.isFinite(v)) return '—';
  if (Math.abs(v) > 0 && Math.abs(v) < 1e-4) return v.toExponential(2);
  return v.toFixed(digits);
}

function fmtTs(tsSec: number): string {
  return new Date(tsSec * 1000).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function heatColor(v: number, absMax: number): string {
  const norm = absMax > 1e-12 ? Math.max(-1, Math.min(1, v / absMax)) : 0;
  const a = Math.abs(norm);
  if (norm >= 0) {
    // Slate -> Amber -> Warm Coral
    const r = Math.round(32 + a * 218);
    const g = Math.round(42 + a * (135 - a * 55));
    const b = Math.round(58 - a * 34);
    return `rgb(${r},${g},${b})`;
  }
  // Slate -> Cobalt -> Cyan
  const r = Math.round(32 - a * 18);
  const g = Math.round(42 + a * 96);
  const b = Math.round(58 + a * 185);
  return `rgb(${r},${g},${b})`;
}

@customElement('qse-live-weights')
export class QseWeights extends LightElement {
  @property({ attribute: false }) params: URLSearchParams = new URLSearchParams();

  @state() private me: Me | null = null;
  @state() private backends: WeightsBackend[] = [];
  @state() private selectedBackend: string | null = null;
  @state() private statusRes: Loadable<WeightsStatus> = { state: 'loading' };
  @state() private tensorsRes: Loadable<TensorListResponse> = { state: 'loading' };
  @state() private selectedName: string | null = null;
  @state() private inspectRes: Loadable<TensorInspection> = { state: 'loading' };

  // Browser filters
  @state() private filterQ = '';
  @state() private filterLayer = '';
  @state() private filterComponent = '';
  @state() private filterFormat = '';
  @state() private filterExpert = '';
  @state() private filterModified = false;

  // Editor form
  @state() private editOp = 'multiply';
  @state() private editScope = 'tensor';
  @state() private editValue = '1.25';
  @state() private editRow = '0';
  @state() private editRowEnd = '8';
  @state() private editCol = '0';
  @state() private editColEnd = '8';
  @state() private editSourceTensor = '';
  @state() private editBusy = false;
  @state() private note: string | null = null;
  @state() private err: string | null = null;

  // Row slice + value search
  @state() private sliceRow = 0;
  @state() private sliceColOffset = 0;
  @state() private searchMode = 'abs_gt';
  @state() private searchVal = '0.05';
  @state() private searchBusy = false;
  @state() private searchOut: SearchResponse | null = null;

  // Compare & Sweep
  @state() private cmpPrompt = 'Explain EXL3 trellis quantization in two concise sentences.';
  @state() private cmpSystem = '';
  @state() private cmpMaxTokens = '96';
  @state() private cmpBusy = false;
  @state() private cmpOut: CompareResponse | null = null;
  @state() private sweepStrengths = '0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0';
  @state() private sweepBusy = false;
  @state() private sweepOut: SweepResponse | null = null;

  // Layers, Outliers, Diff, Timeline, Patches
  @state() private layersRes: Loadable<LayerTracksResponse> = { state: 'loading' };
  @state() private outlierSigma = '4.0';
  @state() private outlierLayer = '';
  @state() private outlierComponent = '';
  @state() private outlierBusy = false;
  @state() private outlierOut: OutlierScanResponse | null = null;
  @state() private diffRes: Loadable<DiffResponse> = { state: 'loading' };
  @state() private timelineEvents: EditEvent[] = [];
  @state() private patchesRes: Loadable<PatchListResponse> = { state: 'loading' };
  @state() private patchName = '';
  @state() private patchDesc = '';
  @state() private exportPath = 'tandem-exl3-edited.safetensors';
  @state() private exportModifiedOnly = true;
  @state() private exportBusy = false;

  private get tab(): WeightsTab {
    const t = this.params.get('tab');
    return t === 'self-rewrite' || t === 'compare' || t === 'layers' || t === 'outliers' || t === 'diff' || t === 'patches' ? t : 'editor';
  }

  /** weight edits, restores, compare/sweep, patches and export need weights:write (admin/owner) */
  private get canWrite(): boolean {
    return can(this.me, 'weights:write');
  }

  connectedCallback(): void {
    super.connectedCallback();
    void this.initLoad();
  }

  private async initLoad(): Promise<void> {
    try {
      this.me = await auth.me();
    } catch {
      this.me = null;
    }
    try {
      const b = await weightsApi.backends();
      this.backends = b.backends ?? [];
      if (!this.selectedBackend && this.backends.length > 0) {
        this.selectedBackend = this.backends[0].id;
      }
    } catch {
      this.backends = [];
    }
    await this.refreshCore(true);
    this.loadTabData(this.tab);
  }

  private setTab(t: WeightsTab): void {
    const cur = Object.fromEntries(parseHash().params);
    if (t === 'editor') delete cur.tab;
    else cur.tab = t;
    navigate('weights', cur);
    this.loadTabData(t);
  }

  private loadTabData(t: WeightsTab): void {
    if (t === 'layers') void this.refreshLayers();
    if (t === 'diff') void this.refreshDiffAndTimeline();
    if (t === 'patches') void this.refreshPatches();
  }

  private async refreshCore(selectFirst = false): Promise<void> {
    try {
      const st = await weightsApi.status(this.selectedBackend);
      this.statusRes = { state: 'ready', data: st };
    } catch (e) {
      const d = describeError(e);
      this.statusRes = { state: 'error', endpoint: d.endpoint, message: d.message };
      this.tensorsRes = { state: 'error', endpoint: d.endpoint, message: d.message };
      return;
    }
    await this.refreshTensors(selectFirst);
  }

  private async refreshTensors(selectFirst = false): Promise<void> {
    try {
      const data = await weightsApi.listTensors(this.selectedBackend, {
        q: this.filterQ.trim(),
        layer: this.filterLayer !== '' ? Number(this.filterLayer) : null,
        component: this.filterComponent || null,
        format: this.filterFormat || null,
        expert: this.filterExpert !== '' ? Number(this.filterExpert) : null,
        modified: this.filterModified,
        limit: 500,
      });
      this.tensorsRes = { state: 'ready', data };
      if ((selectFirst || !this.selectedName) && data.tensors.length > 0) {
        const firstExl3 = data.tensors.find((t) => t.kind === 'exl3') ?? data.tensors[0];
        void this.selectTensor(firstExl3.name);
      } else if (this.selectedName) {
        void this.refreshInspect();
      }
    } catch (e) {
      const d = describeError(e);
      this.tensorsRes = { state: 'error', endpoint: d.endpoint, message: d.message };
    }
  }

  private async selectTensor(name: string): Promise<void> {
    this.selectedName = name;
    this.sliceRow = 0;
    this.sliceColOffset = 0;
    this.searchOut = null;
    await this.refreshInspect();
  }

  private async refreshInspect(): Promise<void> {
    if (!this.selectedName) return;
    this.inspectRes = { state: 'loading' };
    try {
      const data = await weightsApi.inspectTensor(this.selectedBackend, this.selectedName, {
        row: this.sliceRow,
        col_offset: this.sliceColOffset,
        col_limit: 48,
      });
      this.inspectRes = { state: 'ready', data };
    } catch (e) {
      const d = describeError(e);
      this.inspectRes = { state: 'error', endpoint: d.endpoint, message: d.message };
    }
  }

  private async onApplyEdit(overrideOp?: string, overrideVal?: number): Promise<void> {
    if (!this.canWrite) {
      this.err = READ_ONLY;
      return;
    }
    if (!this.selectedName) return;
    this.editBusy = true;
    this.note = null;
    this.err = null;
    try {
      const op = overrideOp ?? this.editOp;
      const val = overrideVal ?? Number(this.editValue);
      const res = await weightsApi.applyEdit(this.selectedBackend, {
        name: this.selectedName,
        op,
        scope: this.editScope,
        value: Number.isFinite(val) ? val : 1.0,
        row: Number(this.editRow) || 0,
        row_end: this.editScope === 'row_range' ? Number(this.editRowEnd) || 1 : null,
        col: Number(this.editCol) || 0,
        col_end: this.editScope === 'col_range' ? Number(this.editColEnd) || 1 : null,
        source_tensor: op === 'copy_from' ? this.editSourceTensor.trim() || null : null,
      });
      const qe = res.edit.quant_error ?? {};
      const qTxt =
        qe.mode === 'exact_svh_scale' || qe.mode === 'exact_suh_scale'
          ? 'exact (0 quant error)'
          : qe.rmse != null
            ? `${qe.mode ?? 'requant'} RMSE=${fmtNum(qe.rmse, 5)}`
            : 'applied';
      this.note = `Edited ${this.selectedName} (${op}, ${this.editScope}) — ${res.edit.affected.toLocaleString()} weights, ${qTxt}`;
      await this.refreshCore(false);
    } catch (e) {
      this.err = describeError(e).message;
    } finally {
      this.editBusy = false;
    }
  }

  private async onRestore(opts: { tensor?: string; layer?: number; all?: boolean }): Promise<void> {
    if (!this.canWrite) {
      this.err = READ_ONLY;
      return;
    }
    this.note = null;
    this.err = null;
    try {
      const res = await weightsApi.restore(this.selectedBackend, opts);
      this.note = `Restored ${res.restored_count} tensor(s) bit-for-bit. Remaining modified: ${res.remaining_modified}.`;
      await this.refreshCore(false);
      this.loadTabData(this.tab);
    } catch (e) {
      this.err = describeError(e).message;
    }
  }

  private async onSearchValues(): Promise<void> {
    if (!this.selectedName) return;
    this.searchBusy = true;
    this.err = null;
    try {
      this.searchOut = await weightsApi.searchValues(this.selectedBackend, {
        name: this.selectedName,
        mode: this.searchMode,
        value: Number(this.searchVal) || 0,
        limit: 40,
      });
    } catch (e) {
      this.err = describeError(e).message;
    } finally {
      this.searchBusy = false;
    }
  }

  private async onRunCompare(): Promise<void> {
    if (!this.canWrite) {
      this.err = READ_ONLY;
      return;
    }
    if (!this.cmpPrompt.trim()) return;
    this.cmpBusy = true;
    this.err = null;
    try {
      this.cmpOut = await weightsApi.compare(this.selectedBackend, {
        prompt: this.cmpPrompt.trim(),
        system: this.cmpSystem.trim(),
        max_tokens: Number(this.cmpMaxTokens) || 96,
      });
    } catch (e) {
      this.err = describeError(e).message;
    } finally {
      this.cmpBusy = false;
    }
  }

  private async onRunSweep(): Promise<void> {
    if (!this.canWrite) {
      this.err = READ_ONLY;
      return;
    }
    if (!this.selectedName || !this.cmpPrompt.trim()) return;
    const vals = this.sweepStrengths
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
    if (vals.length === 0) {
      this.err = 'Provide at least one numeric strength in the comma-separated list.';
      return;
    }
    this.sweepBusy = true;
    this.err = null;
    try {
      this.sweepOut = await weightsApi.sweep(this.selectedBackend, {
        name: this.selectedName,
        prompt: this.cmpPrompt.trim(),
        strengths: vals,
        scope: 'tensor',
        max_tokens: 64,
      });
    } catch (e) {
      this.err = describeError(e).message;
    } finally {
      this.sweepBusy = false;
    }
  }

  private async refreshLayers(): Promise<void> {
    this.layersRes = { state: 'loading' };
    try {
      const data = await weightsApi.layerTracks(this.selectedBackend, true);
      this.layersRes = { state: 'ready', data };
    } catch (e) {
      const d = describeError(e);
      this.layersRes = { state: 'error', endpoint: d.endpoint, message: d.message };
    }
  }

  private async onRunOutliers(): Promise<void> {
    this.outlierBusy = true;
    this.err = null;
    try {
      this.outlierOut = await weightsApi.outlierScan(this.selectedBackend, {
        layer: this.outlierLayer !== '' ? Number(this.outlierLayer) : null,
        component: this.outlierComponent || null,
        threshold_sigma: Number(this.outlierSigma) || 4.0,
        limit: 60,
      });
    } catch (e) {
      this.err = describeError(e).message;
    } finally {
      this.outlierBusy = false;
    }
  }

  private async refreshDiffAndTimeline(): Promise<void> {
    this.diffRes = { state: 'loading' };
    try {
      const [d, tl] = await Promise.all([
        weightsApi.diff(this.selectedBackend),
        weightsApi.timeline(this.selectedBackend, 100),
      ]);
      this.diffRes = { state: 'ready', data: d };
      this.timelineEvents = tl.events;
    } catch (e) {
      const d = describeError(e);
      this.diffRes = { state: 'error', endpoint: d.endpoint, message: d.message };
    }
  }

  private async refreshPatches(): Promise<void> {
    this.patchesRes = { state: 'loading' };
    try {
      const data = await weightsApi.listPatches(this.selectedBackend);
      this.patchesRes = { state: 'ready', data };
    } catch (e) {
      const d = describeError(e);
      this.patchesRes = { state: 'error', endpoint: d.endpoint, message: d.message };
    }
  }

  private async onSavePatch(): Promise<void> {
    if (!this.canWrite) {
      this.err = READ_ONLY;
      return;
    }
    if (!this.patchName.trim()) return;
    this.note = null;
    this.err = null;
    try {
      const res = await weightsApi.savePatch(this.selectedBackend, {
        name: this.patchName.trim(),
        description: this.patchDesc.trim(),
      });
      this.note = `Saved EXL3 patch "${res.patch.name}" (${res.patch.tensor_count} tensor(s), ${bytes(res.patch.bytes)}).`;
      this.patchName = '';
      this.patchDesc = '';
      await this.refreshPatches();
    } catch (e) {
      this.err = describeError(e).message;
    }
  }

  private async onLoadPatch(name: string): Promise<void> {
    if (!this.canWrite) {
      this.err = READ_ONLY;
      return;
    }
    this.note = null;
    this.err = null;
    try {
      const res = await weightsApi.loadPatch(this.selectedBackend, name);
      this.note = `Loaded patch "${res.patch}" (${res.applied_count} tensor(s) applied live).`;
      await this.refreshCore(false);
    } catch (e) {
      this.err = describeError(e).message;
    }
  }

  private async onDeletePatch(name: string): Promise<void> {
    if (!this.canWrite) {
      this.err = READ_ONLY;
      return;
    }
    this.note = null;
    this.err = null;
    try {
      await weightsApi.deletePatch(this.selectedBackend, name);
      this.note = `Deleted patch "${name}".`;
      await this.refreshPatches();
    } catch (e) {
      this.err = describeError(e).message;
    }
  }

  private async onExport(): Promise<void> {
    if (!this.canWrite) {
      this.err = READ_ONLY;
      return;
    }
    if (!this.exportPath.trim()) return;
    this.exportBusy = true;
    this.note = null;
    this.err = null;
    try {
      const res = await weightsApi.exportSafetensors(this.selectedBackend, {
        path: this.exportPath.trim(),
        modified_only: this.exportModifiedOnly,
      });
      this.note = `Exported ${res.tensor_count} tensor(s) (${bytes(res.bytes)}) to ${res.path}`;
    } catch (e) {
      this.err = describeError(e).message;
    } finally {
      this.exportBusy = false;
    }
  }

  private jumpToTensor(name: string, row?: number): void {
    this.selectedName = name;
    this.sliceRow = row ?? 0;
    this.sliceColOffset = 0;
    this.setTab('editor');
    void this.refreshInspect();
  }

  private renderHeatmap(hm: TensorInspection['heatmap']): TemplateResult {
    const absMax = Math.max(Math.abs(hm.min), Math.abs(hm.max), 1e-6);
    const cellW = 6;
    const cellH = 4;
    const w = hm.cols * cellW;
    const h = hm.rows * cellH;
    return svg`
      <svg class="lw-heatmap-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Weight matrix heatmap">
        ${hm.data.map((row, ri) =>
          row.map(
            (v, ci) =>
              svg`<rect x=${ci * cellW} y=${ri * cellH} width=${cellW} height=${cellH} fill=${heatColor(v, absMax)} />`,
          ),
        )}
      </svg>
    `;
  }

  private renderHistogram(hist: TensorInspection['histogram']): TemplateResult {
    const maxC = Math.max(...hist.counts, 1);
    const bw = 10;
    const h = 110;
    const w = hist.counts.length * bw;
    return svg`
      <svg class="lw-hist-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Weight distribution histogram">
        ${hist.counts.map((c, i) => {
          const bh = Math.max(1, Math.round((c / maxC) * (h - 10)));
          return svg`<rect x=${i * bw + 1} y=${h - bh} width=${bw - 2} height=${bh} rx="1.5" fill="var(--cobalt)" opacity="0.85" />`;
        })}
      </svg>
    `;
  }

  private renderEditor(st: WeightsStatus): TemplateResult {
    const list = this.tensorsRes.state === 'ready' ? this.tensorsRes.data.tensors : [];
    const total = this.tensorsRes.state === 'ready' ? this.tensorsRes.data.total : 0;

    return html`
      <div class="lw-split">
        <aside class="lw-browser">
          <input
            class="lw-input mono"
            type="search"
            placeholder="Search tensors (e.g. q_proj, experts.0)…"
            .value=${this.filterQ}
            @input=${(e: Event) => {
              this.filterQ = (e.target as HTMLInputElement).value;
              void this.refreshTensors(false);
            }}
          />
          <div class="lw-filter-row">
            <select
              class="lw-select"
              .value=${this.filterLayer}
              @change=${(e: Event) => {
                this.filterLayer = (e.target as HTMLSelectElement).value;
                void this.refreshTensors(false);
              }}
            >
              <option value="">All layers (${st.num_layers})</option>
              ${Array.from({ length: st.num_layers }, (_, i) => html`<option value=${String(i)}>Layer ${i}</option>`)}
            </select>
            <select
              class="lw-select"
              .value=${this.filterComponent}
              @change=${(e: Event) => {
                this.filterComponent = (e.target as HTMLSelectElement).value;
                void this.refreshTensors(false);
              }}
            >
              <option value="">All components</option>
              ${COMPONENTS.map((c) => html`<option value=${c}>${c}</option>`)}
            </select>
          </div>
          <div class="lw-filter-row">
            <select
              class="lw-select"
              .value=${this.filterFormat}
              @change=${(e: Event) => {
                this.filterFormat = (e.target as HTMLSelectElement).value;
                void this.refreshTensors(false);
              }}
            >
              <option value="">All formats</option>
              <option value="exl3">EXL3 quantized</option>
              <option value="tensor">Plain dense</option>
            </select>
            ${st.num_experts > 0
              ? html`<select
                  class="lw-select"
                  .value=${this.filterExpert}
                  @change=${(e: Event) => {
                    this.filterExpert = (e.target as HTMLSelectElement).value;
                    void this.refreshTensors(false);
                  }}
                >
                  <option value="">All experts (${st.num_experts})</option>
                  ${Array.from({ length: st.num_experts }, (_, i) => html`<option value=${String(i)}>Expert ${i}</option>`)}
                </select>`
              : html`<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);padding-left:4px;">
                  <input
                    type="checkbox"
                    .checked=${this.filterModified}
                    @change=${(e: Event) => {
                      this.filterModified = (e.target as HTMLInputElement).checked;
                      void this.refreshTensors(false);
                    }}
                  />
                  Modified only
                </label>`}
          </div>
          ${st.num_experts > 0
            ? html`<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);">
                <input
                  type="checkbox"
                  .checked=${this.filterModified}
                  @change=${(e: Event) => {
                    this.filterModified = (e.target as HTMLInputElement).checked;
                    void this.refreshTensors(false);
                  }}
                />
                Modified only (${st.modified_tensors})
              </label>`
            : nothing}
          <div class="lw-viz-label">
            <span>Showing ${list.length} of ${total}</span>
            <span>EXL3: ${st.exl3_tensors}</span>
          </div>
          <div class="lw-tensor-list">
            ${list.length === 0
              ? emptyState('No matching tensors', 'Clear filters to see loaded model weights.')
              : list.map(
                  (t: TensorSummary) => html`
                    <button
                      class="lw-tensor-item ${this.selectedName === t.name ? 'on' : ''}"
                      @click=${() => void this.selectTensor(t.name)}
                    >
                      <span class="lw-tensor-name">
                        ${t.modified ? html`<span class="lw-dot-mod" title="Modified live"></span>` : nothing}
                        ${t.name}
                      </span>
                      <span class="lw-tensor-meta">
                        <span class="lw-badge ${t.kind === 'exl3' ? 'exl3' : ''}">${t.format}</span>
                        <span>${t.shape.join('×')}</span>
                        <span>${bytes(t.nbytes)}</span>
                      </span>
                    </button>
                  `,
                )}
          </div>
        </aside>

        <div class="lw-inspector">
          ${this.inspectRes.state === 'loading'
            ? skeleton(6)
            : this.inspectRes.state === 'error'
              ? errorState(this.inspectRes.endpoint, this.inspectRes.message, () => void this.refreshInspect())
              : this.inspectRes.state === 'ready'
                ? this.renderTensorInspector(this.inspectRes.data)
                : emptyState('Select a tensor')}
        </div>
      </div>
    `;
  }

  private renderTensorInspector(d: TensorInspection): TemplateResult {
    const exact = isExactExl3Edit(d.kind, this.editOp, this.editScope);
    const opInfo = EDIT_OPS.find((o) => o.id === this.editOp);

    return html`
      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">
            <span style="font-family:var(--font-mono)">${d.name}</span>
            <span class="lw-badge ${d.kind === 'exl3' ? 'exl3' : ''}">${d.format}</span>
            <span class="lw-badge">${d.shape.join(' × ')}</span>
            ${d.modified ? html`<span class="lw-badge mod">MODIFIED LIVE</span>` : nothing}
          </div>
          <div class="lw-row-actions">
            ${d.modified
              ? html`<button class="btn btn-sm" ?disabled=${!this.canWrite} @click=${() => void this.onRestore({ tensor: d.name })}>
                  Restore Tensor
                </button>`
              : nothing}
            <button class="btn btn-sm btn-ghost" @click=${() => void this.refreshInspect()}>Refresh</button>
          </div>
        </div>

        <div class="lw-mini-stats">
          <div class="lw-mini"><div class="lw-mini-k">Min / Max</div><div class="lw-mini-v">${fmtNum(d.stats.min, 3)} / ${fmtNum(d.stats.max, 3)}</div></div>
          <div class="lw-mini"><div class="lw-mini-k">Mean / Std</div><div class="lw-mini-v">${fmtNum(d.stats.mean, 4)} / ${fmtNum(d.stats.std, 4)}</div></div>
          <div class="lw-mini"><div class="lw-mini-k">L2 Norm</div><div class="lw-mini-v">${fmtNum(d.stats.l2, 2)}</div></div>
          <div class="lw-mini"><div class="lw-mini-k">Outlier Ratio</div><div class="lw-mini-v">${fmtNum(d.stats.outlier_ratio, 2)} σ</div></div>
          <div class="lw-mini"><div class="lw-mini-k">Zero %</div><div class="lw-mini-v">${(d.stats.zero_frac * 100).toFixed(1)}%</div></div>
          ${d.scales
            ? html`<div class="lw-mini"><div class="lw-mini-k">suh / svh |μ|</div><div class="lw-mini-v">${fmtNum(d.scales.suh_abs_mean, 3)} / ${fmtNum(d.scales.svh_abs_mean, 3)}</div></div>`
            : nothing}
        </div>

        ${d.diff
          ? html`<div class="lw-banner ok">
              Live Delta vs Original — RMSE: ${fmtNum(d.diff.rmse, 5)} · Max |Δ|: ${fmtNum(d.diff.max_abs_diff, 5)} · Changed: ${d.diff.changed_elements.toLocaleString()} / ${d.diff.total_elements.toLocaleString()}
            </div>`
          : nothing}

        <div class="lw-viz-grid">
          <div class="lw-viz-box">
            <div class="lw-viz-label">
              <span>Weight Matrix Heatmap (${d.heatmap.rows}×${d.heatmap.cols} pooled)</span>
              <span>[${fmtNum(d.heatmap.min, 3)}, ${fmtNum(d.heatmap.max, 3)}]</span>
            </div>
            ${this.renderHeatmap(d.heatmap)}
          </div>
          <div class="lw-viz-box">
            <div class="lw-viz-label">
              <span>Value Distribution</span>
              <span>${d.histogram.counts.length} bins</span>
            </div>
            ${this.renderHistogram(d.histogram)}
          </div>
        </div>
      </section>

      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">
            Live EXL3 Weight Workbench
            ${d.kind === 'exl3'
              ? exact
                ? html`<span class="lw-badge exact">Exact Channel Scale (0 quant error)</span>`
                : html`<span class="lw-badge requant">EXL3 Trellis Re-quantize (${d.bpw} bpw)</span>`
              : html`<span class="lw-badge exact">Exact Dense Edit</span>`}
          </div>
          <span style="font-size:11px;color:var(--muted)">${opInfo?.exactHint ?? ''}</span>
        </div>

        <div class="lw-edit-grid">
          <div class="lw-field">
            <label>Operation</label>
            <select
              class="lw-select"
              .value=${this.editOp}
              @change=${(e: Event) => {
                this.editOp = (e.target as HTMLSelectElement).value;
              }}
            >
              ${EDIT_OPS.map((o) => html`<option value=${o.id}>${o.label}</option>`)}
            </select>
          </div>
          <div class="lw-field">
            <label>Scope</label>
            <select
              class="lw-select"
              .value=${this.editScope}
              @change=${(e: Event) => {
                this.editScope = (e.target as HTMLSelectElement).value;
              }}
            >
              ${SCOPES.map((s) => html`<option value=${s.id}>${s.label}</option>`)}
            </select>
          </div>
          ${this.editOp === 'copy_from'
            ? html`<div class="lw-field">
                <label>Source Tensor Name</label>
                <input
                  class="lw-input mono"
                  placeholder="layers.0.self_attn.q_proj"
                  .value=${this.editSourceTensor}
                  @input=${(e: Event) => {
                    this.editSourceTensor = (e.target as HTMLInputElement).value;
                  }}
                />
              </div>`
            : this.editOp !== 'zero'
              ? html`<div class="lw-field">
                  <label>Value</label>
                  <input
                    class="lw-input mono"
                    type="number"
                    step="0.05"
                    .value=${this.editValue}
                    @input=${(e: Event) => {
                      this.editValue = (e.target as HTMLInputElement).value;
                    }}
                  />
                </div>`
              : nothing}
          ${this.editScope === 'row' || this.editScope === 'row_range' || this.editScope === 'element'
            ? html`<div class="lw-field">
                <label>Row (0..${d.rows - 1})</label>
                <input
                  class="lw-input mono"
                  type="number"
                  min="0"
                  max=${d.rows - 1}
                  .value=${this.editRow}
                  @input=${(e: Event) => {
                    this.editRow = (e.target as HTMLInputElement).value;
                  }}
                />
              </div>`
            : nothing}
          ${this.editScope === 'row_range'
            ? html`<div class="lw-field">
                <label>Row End (excl.)</label>
                <input
                  class="lw-input mono"
                  type="number"
                  min="1"
                  max=${d.rows}
                  .value=${this.editRowEnd}
                  @input=${(e: Event) => {
                    this.editRowEnd = (e.target as HTMLInputElement).value;
                  }}
                />
              </div>`
            : nothing}
          ${this.editScope === 'col' || this.editScope === 'col_range' || this.editScope === 'element'
            ? html`<div class="lw-field">
                <label>Col (0..${d.cols - 1})</label>
                <input
                  class="lw-input mono"
                  type="number"
                  min="0"
                  max=${d.cols - 1}
                  .value=${this.editCol}
                  @input=${(e: Event) => {
                    this.editCol = (e.target as HTMLInputElement).value;
                  }}
                />
              </div>`
            : nothing}
          ${this.editScope === 'col_range'
            ? html`<div class="lw-field">
                <label>Col End (excl.)</label>
                <input
                  class="lw-input mono"
                  type="number"
                  min="1"
                  max=${d.cols}
                  .value=${this.editColEnd}
                  @input=${(e: Event) => {
                    this.editColEnd = (e.target as HTMLInputElement).value;
                  }}
                />
              </div>`
            : nothing}
          <button class="btn btn-primary" ?disabled=${this.editBusy || !this.canWrite} @click=${() => void this.onApplyEdit()}>
            ${this.editBusy ? 'Applying…' : 'Apply Live Edit'}
          </button>
        </div>

        <div class="lw-presets">
          <span style="font-size:11px;color:var(--muted)">Quick scale:</span>
          ${[
            { label: '0× Ablate', op: 'zero', v: 0 },
            { label: '0.5×', op: 'multiply', v: 0.5 },
            { label: '0.85×', op: 'multiply', v: 0.85 },
            { label: '1.15×', op: 'multiply', v: 1.15 },
            { label: '1.5×', op: 'multiply', v: 1.5 },
            { label: '2.0×', op: 'multiply', v: 2.0 },
          ].map(
            (p) => html`
              <button class="lw-preset" ?disabled=${this.editBusy || !this.canWrite} @click=${() => void this.onApplyEdit(p.op, p.v)}>
                ${p.label}
              </button>
            `,
          )}
        </div>
      </section>

      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Row Slice Inspector & Value Search</div>
          <div class="lw-row-actions">
            <label style="font-size:11px;color:var(--muted)">Row:</label>
            <input
              class="lw-input mono"
              style="width:82px"
              type="number"
              min="0"
              max=${d.rows - 1}
              .value=${String(this.sliceRow)}
              @change=${(e: Event) => {
                this.sliceRow = Math.max(0, Math.min(d.rows - 1, Number((e.target as HTMLInputElement).value) || 0));
                void this.refreshInspect();
              }}
            />
            <label style="font-size:11px;color:var(--muted)">Col offset:</label>
            <input
              class="lw-input mono"
              style="width:82px"
              type="number"
              min="0"
              max=${Math.max(0, d.cols - 1)}
              step="48"
              .value=${String(this.sliceColOffset)}
              @change=${(e: Event) => {
                this.sliceColOffset = Math.max(0, Math.min(d.cols - 1, Number((e.target as HTMLInputElement).value) || 0));
                void this.refreshInspect();
              }}
            />
          </div>
        </div>
        <div class="lw-slice-grid">
          ${d.row_slice.values.map((v, i) => {
            const cIdx = d.row_slice.col_offset + i;
            const orig = d.row_slice.original ? d.row_slice.original[i] : null;
            const delta = orig !== null ? v - orig : 0;
            const changed = orig !== null && Math.abs(delta) > 1e-6;
            return html`
              <div class="lw-cell ${changed ? 'delta' : ''}">
                <span class="lw-cell-idx">[${d.row_slice.row},${cIdx}]</span>
                <span>${fmtNum(v, 4)}</span>
                ${changed ? html`<span class="lw-cell-d">${delta >= 0 ? '+' : ''}${fmtNum(delta, 4)}</span>` : nothing}
              </div>
            `;
          })}
        </div>

        <div class="lw-edit-grid" style="padding-top:6px;border-top:1px solid var(--border)">
          <div class="lw-field">
            <label>Search Mode</label>
            <select
              class="lw-select"
              .value=${this.searchMode}
              @change=${(e: Event) => {
                this.searchMode = (e.target as HTMLSelectElement).value;
              }}
            >
              <option value="abs_gt">|w| &gt; value</option>
              <option value="gt">w &gt; value</option>
              <option value="lt">w &lt; value</option>
              <option value="changed">changed vs original</option>
            </select>
          </div>
          <div class="lw-field">
            <label>Threshold</label>
            <input
              class="lw-input mono"
              type="number"
              step="0.01"
              .value=${this.searchVal}
              @input=${(e: Event) => {
                this.searchVal = (e.target as HTMLInputElement).value;
              }}
            />
          </div>
          <button class="btn btn-sm" ?disabled=${this.searchBusy} @click=${() => void this.onSearchValues()}>
            ${this.searchBusy ? 'Searching…' : 'Search Tensor'}
          </button>
        </div>

        ${this.searchOut
          ? html`<div class="lw-viz-label">
                <span>Found ${this.searchOut.total_hits.toLocaleString()} hit(s) (showing ${this.searchOut.hits.length})</span>
              </div>
              <div class="lw-slice-grid">
                ${this.searchOut.hits.map(
                  (h) => html`
                    <button
                      class="lw-cell"
                      style="cursor:pointer;text-align:left"
                      @click=${() => {
                        this.sliceRow = h.row;
                        this.sliceColOffset = Math.floor(h.col / 48) * 48;
                        void this.refreshInspect();
                      }}
                    >
                      <span class="lw-cell-idx">[${h.row},${h.col}]</span>
                      <span>${fmtNum(h.value, 4)}</span>
                    </button>
                  `,
                )}
              </div>`
          : nothing}
      </section>
    `;
  }

  private renderCompare(): TemplateResult {
    return html`
      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Original vs. Live Edited A/B Comparison</div>
          <span style="font-size:12px;color:var(--muted)">Temporarily swaps originals in, runs the same prompt, then restores your live edits.</span>
        </div>
        <div class="lw-field">
          <label>Prompt</label>
          <textarea
            class="lw-textarea"
            .value=${this.cmpPrompt}
            @input=${(e: Event) => {
              this.cmpPrompt = (e.target as HTMLTextAreaElement).value;
            }}
          ></textarea>
        </div>
        <div class="lw-edit-grid">
          <div class="lw-field">
            <label>System Prompt (optional)</label>
            <input
              class="lw-input"
              placeholder="You are a concise assistant."
              .value=${this.cmpSystem}
              @input=${(e: Event) => {
                this.cmpSystem = (e.target as HTMLInputElement).value;
              }}
            />
          </div>
          <div class="lw-field">
            <label>Max Tokens</label>
            <input
              class="lw-input mono"
              type="number"
              min="8"
              max="512"
              .value=${this.cmpMaxTokens}
              @input=${(e: Event) => {
                this.cmpMaxTokens = (e.target as HTMLInputElement).value;
              }}
            />
          </div>
          <button class="btn btn-primary" ?disabled=${this.cmpBusy || !this.canWrite} @click=${() => void this.onRunCompare()}>
            ${this.cmpBusy ? 'Running A/B…' : 'Compare Original vs Edited'}
          </button>
        </div>

        ${this.cmpOut
          ? html`
              <div class="lw-row-actions">
                ${this.cmpOut.changed
                  ? html`<span class="lw-badge changed">Output Changed</span>`
                  : html`<span class="lw-badge exact">Identical Output</span>`}
                ${!this.cmpOut.has_edits
                  ? html`<span style="font-size:12px;color:var(--muted)">No live edits active yet — apply an edit in Editor first.</span>`
                  : nothing}
              </div>
              <div class="lw-compare-grid">
                <div class="lw-out-box">
                  <div class="lw-viz-label">
                    <strong>Original Weights</strong>
                    <span>${this.cmpOut.original.tokens} tok · ${this.cmpOut.original.elapsed_ms} ms</span>
                  </div>
                  <pre class="lw-out-text">${this.cmpOut.original.text}</pre>
                </div>
                <div class="lw-out-box edited">
                  <div class="lw-viz-label">
                    <strong>Live Edited Weights</strong>
                    <span>${this.cmpOut.edited.tokens} tok · ${this.cmpOut.edited.elapsed_ms} ms</span>
                  </div>
                  <pre class="lw-out-text">${this.cmpOut.edited.text}</pre>
                </div>
              </div>
            `
          : nothing}
      </section>

      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Strength Sweep on Selected Tensor</div>
          <span class="lw-badge exl3">${this.selectedName ?? 'Select a tensor in Editor'}</span>
        </div>
        <div class="lw-edit-grid">
          <div class="lw-field">
            <label>Multipliers (comma-separated, up to 12)</label>
            <input
              class="lw-input mono"
              .value=${this.sweepStrengths}
              @input=${(e: Event) => {
                this.sweepStrengths = (e.target as HTMLInputElement).value;
              }}
            />
          </div>
          <button
            class="btn btn-primary"
            ?disabled=${this.sweepBusy || !this.selectedName || !this.canWrite}
            @click=${() => void this.onRunSweep()}
          >
            ${this.sweepBusy ? 'Sweeping…' : 'Run Strength Sweep'}
          </button>
        </div>

        ${this.sweepOut
          ? html`
              <div class="lw-sweep-grid">
                ${this.sweepOut.results.map(
                  (pt) => html`
                    <div class="lw-out-box ${pt.strength === 1 ? '' : 'edited'}">
                      <div class="lw-viz-label">
                        <strong>${pt.strength}×</strong>
                        <span>${pt.tokens} tok · ${pt.elapsed_ms} ms</span>
                      </div>
                      <pre class="lw-out-text">${pt.text}</pre>
                    </div>
                  `,
                )}
              </div>
            `
          : nothing}
      </section>
    `;
  }

  private renderLayers(st: WeightsStatus): TemplateResult {
    if (this.layersRes.state === 'loading') return skeleton(5);
    if (this.layersRes.state === 'error') {
      return errorState(this.layersRes.endpoint, this.layersRes.message, () => void this.refreshLayers());
    }
    if (this.layersRes.state !== 'ready') return emptyState('No layer data');
    const tracks = this.layersRes.data.tracks;
    const maxOutlier = Math.max(...tracks.map((t) => t.max_outlier_ratio ?? 0), 1);

    return html`
      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Per-Layer Weight Tracks (${tracks.length} layers)</div>
          <button class="btn btn-sm btn-ghost" @click=${() => void this.refreshLayers()}>Recalculate</button>
        </div>
        ${tracks.length === 0
          ? emptyState('No layered tensors found')
          : tracks.map(
              (tr) => html`
                <div class="lw-layer-row">
                  <strong>Layer ${tr.layer}</strong>
                  <span class="lw-badge exl3">${tr.mean_bpw != null ? `${tr.mean_bpw.toFixed(2)} bpw` : 'dense'}</span>
                  <div class="lw-bar-track" title="Max outlier ratio ${fmtNum(tr.max_outlier_ratio, 2)} σ">
                    <div
                      class="lw-bar-fill ${tr.modified_count > 0 ? 'mod' : ''}"
                      style="width:${Math.min(100, Math.round(((tr.max_outlier_ratio ?? 0) / maxOutlier) * 100))}%"
                    ></div>
                  </div>
                  <span>σ=${fmtNum(tr.max_outlier_ratio, 1)}</span>
                  <span>${tr.modified_count > 0 ? html`<span class="lw-badge mod">${tr.modified_count} mod</span>` : `${tr.tensor_count} tensors`}</span>
                  <div class="lw-row-actions">
                    <button
                      class="btn btn-sm btn-ghost"
                      @click=${() => {
                        this.filterLayer = String(tr.layer);
                        this.setTab('editor');
                        void this.refreshTensors(true);
                      }}
                    >
                      Inspect
                    </button>
                    ${tr.modified_count > 0
                      ? html`<button class="btn btn-sm" ?disabled=${!this.canWrite} @click=${() => void this.onRestore({ layer: tr.layer })}>Restore</button>`
                      : nothing}
                  </div>
                </div>
              `,
            )}
      </section>

      ${st.num_experts > 0
        ? html`<section class="lw-card">
            <div class="lw-card-head">
              <div class="lw-card-title">MoE Expert Quick Filter (${st.num_experts} experts)</div>
              <span style="font-size:12px;color:var(--muted)">Jump straight to any expert's EXL3 blocks to scale, ablate, or inspect.</span>
            </div>
            <div class="lw-presets">
              ${Array.from(
                { length: st.num_experts },
                (_, eid) => html`
                  <button
                    class="lw-preset"
                    @click=${() => {
                      this.filterExpert = String(eid);
                      this.filterLayer = '';
                      this.setTab('editor');
                      void this.refreshTensors(true);
                    }}
                  >
                    Expert ${eid}
                  </button>
                `,
              )}
            </div>
          </section>`
        : nothing}
    `;
  }

  private renderOutliers(st: WeightsStatus): TemplateResult {
    return html`
      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">EXL3 Weight Outlier Scanner</div>
          <span style="font-size:12px;color:var(--muted)">Find extreme weights exceeding N standard deviations across the model.</span>
        </div>
        <div class="lw-edit-grid">
          <div class="lw-field">
            <label>Threshold (σ)</label>
            <input
              class="lw-input mono"
              type="number"
              step="0.5"
              min="1"
              .value=${this.outlierSigma}
              @input=${(e: Event) => {
                this.outlierSigma = (e.target as HTMLInputElement).value;
              }}
            />
          </div>
          <div class="lw-field">
            <label>Layer</label>
            <select
              class="lw-select"
              .value=${this.outlierLayer}
              @change=${(e: Event) => {
                this.outlierLayer = (e.target as HTMLSelectElement).value;
              }}
            >
              <option value="">All layers</option>
              ${Array.from({ length: st.num_layers }, (_, i) => html`<option value=${String(i)}>Layer ${i}</option>`)}
            </select>
          </div>
          <div class="lw-field">
            <label>Component</label>
            <select
              class="lw-select"
              .value=${this.outlierComponent}
              @change=${(e: Event) => {
                this.outlierComponent = (e.target as HTMLSelectElement).value;
              }}
            >
              <option value="">All components</option>
              ${COMPONENTS.map((c) => html`<option value=${c}>${c}</option>`)}
            </select>
          </div>
          <button class="btn btn-primary" ?disabled=${this.outlierBusy} @click=${() => void this.onRunOutliers()}>
            ${this.outlierBusy ? 'Scanning…' : 'Scan Outliers'}
          </button>
        </div>

        ${this.outlierOut
          ? html`
              <div class="lw-viz-label">
                <span>Flagged ${this.outlierOut.total_flagged} tensors · showing ${this.outlierOut.outliers.length} outliers ≥ ${this.outlierOut.threshold_sigma}σ</span>
              </div>
              <div class="lw-table-wrap">
                <table class="lw-table">
                  <thead>
                    <tr>
                      <th>Tensor</th>
                      <th>Format</th>
                      <th>Coord</th>
                      <th>Value</th>
                      <th>Sigma</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${this.outlierOut.outliers.map(
                      (o) => html`
                        <tr>
                          <td>${o.tensor}</td>
                          <td><span class="lw-badge exl3">${o.format}</span></td>
                          <td>[${o.peak_row}, ${o.peak_col}]</td>
                          <td>${fmtNum(o.peak_value, 4)}</td>
                          <td><strong>${fmtNum(o.outlier_ratio, 2)} σ</strong></td>
                          <td>
                            <button class="btn btn-sm btn-ghost" @click=${() => this.jumpToTensor(o.tensor, o.peak_row)}>
                              Open
                            </button>
                          </td>
                        </tr>
                      `,
                    )}
                  </tbody>
                </table>
              </div>
            `
          : emptyState('Ready to scan', 'Pick a σ threshold and click Scan Outliers.')}
      </section>
    `;
  }

  private renderDiff(): TemplateResult {
    if (this.diffRes.state === 'loading') return skeleton(5);
    if (this.diffRes.state === 'error') {
      return errorState(this.diffRes.endpoint, this.diffRes.message, () => void this.refreshDiffAndTimeline());
    }
    if (this.diffRes.state !== 'ready') return emptyState('No diff data');
    const items = this.diffRes.data.tensors;

    return html`
      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Modified Tensors (${items.length})</div>
          <div class="lw-row-actions">
            ${items.length > 0
              ? html`<button class="btn btn-sm" ?disabled=${!this.canWrite} @click=${() => void this.onRestore({ all: true })}>Restore All</button>`
              : nothing}
            <button class="btn btn-sm btn-ghost" @click=${() => void this.refreshDiffAndTimeline()}>Refresh</button>
          </div>
        </div>
        ${items.length === 0
          ? emptyState('No modified tensors', 'All model weights match their original loaded values.')
          : html`<div class="lw-table-wrap">
              <table class="lw-table">
                <thead>
                  <tr>
                    <th>Tensor</th>
                    <th>Format</th>
                    <th>RMSE</th>
                    <th>Max |Δ|</th>
                    <th>Changed</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${items.map(
                    (it) => html`
                      <tr>
                        <td>${it.name}</td>
                        <td><span class="lw-badge exl3">${it.format}</span></td>
                        <td>${fmtNum(it.rmse, 5)}</td>
                        <td>${fmtNum(it.max_abs_diff, 5)}</td>
                        <td>${((it.changed_elements / Math.max(1, it.total_elements)) * 100).toFixed(1)}%</td>
                        <td class="lw-row-actions">
                          <button class="btn btn-sm btn-ghost" @click=${() => this.jumpToTensor(it.name)}>Inspect</button>
                          <button class="btn btn-sm" ?disabled=${!this.canWrite} @click=${() => void this.onRestore({ tensor: it.name })}>Restore</button>
                        </td>
                      </tr>
                    `,
                  )}
                </tbody>
              </table>
            </div>`}
      </section>

      <section class="lw-card">
        <div class="lw-card-title">Edit Timeline (${this.timelineEvents.length})</div>
        ${this.timelineEvents.length === 0
          ? emptyState('No events yet', 'Every live edit, restore, and patch load is recorded here.')
          : html`<div class="lw-table-wrap">
              <table class="lw-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Time</th>
                    <th>Tensor</th>
                    <th>Op</th>
                    <th>Scope</th>
                    <th>Affected</th>
                    <th>Quant Mode</th>
                  </tr>
                </thead>
                <tbody>
                  ${this.timelineEvents.map(
                    (ev) => html`
                      <tr>
                        <td>${ev.id}</td>
                        <td>${fmtTs(ev.ts)}</td>
                        <td>${ev.tensor}</td>
                        <td><strong>${ev.op}</strong></td>
                        <td>${ev.scope}</td>
                        <td>${ev.affected.toLocaleString()}</td>
                        <td>${ev.quant_error?.mode ?? '—'}</td>
                      </tr>
                    `,
                  )}
                </tbody>
              </table>
            </div>`}
      </section>
    `;
  }

  private renderPatches(st: WeightsStatus): TemplateResult {
    return html`
      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Save Current Live Edits as an EXL3 Patch</div>
          <span class="lw-badge ${st.modified_tensors > 0 ? 'mod' : ''}">${st.modified_tensors} modified tensor(s)</span>
        </div>
        <div class="lw-edit-grid">
          <div class="lw-field">
            <label>Patch Name</label>
            <input
              class="lw-input mono"
              placeholder="e.g. boost-attn-l4"
              .value=${this.patchName}
              @input=${(e: Event) => {
                this.patchName = (e.target as HTMLInputElement).value;
              }}
            />
          </div>
          <div class="lw-field">
            <label>Description</label>
            <input
              class="lw-input"
              placeholder="Optional note about what this patch does"
              .value=${this.patchDesc}
              @input=${(e: Event) => {
                this.patchDesc = (e.target as HTMLInputElement).value;
              }}
            />
          </div>
          <button
            class="btn btn-primary"
            ?disabled=${st.modified_tensors === 0 || !this.patchName.trim() || !this.canWrite}
            @click=${() => void this.onSavePatch()}
          >
            Save Patch
          </button>
        </div>
      </section>

      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Saved Patches</div>
          <button class="btn btn-sm btn-ghost" @click=${() => void this.refreshPatches()}>Refresh</button>
        </div>
        ${this.patchesRes.state === 'loading'
          ? skeleton(3)
          : this.patchesRes.state === 'error'
            ? errorState(this.patchesRes.endpoint, this.patchesRes.message, () => void this.refreshPatches())
            : this.patchesRes.state !== 'ready'
              ? emptyState('No saved patches')
              : this.patchesRes.data.patches.length === 0
              ? emptyState('No saved patches', 'Patches are stored by the engine.')
              : html`<div class="lw-table-wrap">
                  <table class="lw-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Description</th>
                        <th>Tensors</th>
                        <th>Size</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      ${this.patchesRes.data.patches.map(
                        (p) => html`
                          <tr>
                            <td><strong>${p.name}</strong></td>
                            <td>${p.description || '—'}</td>
                            <td>${p.tensor_count}</td>
                            <td>${bytes(p.bytes)}</td>
                            <td class="lw-row-actions">
                              <button class="btn btn-sm btn-primary" ?disabled=${!this.canWrite} @click=${() => void this.onLoadPatch(p.name)}>Apply</button>
                              <button class="btn btn-sm btn-ghost" ?disabled=${!this.canWrite} @click=${() => void this.onDeletePatch(p.name)}>Delete</button>
                            </td>
                          </tr>
                        `,
                      )}
                    </tbody>
                  </table>
                </div>`}
      </section>

      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Export EXL3 Weights to Safetensors</div>
          <span style="font-size:12px;color:var(--muted)">Saves native EXL3 trellis + suh + svh tensors in the engine's export folder on the engine host; the full path is shown after export.</span>
        </div>
        <div class="lw-edit-grid">
          <div class="lw-field">
            <label>File Name (.safetensors)</label>
            <input
              class="lw-input mono"
              .value=${this.exportPath}
              @input=${(e: Event) => {
                this.exportPath = (e.target as HTMLInputElement).value;
              }}
            />
          </div>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;padding-bottom:8px;">
            <input
              type="checkbox"
              .checked=${this.exportModifiedOnly}
              @change=${(e: Event) => {
                this.exportModifiedOnly = (e.target as HTMLInputElement).checked;
              }}
            />
            Export modified tensors only
          </label>
          <button class="btn btn-primary" ?disabled=${this.exportBusy || !this.canWrite} @click=${() => void this.onExport()}>
            ${this.exportBusy ? 'Exporting…' : 'Export Safetensors'}
          </button>
        </div>
      </section>
    `;
  }

  render(): TemplateResult {
    return html`
      <div class="view-weights">
        <header class="lw-head">
          <div class="lw-head-title">
            <h2>Live Weights</h2>
            <span class="lw-badge exl3">EXL3 Native</span>
            ${this.statusRes.state === 'ready'
              ? html`<span class="lw-badge">${this.statusRes.data.model}</span>`
              : nothing}
          </div>
          <div class="lw-head-right">
            ${this.backends.length > 0
              ? html`<select
                  class="lw-select"
                  style="width:auto;min-width:170px"
                  .value=${this.selectedBackend ?? ''}
                  @change=${(e: Event) => {
                    this.selectedBackend = (e.target as HTMLSelectElement).value || null;
                    this.selectedName = null;
                    void this.refreshCore(true);
                  }}
                >
                  ${this.backends.map(
                    (b) => html`<option value=${b.id}>${b.label} (${b.state})</option>`,
                  )}
                </select>`
              : nothing}
            ${this.statusRes.state === 'ready' && this.statusRes.data.modified_tensors > 0
              ? html`<button class="btn btn-sm" ?disabled=${!this.canWrite} @click=${() => void this.onRestore({ all: true })}>
                  Restore All (${this.statusRes.data.modified_tensors})
                </button>`
              : nothing}
            <button class="btn btn-sm btn-ghost" @click=${() => void this.refreshCore(false)}>Refresh</button>
          </div>
        </header>

        ${this.note ? html`<div class="lw-banner ok">${this.note}</div>` : nothing}
        ${this.err ? html`<div class="lw-banner err">${this.err}</div>` : nothing}
        ${this.me && !this.canWrite
          ? html`<div class="lw-banner readonly">
              Read-only — you can inspect tensors, search, scan outliers and read patches. Editing weights, Restore, Compare/Sweep, applying patches and Export need the <code>weights:write</code> permission (admin or owner).
            </div>`
          : nothing}

        ${this.statusRes.state === 'loading'
          ? skeleton(5)
          : this.statusRes.state === 'error'
            ? errorState(this.statusRes.endpoint, this.statusRes.message, () => void this.refreshCore(true))
            : this.statusRes.state === 'ready'
              ? this.renderReady(this.statusRes.data)
              : emptyState('Engine not ready')}
      </div>
    `;
  }

  private renderReady(st: WeightsStatus): TemplateResult {
    return html`
      <div class="lw-stats">
        <div class="lw-stat">
          <span class="lw-stat-k">Loaded Tensors</span>
          <span class="lw-stat-v">${st.total_tensors}</span>
          <span class="lw-stat-sub">${st.exl3_tensors} EXL3 · ${st.plain_tensors} dense</span>
        </div>
        <div class="lw-stat">
          <span class="lw-stat-k">EXL3 Bitrates</span>
          <span class="lw-stat-v">${st.exl3_rates.length > 0 ? st.exl3_rates.map((r) => `${r}b`).join(' · ') : '—'}</span>
          <span class="lw-stat-sub">${st.num_layers} layers${st.num_experts > 0 ? ` · ${st.num_experts} experts` : ''}</span>
        </div>
        <div class="lw-stat">
          <span class="lw-stat-k">Weight Memory</span>
          <span class="lw-stat-v">${bytes(st.total_bytes)}</span>
          <span class="lw-stat-sub">In-process zero-reload</span>
        </div>
        <div class="lw-stat ${st.modified_tensors > 0 ? 'warn' : ''}">
          <span class="lw-stat-k">Modified Live</span>
          <span class="lw-stat-v">${st.modified_tensors}</span>
          <span class="lw-stat-sub">${st.timeline_count} timeline event(s)</span>
        </div>
      </div>

      <nav class="lw-tabs" aria-label="Live Weights sections">
        ${TABS.map(
          (t) => html`
            <button class="lw-tab ${this.tab === t.id ? 'on' : ''}" @click=${() => this.setTab(t.id)}>
              ${t.label}
              ${t.id === 'diff' && st.modified_tensors > 0
                ? html`<span class="lw-tab-count">${st.modified_tensors}</span>`
                : nothing}
            </button>
          `,
        )}
      </nav>

      ${this.tab === 'editor'
        ? this.renderEditor(st)
        : this.tab === 'self-rewrite'
          ? html`<qse-self-rewrite
              .backend=${this.selectedBackend}
              @weights-changed=${() => void this.refreshCore(false)}
              @open-tab=${(e: CustomEvent<WeightsTab>) => this.setTab(e.detail)}
            ></qse-self-rewrite>`
          : this.tab === 'compare'
            ? this.renderCompare()
            : this.tab === 'layers'
              ? this.renderLayers(st)
              : this.tab === 'outliers'
                ? this.renderOutliers(st)
                : this.tab === 'diff'
                  ? this.renderDiff()
                  : this.renderPatches(st)}
    `;
  }
}
