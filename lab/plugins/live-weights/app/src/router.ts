// Where the studio keeps its selection (the tab, the tensor, …): in the dashboard that is the page's
// hash; in the panel it is this module's params, which the panel hands to the studio as its
// `params` property whenever they change.

let current = new URLSearchParams();
type Listener = (params: URLSearchParams) => void;
const listeners = new Set<Listener>();

export function parseHash(): { params: URLSearchParams } {
  return { params: current };
}

export function navigate(_view: string, params: Record<string, string>): void {
  current = new URLSearchParams(params);
  for (const fn of listeners) fn(current);
}

/** Called with the new params after every `navigate`; returns the unsubscribe. */
export function onNavigate(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
