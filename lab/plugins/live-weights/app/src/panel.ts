// The plugin's panel: <lab-live-weights>, the custom element the Lab page loads from
// /dashboard/lab/live-weights/app/panel.js and puts into its panel slot.
//
// The studio (weights.ts, self-rewrite.ts) renders into the light DOM of its own elements, so the
// panel gives it a shadow root of its own with the dashboard's stylesheets adopted into it: the
// design tokens, the base styles and the studio's own sheet. Nothing here touches the dashboard's
// bundle, its router or its session.

import tokens from './tokens.css?inline';
import app from './app.css?inline';
import studio from './weights.css?inline';
import './weights';
import { onNavigate, parseHash } from './router';

type Studio = HTMLElement & { params: URLSearchParams };

class LabLiveWeights extends HTMLElement {
  connectedCallback(): void {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: 'open' });
    const sheets = [tokens, app, studio].map((text) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      return sheet;
    });
    root.adoptedStyleSheets = sheets;
    const el = document.createElement('qse-live-weights') as Studio;
    el.params = parseHash().params;
    onNavigate((params) => {
      el.params = params;
    });
    root.append(el);
  }
}

if (!customElements.get('lab-live-weights')) customElements.define('lab-live-weights', LabLiveWeights);
