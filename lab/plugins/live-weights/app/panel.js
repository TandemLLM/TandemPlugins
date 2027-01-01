// src/tokens.css?inline
var e = globalThis, t = e.ShadowRoot && (e.ShadyCSS === void 0 || e.ShadyCSS.nativeShadow) && "adoptedStyleSheets" in Document.prototype && "replace" in CSSStyleSheet.prototype, n = Symbol(), r = /* @__PURE__ */ new WeakMap(), i = class {
	constructor(e, t, r) {
		if (this._$cssResult$ = !0, r !== n) throw Error("CSSResult is not constructable. Use `unsafeCSS` or `css` instead.");
		this.cssText = e, this.t = t;
	}
	get styleSheet() {
		let e = this.o, n = this.t;
		if (t && e === void 0) {
			let t = n !== void 0 && n.length === 1;
			t && (e = r.get(n)), e === void 0 && ((this.o = e = new CSSStyleSheet()).replaceSync(this.cssText), t && r.set(n, e));
		}
		return e;
	}
	toString() {
		return this.cssText;
	}
}, a = (e) => new i(typeof e == "string" ? e : e + "", void 0, n), o = (n, r) => {
	if (t) n.adoptedStyleSheets = r.map((e) => e instanceof CSSStyleSheet ? e : e.styleSheet);
	else for (let t of r) {
		let r = document.createElement("style"), i = e.litNonce;
		i !== void 0 && r.setAttribute("nonce", i), r.textContent = t.cssText, n.appendChild(r);
	}
}, s = t ? (e) => e : (e) => e instanceof CSSStyleSheet ? ((e) => {
	let t = "";
	for (let n of e.cssRules) t += n.cssText;
	return a(t);
})(e) : e, { is: c, defineProperty: l, getOwnPropertyDescriptor: u, getOwnPropertyNames: d, getOwnPropertySymbols: ee, getPrototypeOf: te } = Object, f = globalThis, ne = f.trustedTypes, re = ne ? ne.emptyScript : "", ie = f.reactiveElementPolyfillSupport, p = (e, t) => e, m = {
	toAttribute(e, t) {
		switch (t) {
			case Boolean:
				e = e ? re : null;
				break;
			case Object:
			case Array: e = e == null ? e : JSON.stringify(e);
		}
		return e;
	},
	fromAttribute(e, t) {
		let n = e;
		switch (t) {
			case Boolean:
				n = e !== null;
				break;
			case Number:
				n = e === null ? null : Number(e);
				break;
			case Object:
			case Array: try {
				n = JSON.parse(e);
			} catch {
				n = null;
			}
		}
		return n;
	}
}, ae = (e, t) => !c(e, t), oe = {
	attribute: !0,
	type: String,
	converter: m,
	reflect: !1,
	useDefault: !1,
	hasChanged: ae
};
Symbol.metadata ??= Symbol("metadata"), f.litPropertyMetadata ??= /* @__PURE__ */ new WeakMap();
var h = class extends HTMLElement {
	static addInitializer(e) {
		this._$Ei(), (this.l ??= []).push(e);
	}
	static get observedAttributes() {
		return this.finalize(), this._$Eh && [...this._$Eh.keys()];
	}
	static createProperty(e, t = oe) {
		if (t.state && (t.attribute = !1), this._$Ei(), this.prototype.hasOwnProperty(e) && ((t = Object.create(t)).wrapped = !0), this.elementProperties.set(e, t), !t.noAccessor) {
			let n = Symbol(), r = this.getPropertyDescriptor(e, n, t);
			r !== void 0 && l(this.prototype, e, r);
		}
	}
	static getPropertyDescriptor(e, t, n) {
		let { get: r, set: i } = u(this.prototype, e) ?? {
			get() {
				return this[t];
			},
			set(e) {
				this[t] = e;
			}
		};
		return {
			get: r,
			set(t) {
				let a = r?.call(this);
				i?.call(this, t), this.requestUpdate(e, a, n);
			},
			configurable: !0,
			enumerable: !0
		};
	}
	static getPropertyOptions(e) {
		return this.elementProperties.get(e) ?? oe;
	}
	static _$Ei() {
		if (this.hasOwnProperty(p("elementProperties"))) return;
		let e = te(this);
		e.finalize(), e.l !== void 0 && (this.l = [...e.l]), this.elementProperties = new Map(e.elementProperties);
	}
	static finalize() {
		if (this.hasOwnProperty(p("finalized"))) return;
		if (this.finalized = !0, this._$Ei(), this.hasOwnProperty(p("properties"))) {
			let e = this.properties, t = [...d(e), ...ee(e)];
			for (let n of t) this.createProperty(n, e[n]);
		}
		let e = this[Symbol.metadata];
		if (e !== null) {
			let t = litPropertyMetadata.get(e);
			if (t !== void 0) for (let [e, n] of t) this.elementProperties.set(e, n);
		}
		this._$Eh = /* @__PURE__ */ new Map();
		for (let [e, t] of this.elementProperties) {
			let n = this._$Eu(e, t);
			n !== void 0 && this._$Eh.set(n, e);
		}
		this.elementStyles = this.finalizeStyles(this.styles);
	}
	static finalizeStyles(e) {
		let t = [];
		if (Array.isArray(e)) {
			let n = new Set(e.flat(1 / 0).reverse());
			for (let e of n) t.unshift(s(e));
		} else e !== void 0 && t.push(s(e));
		return t;
	}
	static _$Eu(e, t) {
		let n = t.attribute;
		return !1 === n ? void 0 : typeof n == "string" ? n : typeof e == "string" ? e.toLowerCase() : void 0;
	}
	constructor() {
		super(), this._$Ep = void 0, this.isUpdatePending = !1, this.hasUpdated = !1, this._$Em = null, this._$Ev();
	}
	_$Ev() {
		this._$ES = new Promise((e) => this.enableUpdating = e), this._$AL = /* @__PURE__ */ new Map(), this._$E_(), this.requestUpdate(), this.constructor.l?.forEach((e) => e(this));
	}
	addController(e) {
		(this._$EO ??= /* @__PURE__ */ new Set()).add(e), this.renderRoot !== void 0 && this.isConnected && e.hostConnected?.();
	}
	removeController(e) {
		this._$EO?.delete(e);
	}
	_$E_() {
		let e = /* @__PURE__ */ new Map(), t = this.constructor.elementProperties;
		for (let n of t.keys()) this.hasOwnProperty(n) && (e.set(n, this[n]), delete this[n]);
		e.size > 0 && (this._$Ep = e);
	}
	createRenderRoot() {
		let e = this.shadowRoot ?? this.attachShadow(this.constructor.shadowRootOptions);
		return o(e, this.constructor.elementStyles), e;
	}
	connectedCallback() {
		this.renderRoot ??= this.createRenderRoot(), this.enableUpdating(!0), this._$EO?.forEach((e) => e.hostConnected?.());
	}
	enableUpdating(e) {}
	disconnectedCallback() {
		this._$EO?.forEach((e) => e.hostDisconnected?.());
	}
	attributeChangedCallback(e, t, n) {
		this._$AK(e, n);
	}
	_$ET(e, t) {
		let n = this.constructor.elementProperties.get(e), r = this.constructor._$Eu(e, n);
		if (r !== void 0 && !0 === n.reflect) {
			let i = (n.converter?.toAttribute === void 0 ? m : n.converter).toAttribute(t, n.type);
			this._$Em = e, i == null ? this.removeAttribute(r) : this.setAttribute(r, i), this._$Em = null;
		}
	}
	_$AK(e, t) {
		let n = this.constructor, r = n._$Eh.get(e);
		if (r !== void 0 && this._$Em !== r) {
			let e = n.getPropertyOptions(r), i = typeof e.converter == "function" ? { fromAttribute: e.converter } : e.converter?.fromAttribute === void 0 ? m : e.converter;
			this._$Em = r;
			let a = i.fromAttribute(t, e.type);
			this[r] = a ?? this._$Ej?.get(r) ?? a, this._$Em = null;
		}
	}
	requestUpdate(e, t, n, r = !1, i) {
		if (e !== void 0) {
			let a = this.constructor;
			if (!1 === r && (i = this[e]), n ??= a.getPropertyOptions(e), !((n.hasChanged ?? ae)(i, t) || n.useDefault && n.reflect && i === this._$Ej?.get(e) && !this.hasAttribute(a._$Eu(e, n)))) return;
			this.C(e, t, n);
		}
		!1 === this.isUpdatePending && (this._$ES = this._$EP());
	}
	C(e, t, { useDefault: n, reflect: r, wrapped: i }, a) {
		n && !(this._$Ej ??= /* @__PURE__ */ new Map()).has(e) && (this._$Ej.set(e, a ?? t ?? this[e]), !0 !== i || a !== void 0) || (this._$AL.has(e) || (this.hasUpdated || n || (t = void 0), this._$AL.set(e, t)), !0 === r && this._$Em !== e && (this._$Eq ??= /* @__PURE__ */ new Set()).add(e));
	}
	async _$EP() {
		this.isUpdatePending = !0;
		try {
			await this._$ES;
		} catch (e) {
			Promise.reject(e);
		}
		let e = this.scheduleUpdate();
		return e != null && await e, !this.isUpdatePending;
	}
	scheduleUpdate() {
		return this.performUpdate();
	}
	performUpdate() {
		if (!this.isUpdatePending) return;
		if (!this.hasUpdated) {
			if (this.renderRoot ??= this.createRenderRoot(), this._$Ep) {
				for (let [e, t] of this._$Ep) this[e] = t;
				this._$Ep = void 0;
			}
			let e = this.constructor.elementProperties;
			if (e.size > 0) for (let [t, n] of e) {
				let { wrapped: e } = n, r = this[t];
				!0 !== e || this._$AL.has(t) || r === void 0 || this.C(t, void 0, n, r);
			}
		}
		let e = !1, t = this._$AL;
		try {
			e = this.shouldUpdate(t), e ? (this.willUpdate(t), this._$EO?.forEach((e) => e.hostUpdate?.()), this.update(t)) : this._$EM();
		} catch (t) {
			throw e = !1, this._$EM(), t;
		}
		e && this._$AE(t);
	}
	willUpdate(e) {}
	_$AE(e) {
		this._$EO?.forEach((e) => e.hostUpdated?.()), this.hasUpdated || (this.hasUpdated = !0, this.firstUpdated(e)), this.updated(e);
	}
	_$EM() {
		this._$AL = /* @__PURE__ */ new Map(), this.isUpdatePending = !1;
	}
	get updateComplete() {
		return this.getUpdateComplete();
	}
	getUpdateComplete() {
		return this._$ES;
	}
	shouldUpdate(e) {
		return !0;
	}
	update(e) {
		this._$Eq &&= this._$Eq.forEach((e) => this._$ET(e, this[e])), this._$EM();
	}
	updated(e) {}
	firstUpdated(e) {}
};
h.elementStyles = [], h.shadowRootOptions = { mode: "open" }, h[p("elementProperties")] = /* @__PURE__ */ new Map(), h[p("finalized")] = /* @__PURE__ */ new Map(), ie?.({ ReactiveElement: h }), (f.reactiveElementVersions ??= []).push("2.1.2");
// ../../../../../verify/app-lab-pr/dashboard/node_modules/lit-html/lit-html.js
var se = globalThis, ce = (e) => e, g = se.trustedTypes, le = g ? g.createPolicy("lit-html", { createHTML: (e) => e }) : void 0, ue = "$lit$", _ = `lit$${Math.random().toFixed(9).slice(2)}$`, de = "?" + _, fe = `<${de}>`, v = document, y = () => v.createComment(""), b = (e) => e === null || typeof e != "object" && typeof e != "function", x = Array.isArray, pe = (e) => x(e) || typeof e?.[Symbol.iterator] == "function", S = "[ 	\n\f\r]", C = /<(?:(!--|\/[^a-zA-Z])|(\/?[a-zA-Z][^>\s]*)|(\/?$))/g, me = /-->/g, he = />/g, w = RegExp(`>|${S}(?:([^\\s"'>=/]+)(${S}*=${S}*(?:[^ \t\n\f\r"'\`<>=]|("|')|))|$)`, "g"), ge = /'/g, _e = /"/g, ve = /^(?:script|style|textarea|title)$/i, ye = (e) => (t, ...n) => ({
	_$litType$: e,
	strings: t,
	values: n
}), T = ye(1), E = ye(2), D = Symbol.for("lit-noChange"), O = Symbol.for("lit-nothing"), be = /* @__PURE__ */ new WeakMap(), k = v.createTreeWalker(v, 129);
function xe(e, t) {
	if (!x(e) || !e.hasOwnProperty("raw")) throw Error("invalid template strings array");
	return le === void 0 ? t : le.createHTML(t);
}
var Se = (e, t) => {
	let n = e.length - 1, r = [], i, a = t === 2 ? "<svg>" : t === 3 ? "<math>" : "", o = C;
	for (let t = 0; t < n; t++) {
		let n = e[t], s, c, l = -1, u = 0;
		for (; u < n.length && (o.lastIndex = u, c = o.exec(n), c !== null);) u = o.lastIndex, o === C ? c[1] === "!--" ? o = me : c[1] === void 0 ? c[2] === void 0 ? c[3] !== void 0 && (o = w) : (ve.test(c[2]) && (i = RegExp("</" + c[2], "g")), o = w) : o = he : o === w ? c[0] === ">" ? (o = i ?? C, l = -1) : c[1] === void 0 ? l = -2 : (l = o.lastIndex - c[2].length, s = c[1], o = c[3] === void 0 ? w : c[3] === "\"" ? _e : ge) : o === _e || o === ge ? o = w : o === me || o === he ? o = C : (o = w, i = void 0);
		let d = o === w && e[t + 1].startsWith("/>") ? " " : "";
		a += o === C ? n + fe : l >= 0 ? (r.push(s), n.slice(0, l) + ue + n.slice(l) + _ + d) : n + _ + (l === -2 ? t : d);
	}
	return [xe(e, a + (e[n] || "<?>") + (t === 2 ? "</svg>" : t === 3 ? "</math>" : "")), r];
}, A = class e {
	constructor({ strings: t, _$litType$: n }, r) {
		let i;
		this.parts = [];
		let a = 0, o = 0, s = t.length - 1, c = this.parts, [l, u] = Se(t, n);
		if (this.el = e.createElement(l, r), k.currentNode = this.el.content, n === 2 || n === 3) {
			let e = this.el.content.firstChild;
			e.replaceWith(...e.childNodes);
		}
		for (; (i = k.nextNode()) !== null && c.length < s;) {
			if (i.nodeType === 1) {
				if (i.hasAttributes()) for (let e of i.getAttributeNames()) if (e.endsWith(ue)) {
					let t = u[o++], n = i.getAttribute(e).split(_), r = /([.?@])?(.*)/.exec(t);
					c.push({
						type: 1,
						index: a,
						name: r[2],
						strings: n,
						ctor: r[1] === "." ? we : r[1] === "?" ? Te : r[1] === "@" ? Ee : N
					}), i.removeAttribute(e);
				} else e.startsWith(_) && (c.push({
					type: 6,
					index: a
				}), i.removeAttribute(e));
				if (ve.test(i.tagName)) {
					let e = i.textContent.split(_), t = e.length - 1;
					if (t > 0) {
						i.textContent = g ? g.emptyScript : "";
						for (let n = 0; n < t; n++) i.append(e[n], y()), k.nextNode(), c.push({
							type: 2,
							index: ++a
						});
						i.append(e[t], y());
					}
				}
			} else if (i.nodeType === 8) {
				if (i.data === de) c.push({
					type: 2,
					index: a
				});
				else {
					let e = -1;
					for (; (e = i.data.indexOf(_, e + 1)) !== -1;) c.push({
						type: 7,
						index: a
					}), e += _.length - 1;
				}
			}
			a++;
		}
	}
	static createElement(e, t) {
		let n = v.createElement("template");
		return n.innerHTML = e, n;
	}
};
function j(e, t, n = e, r) {
	if (t === D) return t;
	let i = r === void 0 ? n._$Cl : n._$Co?.[r], a = b(t) ? void 0 : t._$litDirective$;
	return i?.constructor !== a && (i?._$AO?.(!1), a === void 0 ? i = void 0 : (i = new a(e), i._$AT(e, n, r)), r === void 0 ? n._$Cl = i : (n._$Co ??= [])[r] = i), i !== void 0 && (t = j(e, i._$AS(e, t.values), i, r)), t;
}
var Ce = class {
	constructor(e, t) {
		this._$AV = [], this._$AN = void 0, this._$AD = e, this._$AM = t;
	}
	get parentNode() {
		return this._$AM.parentNode;
	}
	get _$AU() {
		return this._$AM._$AU;
	}
	u(e) {
		let { el: { content: t }, parts: n } = this._$AD, r = (e?.creationScope ?? v).importNode(t, !0);
		k.currentNode = r;
		let i = k.nextNode(), a = 0, o = 0, s = n[0];
		for (; s !== void 0;) {
			if (a === s.index) {
				let t;
				s.type === 2 ? t = new M(i, i.nextSibling, this, e) : s.type === 1 ? t = new s.ctor(i, s.name, s.strings, this, e) : s.type === 6 && (t = new De(i, this, e)), this._$AV.push(t), s = n[++o];
			}
			a !== s?.index && (i = k.nextNode(), a++);
		}
		return k.currentNode = v, r;
	}
	p(e) {
		let t = 0;
		for (let n of this._$AV) n !== void 0 && (n.strings === void 0 ? n._$AI(e[t]) : (n._$AI(e, n, t), t += n.strings.length - 2)), t++;
	}
}, M = class e {
	get _$AU() {
		return this._$AM?._$AU ?? this._$Cv;
	}
	constructor(e, t, n, r) {
		this.type = 2, this._$AH = O, this._$AN = void 0, this._$AA = e, this._$AB = t, this._$AM = n, this.options = r, this._$Cv = r?.isConnected ?? !0;
	}
	get parentNode() {
		let e = this._$AA.parentNode, t = this._$AM;
		return t !== void 0 && e?.nodeType === 11 && (e = t.parentNode), e;
	}
	get startNode() {
		return this._$AA;
	}
	get endNode() {
		return this._$AB;
	}
	_$AI(e, t = this) {
		e = j(this, e, t), b(e) ? e === O || e == null || e === "" ? (this._$AH !== O && this._$AR(), this._$AH = O) : e !== this._$AH && e !== D && this._(e) : e._$litType$ === void 0 ? e.nodeType === void 0 ? pe(e) ? this.k(e) : this._(e) : this.T(e) : this.$(e);
	}
	O(e) {
		return this._$AA.parentNode.insertBefore(e, this._$AB);
	}
	T(e) {
		this._$AH !== e && (this._$AR(), this._$AH = this.O(e));
	}
	_(e) {
		this._$AH !== O && b(this._$AH) ? this._$AA.nextSibling.data = e : this.T(v.createTextNode(e)), this._$AH = e;
	}
	$(e) {
		let { values: t, _$litType$: n } = e, r = typeof n == "number" ? this._$AC(e) : (n.el === void 0 && (n.el = A.createElement(xe(n.h, n.h[0]), this.options)), n);
		if (this._$AH?._$AD === r) this._$AH.p(t);
		else {
			let e = new Ce(r, this), n = e.u(this.options);
			e.p(t), this.T(n), this._$AH = e;
		}
	}
	_$AC(e) {
		let t = be.get(e.strings);
		return t === void 0 && be.set(e.strings, t = new A(e)), t;
	}
	k(t) {
		x(this._$AH) || (this._$AH = [], this._$AR());
		let n = this._$AH, r, i = 0;
		for (let a of t) i === n.length ? n.push(r = new e(this.O(y()), this.O(y()), this, this.options)) : r = n[i], r._$AI(a), i++;
		i < n.length && (this._$AR(r && r._$AB.nextSibling, i), n.length = i);
	}
	_$AR(e = this._$AA.nextSibling, t) {
		for (this._$AP?.(!1, !0, t); e !== this._$AB;) {
			let t = ce(e).nextSibling;
			ce(e).remove(), e = t;
		}
	}
	setConnected(e) {
		this._$AM === void 0 && (this._$Cv = e, this._$AP?.(e));
	}
}, N = class {
	get tagName() {
		return this.element.tagName;
	}
	get _$AU() {
		return this._$AM._$AU;
	}
	constructor(e, t, n, r, i) {
		this.type = 1, this._$AH = O, this._$AN = void 0, this.element = e, this.name = t, this._$AM = r, this.options = i, n.length > 2 || n[0] !== "" || n[1] !== "" ? (this._$AH = Array(n.length - 1).fill(/* @__PURE__ */ new String()), this.strings = n) : this._$AH = O;
	}
	_$AI(e, t = this, n, r) {
		let i = this.strings, a = !1;
		if (i === void 0) e = j(this, e, t, 0), a = !b(e) || e !== this._$AH && e !== D, a && (this._$AH = e);
		else {
			let r = e, o, s;
			for (e = i[0], o = 0; o < i.length - 1; o++) s = j(this, r[n + o], t, o), s === D && (s = this._$AH[o]), a ||= !b(s) || s !== this._$AH[o], s === O ? e = O : e !== O && (e += (s ?? "") + i[o + 1]), this._$AH[o] = s;
		}
		a && !r && this.j(e);
	}
	j(e) {
		e === O ? this.element.removeAttribute(this.name) : this.element.setAttribute(this.name, e ?? "");
	}
}, we = class extends N {
	constructor() {
		super(...arguments), this.type = 3;
	}
	j(e) {
		this.element[this.name] = e === O ? void 0 : e;
	}
}, Te = class extends N {
	constructor() {
		super(...arguments), this.type = 4;
	}
	j(e) {
		this.element.toggleAttribute(this.name, !!e && e !== O);
	}
}, Ee = class extends N {
	constructor(e, t, n, r, i) {
		super(e, t, n, r, i), this.type = 5;
	}
	_$AI(e, t = this) {
		if ((e = j(this, e, t, 0) ?? O) === D) return;
		let n = this._$AH, r = e === O && n !== O || e.capture !== n.capture || e.once !== n.once || e.passive !== n.passive, i = e !== O && (n === O || r);
		r && this.element.removeEventListener(this.name, this, n), i && this.element.addEventListener(this.name, this, e), this._$AH = e;
	}
	handleEvent(e) {
		typeof this._$AH == "function" ? this._$AH.call(this.options?.host ?? this.element, e) : this._$AH.handleEvent(e);
	}
}, De = class {
	constructor(e, t, n) {
		this.element = e, this.type = 6, this._$AN = void 0, this._$AM = t, this.options = n;
	}
	get _$AU() {
		return this._$AM._$AU;
	}
	_$AI(e) {
		j(this, e);
	}
}, Oe = se.litHtmlPolyfillSupport;
Oe?.(A, M), (se.litHtmlVersions ??= []).push("3.3.3");
var ke = (e, t, n) => {
	let r = n?.renderBefore ?? t, i = r._$litPart$;
	if (i === void 0) {
		let e = n?.renderBefore ?? null;
		r._$litPart$ = i = new M(t.insertBefore(y(), e), e, void 0, n ?? {});
	}
	return i._$AI(e), i;
}, P = globalThis, F = class extends h {
	constructor() {
		super(...arguments), this.renderOptions = { host: this }, this._$Do = void 0;
	}
	createRenderRoot() {
		let e = super.createRenderRoot();
		return this.renderOptions.renderBefore ??= e.firstChild, e;
	}
	update(e) {
		let t = this.render();
		this.hasUpdated || (this.renderOptions.isConnected = this.isConnected), super.update(e), this._$Do = ke(t, this.renderRoot, this.renderOptions);
	}
	connectedCallback() {
		super.connectedCallback(), this._$Do?.setConnected(!0);
	}
	disconnectedCallback() {
		super.disconnectedCallback(), this._$Do?.setConnected(!1);
	}
	render() {
		return D;
	}
};
F._$litElement$ = !0, F.finalized = !0, P.litElementHydrateSupport?.({ LitElement: F });
var Ae = P.litElementPolyfillSupport;
Ae?.({ LitElement: F }), (P.litElementVersions ??= []).push("4.2.2");
// ../../../../../verify/app-lab-pr/dashboard/node_modules/@lit/reactive-element/decorators/custom-element.js
var je = (e) => (t, n) => {
	n === void 0 ? customElements.define(e, t) : n.addInitializer(() => {
		customElements.define(e, t);
	});
}, Me = {
	attribute: !0,
	type: String,
	converter: m,
	reflect: !1,
	hasChanged: ae
}, Ne = (e = Me, t, n) => {
	let { kind: r, metadata: i } = n, a = globalThis.litPropertyMetadata.get(i);
	if (a === void 0 && globalThis.litPropertyMetadata.set(i, a = /* @__PURE__ */ new Map()), r === "setter" && ((e = Object.create(e)).wrapped = !0), a.set(n.name, e), r === "accessor") {
		let { name: r } = n;
		return {
			set(n) {
				let i = t.get.call(this);
				t.set.call(this, n), this.requestUpdate(r, i, e, !0, n);
			},
			init(t) {
				return t !== void 0 && this.C(r, void 0, e, t), t;
			}
		};
	}
	if (r === "setter") {
		let { name: r } = n;
		return function(n) {
			let i = this[r];
			t.call(this, n), this.requestUpdate(r, i, e, !0, n);
		};
	}
	throw Error("Unsupported decorator location: " + r);
};
function Pe(e) {
	return (t, n) => typeof n == "object" ? Ne(e, t, n) : ((e, t, n) => {
		let r = t.hasOwnProperty(n);
		return t.constructor.createProperty(n, e), r ? Object.getOwnPropertyDescriptor(t, n) : void 0;
	})(e, t, n);
}
// ../../../../../verify/app-lab-pr/dashboard/node_modules/@lit/reactive-element/decorators/state.js
function I(e) {
	return Pe({
		...e,
		state: !0,
		attribute: !1
	});
}
// src/client.ts
var Fe = class extends Error {
	constructor(e, t, n, r = "error", i = null) {
		super(n), this.endpoint = e, this.status = t, this.type = r, this.body = i, this.name = "ApiError";
	}
}, Ie = "";
async function L(e, t = {}, n = "json") {
	let r, i = new Headers(t.headers);
	t.body !== void 0 && !i.has("Content-Type") && i.set("Content-Type", "application/json");
	try {
		r = await fetch(Ie + e, {
			credentials: "same-origin",
			cache: "no-store",
			...t,
			headers: i
		});
	} catch (t) {
		throw new Fe(e, 0, `engine unreachable (${t.message})`, "offline");
	}
	if (!r.ok) {
		let t = null;
		try {
			t = await r.json();
		} catch {
			t = null;
		}
		throw new Fe(e, r.status, t?.error?.message ?? `HTTP ${r.status}`, t?.error?.type ?? "error", t);
	}
	if (n !== "none") return n === "text" ? await r.text() : n === "response" ? r : await r.json();
}
function R(e) {
	return e instanceof Fe ? {
		endpoint: e.endpoint,
		message: e.message,
		status: e.status
	} : {
		endpoint: "",
		message: e?.message ?? String(e),
		status: 0
	};
}
// src/api.ts
var z = { "Content-Type": "application/json" };
function Le(e) {
	return e === "element" ? "cell" : e === "row_range" ? "row" : e === "col_range" ? "col" : e;
}
function Re(e) {
	return e === "tensor" ? "plain" : e;
}
function B(e) {
	if (!e) return null;
	try {
		let t = new URL(e, "https://invalid.local");
		return t.protocol === "http:" || t.protocol === "https:" ? e : null;
	} catch {
		return null;
	}
}
function V(e, t, n) {
	let r = new URLSearchParams();
	if (n) for (let [e, t] of Object.entries(n)) t != null && t !== "" && r.set(e, String(t));
	let i = r.toString();
	return `/v1/engine/lab/live-weights${e}${i ? `?${i}` : ""}`;
}
var H = {
	backends() {
		return Promise.resolve({ backends: [{
			id: "lab",
			label: "This engine",
			kind: "tandemllm",
			url: "",
			state: "ready"
		}] });
	},
	status(e) {
		return L(V("/status", e));
	},
	listTensors(e, t = {}) {
		return L(V("/tensors", e, {
			q: t.q,
			layer: t.layer,
			component: t.component,
			format: t.format ? Re(t.format) : null,
			modified: t.modified ? 1 : void 0,
			expert: t.expert,
			limit: t.limit ?? 500,
			offset: t.offset ?? 0
		}));
	},
	inspectTensor(e, t, n = {}) {
		return L(V("/tensor", e, {
			name: t,
			row: n.row ?? 0,
			col_offset: n.col_offset ?? 0,
			col_limit: n.col_limit ?? 64,
			preview_h: n.preview_h ?? 40,
			preview_w: n.preview_w ?? 64
		}));
	},
	searchValues(e, t) {
		return L(V("/search", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify(t)
		});
	},
	applyEdit(e, t) {
		return L(V("/edit", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify({
				...t,
				scope: Le(t.scope)
			})
		});
	},
	restore(e, t) {
		return L(V("/restore", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify(t)
		});
	},
	diff(e) {
		return L(V("/diff", e));
	},
	timeline(e, t = 200) {
		return L(V("/timeline", e, { limit: t }));
	},
	layerTracks(e, t = !0) {
		return L(V("/layers", e, { quick: +!!t }));
	},
	outlierScan(e, t) {
		return L(V("/outliers", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify(t)
		});
	},
	compare(e, t) {
		return L(V("/compare", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify(t)
		});
	},
	sweep(e, t) {
		return L(V("/sweep", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify({
				...t,
				scope: Le(t.scope ?? "tensor")
			})
		});
	},
	listPatches(e) {
		return L(V("/patches", e));
	},
	savePatch(e, t) {
		return L(V("/patches/save", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify(t)
		});
	},
	loadPatch(e, t) {
		return L(V("/patches/load", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify({ name: t })
		});
	},
	deletePatch(e, t) {
		return L(V(`/patches/${encodeURIComponent(t)}`, e), { method: "DELETE" });
	},
	exportSafetensors(e, t) {
		return L(V("/export", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify(t)
		});
	},
	srStatus(e) {
		return L(V("/self-rewrite/status", e));
	},
	srListRecipes(e) {
		return L(V("/self-rewrite/recipes", e));
	},
	srSaveRecipe(e, t) {
		return L(V("/self-rewrite/recipes", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify(t)
		});
	},
	srDuplicateRecipe(e, t) {
		return L(V("/self-rewrite/recipes/duplicate", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify(t)
		});
	},
	srDeleteRecipe(e, t) {
		return L(V(`/self-rewrite/recipes/${encodeURIComponent(t)}`, e), { method: "DELETE" });
	},
	srWorkload(e, t = 100) {
		return L(V("/self-rewrite/workload", e, { limit: t }));
	},
	srSetWorkloadCapture(e, t) {
		return L(V("/self-rewrite/workload/config", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify({ enabled: t })
		});
	},
	srAddWorkloadSample(e, t) {
		return L(V("/self-rewrite/workload/add", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify(t)
		});
	},
	srClearWorkload(e) {
		return L(V("/self-rewrite/workload/clear", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify({})
		});
	},
	srDeleteWorkloadSample(e, t) {
		return L(V(`/self-rewrite/workload/${t}`, e), { method: "DELETE" });
	},
	srRunRecipe(e, t) {
		return L(V("/self-rewrite/run", e), {
			method: "POST",
			headers: z,
			body: JSON.stringify(t)
		});
	},
	srListRuns(e, t = 30) {
		return L(V("/self-rewrite/runs", e, { limit: t }));
	}
}, ze = { async me() {
	return {};
} }, Be = (e, t) => !0;
new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
function U(e, t = 2) {
	if (e == null || !Number.isFinite(e)) return "—";
	let n = Math.abs(e);
	return n >= 1e9 ? `${(e / 1e9).toFixed(t)} GB` : n >= 1e6 ? `${(e / 1e6).toFixed(t)} MB` : n >= 1e3 ? `${(e / 1e3).toFixed(t)} KB` : `${e} B`;
}
// src/router.ts
var Ve = new URLSearchParams(), He = /* @__PURE__ */ new Set();
function Ue() {
	return { params: Ve };
}
function We(e, t) {
	Ve = new URLSearchParams(t);
	for (let e of He) e(Ve);
}
function Ge(e) {
	return He.add(e), () => He.delete(e);
}
// src/base.ts
var Ke = class extends F {
	createRenderRoot() {
		return this;
	}
};
// src/bits.ts
function qe(e) {
	return E`<svg class="icon" viewBox="0 0 20 20" aria-hidden="true" width="18" height="18">${Je[e] ?? ""}</svg>`;
}
var W = (e) => E`<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${e}</g>`, Je = {
	usage: E`<rect x="2" y="3" width="3.5" height="3.5" rx=".8" fill="currentColor"/><rect x="7" y="3" width="3.5" height="3.5" rx=".8" fill="currentColor" opacity=".55"/><rect x="12" y="3" width="3.5" height="3.5" rx=".8" fill="currentColor"/><rect x="2" y="8" width="3.5" height="3.5" rx=".8" fill="currentColor" opacity=".35"/><rect x="7" y="8" width="3.5" height="3.5" rx=".8" fill="currentColor"/><rect x="12" y="8" width="3.5" height="3.5" rx=".8" fill="currentColor" opacity=".7"/><rect x="2" y="13" width="3.5" height="3.5" rx=".8" fill="currentColor" opacity=".8"/><rect x="7" y="13" width="3.5" height="3.5" rx=".8" fill="currentColor" opacity=".3"/><rect x="12" y="13" width="3.5" height="3.5" rx=".8" fill="currentColor"/>`,
	performance: E`<path d="M2.5 14.5 7 8.5l3.5 3.5 6.5-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 17.5h15" stroke="currentColor" stroke-width="1.2" opacity=".5"/>`,
	dev: E`<path d="m6.5 6-4 4 4 4M13.5 6l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.5 3.5 8.5 16.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".6"/>`,
	playground: E`<path d="M3 4.5h14v9H8.5L5 16.5v-3H3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M6.5 8h7M6.5 10.5h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".7"/><circle cx="15.5" cy="6.5" r="1.6" fill="currentColor"/>`,
	weights: E`<path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".55"/><circle cx="7.5" cy="5.5" r="2.1" fill="currentColor"/><circle cx="13" cy="10" r="2.1" fill="currentColor"/><circle cx="8.5" cy="14.5" r="2.1" fill="currentColor"/>`,
	system: E`<rect x="2.5" y="3.5" width="15" height="9" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6 16.5h8M10 12.5v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="6" cy="8" r="1.2" fill="currentColor"/><path d="M9 8h5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".6"/>`,
	conductor: E`<circle cx="10" cy="10" r="2.2" fill="currentColor"/><path d="M10 3v3.5M10 13.5V17M3 10h3.5M13.5 10H17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="m5.2 5.2 2.3 2.3M12.5 12.5l2.3 2.3M14.8 5.2l-2.3 2.3M7.5 12.5l-2.3 2.3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".55"/>`,
	backends: E`<rect x="2.5" y="3" width="15" height="4.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="2.5" y="12.5" width="15" height="4.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="5.5" cy="5.25" r="1" fill="currentColor"/><circle cx="5.5" cy="14.75" r="1" fill="currentColor"/><path d="M10 7.5v5" stroke="currentColor" stroke-width="1.6" opacity=".6"/>`,
	setup: E`<path d="M3 16.5h4.2v-4.2h4.2V8.1h4.2V3.9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="15.6" cy="3.9" r="1.6" fill="currentColor"/><path d="M3 16.5h14" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".45"/>`,
	sun: E`<circle cx="10" cy="10" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
	moon: E`<path d="M15.5 12.4A6.5 6.5 0 0 1 7.6 4.5a6.5 6.5 0 1 0 7.9 7.9Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`,
	out: E`<path d="M12 3.5h3.5a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H12M3.5 10h9M9.5 6.5 13 10l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
	copy: E`<rect x="7" y="7" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M13 7V4.5a1.5 1.5 0 0 0-1.5-1.5h-7A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13H7" fill="none" stroke="currentColor" stroke-width="1.6"/>`,
	x: E`<path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
	external: E`<path d="M11 3.5h5.5V9M16.5 3.5 9 11M14.5 11.5v4a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
	play: E`<path d="M6 4.5v11l9-5.5z" fill="currentColor"/>`,
	pause: E`<rect x="5" y="4.5" width="3.5" height="11" rx=".8" fill="currentColor"/><rect x="11.5" y="4.5" width="3.5" height="11" rx=".8" fill="currentColor"/>`,
	down: E`<path d="M10 3.5v12M5.5 11 10 15.5 14.5 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
	trash: E`<path d="M4 5.5h12M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M6 5.5l.7 10a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9l.7-10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
	warn: E`<path d="M10 3 2.5 16h15L10 3Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 8v3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="13.8" r="1" fill="currentColor"/>`,
	info: E`<circle cx="10" cy="10" r="7.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 9v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="6.3" r="1" fill="currentColor"/>`,
	check: E`<path d="m4 10.5 4 4 8-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
	wrap: E`<path d="M3 5h14M3 10h9.5a2.5 2.5 0 0 1 0 5H10M3 15h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="m11.5 13 -1.8 2 1.8 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
	search: E`<circle cx="8.5" cy="8.5" r="5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m12.5 12.5 4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
	stop: E`<rect x="5" y="5" width="10" height="10" rx="1.5" fill="currentColor"/>`,
	send: E`<path d="M3 10 17 3.5 13.5 17 10 11.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`,
	edit: E`<path d="M4 16h3.5L16 7.5a1.5 1.5 0 0 0 0-2.1l-1.4-1.4a1.5 1.5 0 0 0-2.1 0L4 12.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="m11.5 5 3.5 3.5" stroke="currentColor" stroke-width="1.6"/>`,
	plus: E`<path d="M10 4v12M4 10h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
	sliders: E`<path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".5"/><circle cx="7" cy="6" r="2" fill="var(--bg-2, #1c242d)" stroke="currentColor" stroke-width="1.6"/><circle cx="13" cy="10" r="2" fill="var(--bg-2, #1c242d)" stroke="currentColor" stroke-width="1.6"/><circle cx="8.5" cy="14" r="2" fill="var(--bg-2, #1c242d)" stroke="currentColor" stroke-width="1.6"/>`,
	refresh: E`<path d="M16 10a6 6 0 1 1-1.8-4.3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M16.5 3v4h-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`,
	chat: E`<path d="M3.5 5.5A2 2 0 0 1 5.5 3.5h9a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-3.8 3v-3H5.5a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7 7.5h6M7 10h3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>`,
	menu: E`<path d="M3.5 6h13M3.5 10h13M3.5 14h13" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,
	panel: E`<rect x="2.5" y="3.5" width="15" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12.5 3.5v13" stroke="currentColor" stroke-width="1.6"/><path d="M14.3 7h1.5M14.3 9.5h1.5M14.3 12h1.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".7"/>`,
	terminal: E`<rect x="2.5" y="3.5" width="15" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="m5.5 7.5 3 2.5-3 2.5M10 13h4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
	preview: E`<rect x="2.5" y="3.5" width="15" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M2.5 7h15" stroke="currentColor" stroke-width="1.6"/><circle cx="5" cy="5.3" r=".9" fill="currentColor"/><circle cx="7.5" cy="5.3" r=".9" fill="currentColor"/><path d="m8 13.5 2-2.5 1.5 1.5 2-3 2 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" opacity=".75"/>`,
	folder: E`<path d="M2.5 6a1.5 1.5 0 0 1 1.5-1.5h3.6l1.8 2H16a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`,
	file: E`<path d="M5.5 2.5h6l4 4v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M11.5 2.5v4h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`,
	doc: E`<path d="M5.5 2.5h6l4 4v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7 10h6M7 13h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity=".7"/>`,
	diff: E`<path d="M6 3.5v13M3 6.5h6M3 13.5h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M11 13.5h6M14 3.5v6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".6"/>`,
	image: E`<rect x="2.5" y="3.5" width="15" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="7" cy="8" r="1.5" fill="currentColor" opacity=".7"/><path d="m4 15 4-4.5 3 3 2.5-3 3.5 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>`,
	pin: E`<path d="M8 3h4l-.5 5 2.5 2.5V12H6v-1.5L8.5 8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M10 12v5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
	more: E`<circle cx="4.5" cy="10" r="1.5" fill="currentColor"/><circle cx="10" cy="10" r="1.5" fill="currentColor"/><circle cx="15.5" cy="10" r="1.5" fill="currentColor"/>`,
	left: E`<path d="m12 4.5-5.5 5.5 5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
	right: E`<path d="m8 4.5 5.5 5.5L8 15.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
	"dock-right": E`<rect x="2.5" y="3.5" width="15" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M11.5 3.5v13" stroke="currentColor" stroke-width="1.6"/><rect x="12.5" y="5" width="4" height="10" fill="currentColor" opacity=".35"/>`,
	"dock-bottom": E`<rect x="2.5" y="3.5" width="15" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M2.5 11h15" stroke="currentColor" stroke-width="1.6"/><rect x="4" y="12" width="12" height="3.5" fill="currentColor" opacity=".35"/>`,
	overview: W(E`<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="11" y="3" width="6" height="6" rx="1"/><rect x="3" y="11" width="6" height="6" rx="1"/><rect x="11" y="11" width="6" height="6" rx="1"/>`),
	hardware: W(E`<rect x="5" y="5" width="10" height="10" rx="1.5"/><path d="M8 2v3M12 2v3M8 15v3M12 15v3M2 8h3M2 12h3M15 8h3M15 12h3"/>`),
	events: W(E`<path d="M10 3a4.5 4.5 0 0 0-4.5 4.5V11L4 13.5h12L14.5 11V7.5A4.5 4.5 0 0 0 10 3zM8.3 16a1.8 1.8 0 0 0 3.4 0"/>`),
	health: W(E`<path d="M2.5 10.5h3.2l1.9-5 3.4 9.5 2-4.5h4.5"/>`),
	sparks: W(E`<rect x="3" y="4" width="14" height="5" rx="1"/><rect x="3" y="11" width="14" height="5" rx="1"/><path d="M6 6.5h.01M6 13.5h.01"/>`),
	models: W(E`<path d="M10 2.5 17 6v8l-7 3.5L3 14V6z"/><path d="M3 6l7 3.5L17 6M10 9.5v8"/>`),
	ocr: W(E`<path d="M3 6.5V4.5A1.5 1.5 0 0 1 4.5 3h2M13.5 3h2A1.5 1.5 0 0 1 17 4.5v2M17 13.5v2a1.5 1.5 0 0 1-1.5 1.5h-2M6.5 17h-2A1.5 1.5 0 0 1 3 15.5v-2"/><path d="M4.5 10h11M7 7h6M7 13h4"/>`),
	api: W(E`<path d="M7 3v4M13 3v4M5 7h10v3a5 5 0 0 1-10 0zM10 15v3"/>`),
	"add-spark": W(E`<circle cx="10" cy="10" r="7"/><path d="M10 7v6M7 10h6"/>`),
	"add-engine": W(E`<rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/><path d="M10 7v6M7 10h6"/>`),
	start: W(E`<path d="M4 16V4M4 5h10l-2.5 3L14 11H4"/>`),
	account: W(E`<circle cx="10" cy="7" r="3.2"/><path d="M3.5 17c.6-3.4 3.2-5.2 6.5-5.2s5.9 1.8 6.5 5.2"/>`),
	access: W(E`<circle cx="6.8" cy="13.2" r="3.3"/><path d="m9.3 10.7 7.2-7.2M13.5 6.5l2.5 2.5M11.5 8.5l1.8 1.8"/>`),
	app: W(E`<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.6 1.6M13.7 13.7l1.6 1.6M4.7 15.3l1.6-1.6M13.7 6.3l1.6-1.6"/>`),
	"side-left": W(E`<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M7.5 3.5v13"/>`),
	"side-right": W(E`<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M12.5 3.5v13"/>`),
	window: W(E`<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M2.5 7h15"/>`),
	layout: W(E`<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M8 3.5v13M8 11h9.5"/>`),
	float: W(E`<rect x="2.5" y="6.5" width="11" height="9" rx="1.5"/><path d="M6.5 6.5V4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-3"/>`),
	max: W(E`<path d="M11.5 3.5h5v5M8.5 16.5h-5v-5M16.5 3.5 11 9M3.5 16.5 9 11"/>`),
	unmax: W(E`<path d="M16.5 8.5h-5v-5M3.5 11.5h5v5M11.5 8.5l5-5M8.5 11.5l-5 5"/>`),
	min: W(E`<path d="M4.5 14.5h11"/>`)
};
function G(e = 3, t = "") {
	return T`<div class="skeleton ${t}" aria-busy="true" aria-live="polite">
    ${Array.from({ length: e }, (e, t) => T`<div class="skeleton-line" style="width:${[
		92,
		68,
		80,
		55,
		74
	][t % 5]}%"></div>`)}
  </div>`;
}
function K(e, t, n) {
	return T`<div class="state state-error" role="alert">
    <div class="state-title">${qe("warn")} <span>Could not load <code>${e || "the engine"}</code></span></div>
    <div class="state-body">${t}</div>
    ${n ? T`<button class="btn" @click=${n}>${qe("refresh")} Try again</button>` : O}
  </div>`;
}
function q(e, t) {
	return T`<div class="state state-empty">
    <div class="state-title">${e}</div>
    ${t ? T`<div class="state-body">${t}</div>` : O}
  </div>`;
}
// \0@oxc-project+runtime@0.156.0/helpers/esm/decorate.js
function J(e, t, n, r) {
	var i = arguments.length, a = i < 3 ? t : r === null ? r = Object.getOwnPropertyDescriptor(t, n) : r, o;
	if (typeof Reflect == "object" && typeof Reflect.decorate == "function") a = Reflect.decorate(e, t, n, r);
	else for (var s = e.length - 1; s >= 0; s--) (o = e[s]) && (a = (i < 3 ? o(a) : i > 3 ? o(t, n, a) : o(t, n)) || a);
	return i > 3 && a && Object.defineProperty(t, n, a), a;
}
// src/self-rewrite.ts
var Y = "Read-only: running a recipe, the workload buffer and recipe edits need the weights:write permission (admin or owner).", Ye = [
	{
		id: "shift_dense",
		label: "Dense Shift (+value, e.g. GDN dt_bias)"
	},
	{
		id: "ablate_direction",
		label: "Rank-1 Direction Ablation (W - a u u^T W)"
	},
	{
		id: "clip_outliers",
		label: "Outlier Row Clipping (sigma * std)"
	},
	{
		id: "scale_svh",
		label: "Exact EXL3 Output Scale (svh)"
	},
	{
		id: "scale_suh",
		label: "Exact EXL3 Input Scale (suh)"
	},
	{
		id: "agentic_loop",
		label: "Recipe loop: shift + rank-1 ablation (fixed operators)"
	}
];
function Xe() {
	return {
		id: `custom_recipe_${Date.now().toString(36).slice(-4)}`,
		name: "My Custom Weight Recipe",
		builtin: !1,
		category: "custom",
		summary: "Custom gradient-free EXL3 weight recipe gated by a reserved paired holdout test.",
		paper_url: "https://arxiv.org/abs/2611.21885",
		reference_url: "https://www.jiajunfan.com/projects/self-rewriting/",
		min_params_b: 4,
		tags: ["custom"],
		signal: {
			source: "auto",
			good_outcomes: ["ok", "manual_good"],
			bad_outcomes: [
				"truncated",
				"looped",
				"error",
				"manual_bad"
			],
			max_examples: 24
		},
		target: {
			tensor_patterns: ["*self_attn.o_proj*", "*down_proj*"],
			layer_min: 0,
			layer_max: null,
			fallback_to_output_proj: !0
		},
		operation: {
			kind: "ablate_direction",
			values: [
				.05,
				.1,
				.2
			],
			top_k_layers: 1
		},
		gate: {
			holdout_ratio: .34,
			min_holdout_delta: .01,
			max_regressions: 0,
			max_tokens: 96,
			auto_save_patch: !0,
			auto_withdraw_on_fail: !0
		}
	};
}
var X = class extends Ke {
	constructor(...e) {
		super(...e), this.backend = null, this.mode = "autopilot", this.status = null, this.recipes = [], this.selectedRecipeId = "gdn_dt_bias_loop_fix", this.workloadSummary = null, this.workloadItems = [], this.runs = [], this.activeRun = null, this.loading = !1, this.running = !1, this.busyMsg = "", this.banner = null, this.me = null, this.showAddSample = !1, this.samplePrompt = "", this.sampleReference = "", this.sampleOutcome = "truncated", this.editorOpen = !1, this.editorMode = "form", this.draftRecipe = null, this.draftJson = "", this.overrideValues = "", this.overridePatterns = "", this.overrideLayerMin = "", this.overrideLayerMax = "", this.overrideMinDelta = "";
	}
	get canWrite() {
		return Be(this.me, "weights:write");
	}
	connectedCallback() {
		super.connectedCallback(), ze.me().then((e) => {
			this.me = e;
		}).catch(() => {
			this.me = null;
		}), this.refreshAll();
	}
	updated(e) {
		e.has("backend") && e.get("backend") !== void 0 && this.refreshAll();
	}
	notifyWeightsChanged() {
		this.dispatchEvent(new CustomEvent("weights-changed", {
			bubbles: !0,
			composed: !0
		}));
	}
	openPatchesTab() {
		this.dispatchEvent(new CustomEvent("open-tab", {
			detail: "patches",
			bubbles: !0,
			composed: !0
		}));
	}
	async refreshAll() {
		this.loading = !0;
		try {
			let [e, t, n, r] = await Promise.all([
				H.srStatus(this.backend),
				H.srListRecipes(this.backend),
				H.srWorkload(this.backend, 60),
				H.srListRuns(this.backend, 20)
			]);
			this.status = e, this.recipes = t.recipes, this.workloadSummary = n.summary, this.workloadItems = n.items, this.runs = r.runs, !this.activeRun && r.runs.length > 0 && (this.activeRun = r.runs[0]), !this.recipes.some((e) => e.id === this.selectedRecipeId) && this.recipes.length > 0 && (this.selectedRecipeId = this.recipes[0].id), this.syncOverridePlaceholders();
		} catch (e) {
			this.banner = {
				kind: "err",
				text: R(e).message
			};
		} finally {
			this.loading = !1;
		}
	}
	get selectedRecipe() {
		return this.recipes.find((e) => e.id === this.selectedRecipeId);
	}
	syncOverridePlaceholders() {
		let e = this.selectedRecipe;
		e && (this.overrideValues = e.operation.values.join(", "), this.overridePatterns = e.target.tensor_patterns.join(", "), this.overrideLayerMin = String(e.target.layer_min ?? 0), this.overrideLayerMax = e.target.layer_max == null ? "" : String(e.target.layer_max), this.overrideMinDelta = String(e.gate.min_holdout_delta));
	}
	selectRecipe(e) {
		this.selectedRecipeId = e, this.syncOverridePlaceholders();
	}
	async toggleCapture() {
		if (this.workloadSummary) {
			if (!this.canWrite) this.banner = {
				kind: "err",
				text: Y
			};
			else try {
				let e = await H.srSetWorkloadCapture(this.backend, !this.workloadSummary.enabled);
				this.workloadSummary = e.summary, this.banner = {
					kind: "ok",
					text: e.summary.enabled ? "Passive workload capture enabled (0 extra VRAM, opt-in ring buffer)." : "Passive workload capture paused."
				};
			} catch (e) {
				this.banner = {
					kind: "err",
					text: R(e).message
				};
			}
		}
	}
	async addSample() {
		if (this.samplePrompt.trim()) {
			if (!this.canWrite) this.banner = {
				kind: "err",
				text: Y
			};
			else try {
				let e = await H.srAddWorkloadSample(this.backend, {
					prompt: this.samplePrompt.trim(),
					outcome: this.sampleOutcome,
					reference: this.sampleReference.trim()
				});
				this.workloadSummary = e.summary, this.workloadItems = [e.item, ...this.workloadItems], this.samplePrompt = "", this.sampleReference = "", this.showAddSample = !1, this.banner = {
					kind: "ok",
					text: "Added example to workload buffer."
				};
			} catch (e) {
				this.banner = {
					kind: "err",
					text: R(e).message
				};
			}
		}
	}
	async clearWorkload() {
		if (!this.canWrite) this.banner = {
			kind: "err",
			text: Y
		};
		else try {
			let e = await H.srClearWorkload(this.backend);
			this.workloadSummary = e.summary, this.workloadItems = [], this.banner = {
				kind: "ok",
				text: `Cleared ${e.cleared} workload sample(s).`
			};
		} catch (e) {
			this.banner = {
				kind: "err",
				text: R(e).message
			};
		}
	}
	async runSelected(e = !1) {
		let t = this.selectedRecipe;
		if (t) {
			if (!this.canWrite) this.banner = {
				kind: "err",
				text: Y
			};
			else {
				this.running = !0, this.busyMsg = e ? `Dry-running "${t.name}"...` : `Running "${t.name}" with paired holdout gate...`, this.banner = null;
				try {
					let n = {};
					if (this.mode === "advanced") {
						let e = this.overrideValues.split(",").map((e) => Number(e.trim())).filter((e) => Number.isFinite(e));
						e.length > 0 && (n.operation = { values: e });
						let t = this.overridePatterns.split(",").map((e) => e.trim()).filter(Boolean), r = Number(this.overrideLayerMin), i = this.overrideLayerMax.trim() === "" ? null : Number(this.overrideLayerMax);
						n.target = {
							...t.length > 0 ? { tensor_patterns: t } : {},
							...Number.isFinite(r) ? { layer_min: r } : {},
							layer_max: i != null && Number.isFinite(i) ? i : null
						};
						let a = Number(this.overrideMinDelta);
						Number.isFinite(a) && (n.gate = { min_holdout_delta: a });
					}
					let r = await H.srRunRecipe(this.backend, {
						recipe_id: t.id,
						overrides: Object.keys(n).length > 0 ? n : void 0,
						dry_run: e
					});
					this.activeRun = r, this.runs = [r, ...this.runs], this.banner = {
						kind: r.passed_gate ? "ok" : "err",
						text: r.passed_gate ? `${e ? "Dry-run passed" : "Self-Rewrite ACCEPTED"}: holdout delta ${r.holdout.delta >= 0 ? "+" : ""}${r.holdout.delta.toFixed(3)}${r.patch_saved ? ` (saved patch "${r.patch_saved}")` : ""}.` : `Holdout gate failed (delta ${r.holdout.delta >= 0 ? "+" : ""}${r.holdout.delta.toFixed(3)}). Auto-withdrew edit bit-for-bit.`
					}, this.notifyWeightsChanged();
				} catch (e) {
					this.banner = {
						kind: "err",
						text: R(e).message
					};
				} finally {
					this.running = !1, this.busyMsg = "";
				}
			}
		}
	}
	openNewRecipe() {
		let e = Xe();
		this.draftRecipe = e, this.draftJson = JSON.stringify(e, null, 2), this.editorMode = "form", this.editorOpen = !0;
	}
	openEditRecipe(e) {
		let t = JSON.parse(JSON.stringify(e));
		t.builtin && (t.id = `${t.id}_custom`, t.name = `${t.name} (Custom)`, t.builtin = !1, t.tags = [...t.tags.filter((e) => e !== "paper-default"), "custom"]), this.draftRecipe = t, this.draftJson = JSON.stringify(t, null, 2), this.editorMode = "form", this.editorOpen = !0;
	}
	async saveDraftRecipe() {
		if (this.draftRecipe) {
			if (!this.canWrite) this.banner = {
				kind: "err",
				text: Y
			};
			else try {
				let e = this.editorMode === "json" ? JSON.parse(this.draftJson) : this.draftRecipe, t = await H.srSaveRecipe(this.backend, e);
				this.editorOpen = !1, this.draftRecipe = null, await this.refreshAll(), this.selectRecipe(t.recipe.id), this.banner = {
					kind: "ok",
					text: `Saved custom recipe "${t.recipe.name}".`
				};
			} catch (e) {
				this.banner = {
					kind: "err",
					text: R(e).message
				};
			}
		}
	}
	async deleteCustomRecipe(e) {
		if (!e.builtin) {
			if (!this.canWrite) this.banner = {
				kind: "err",
				text: Y
			};
			else try {
				await H.srDeleteRecipe(this.backend, e.id), await this.refreshAll(), this.banner = {
					kind: "ok",
					text: `Deleted custom recipe "${e.name}".`
				};
			} catch (e) {
				this.banner = {
					kind: "err",
					text: R(e).message
				};
			}
		}
	}
	async rollbackAll() {
		if (!this.canWrite) this.banner = {
			kind: "err",
			text: Y
		};
		else try {
			let e = await H.restore(this.backend, { all: !0 });
			this.banner = {
				kind: "ok",
				text: `Rolled back ${e.restored_count} modified tensor(s) to original EXL3 weights.`
			}, this.notifyWeightsChanged();
		} catch (e) {
			this.banner = {
				kind: "err",
				text: R(e).message
			};
		}
	}
	renderRecipeEditor() {
		if (!this.editorOpen || !this.draftRecipe) return O;
		let e = this.draftRecipe, t = (t) => {
			this.draftRecipe = {
				...e,
				...t
			}, this.draftJson = JSON.stringify(this.draftRecipe, null, 2);
		};
		return T`
      <div class="lw-card lw-sr-editor">
        <div class="lw-row-between">
          <div>
            <strong>${e.builtin ? "Fork Built-in Recipe" : "Recipe Editor"}</strong>
            <span class="lw-muted"> — declarative JSON schema (no arbitrary Python execution)</span>
          </div>
          <div class="lw-row">
            <button
              class="lw-btn ${this.editorMode === "form" ? "lw-btn-primary" : ""}"
              @click=${() => {
			if (this.editorMode === "json") try {
				this.draftRecipe = JSON.parse(this.draftJson);
			} catch {}
			this.editorMode = "form";
		}}
            >Form</button>
            <button
              class="lw-btn ${this.editorMode === "json" ? "lw-btn-primary" : ""}"
              @click=${() => {
			this.draftJson = JSON.stringify(this.draftRecipe, null, 2), this.editorMode = "json";
		}}
            >Raw JSON</button>
            <button class="lw-btn" @click=${() => {
			this.editorOpen = !1;
		}}>Close</button>
          </div>
        </div>

        ${this.editorMode === "json" ? T`
              <textarea
                class="lw-sr-json"
                rows="18"
                .value=${this.draftJson}
                @input=${(e) => {
			this.draftJson = e.target.value;
		}}
              ></textarea>
            ` : T`
              <div class="lw-sr-form-grid">
                <label>
                  <span>Recipe ID</span>
                  <input .value=${e.id} @input=${(e) => t({ id: e.target.value })} />
                </label>
                <label>
                  <span>Name</span>
                  <input .value=${e.name} @input=${(e) => t({ name: e.target.value })} />
                </label>
                <label>
                  <span>Operation</span>
                  <select
                    .value=${e.operation.kind}
                    @change=${(n) => t({ operation: {
			...e.operation,
			kind: n.target.value
		} })}
                  >
                    ${Ye.map((t) => T`<option value=${t.id} ?selected=${e.operation.kind === t.id}>${t.label}</option>`)}
                  </select>
                </label>
                <label>
                  <span>Sweep Values (comma-separated)</span>
                  <input
                    .value=${e.operation.values.join(", ")}
                    @input=${(n) => {
			let r = n.target.value.split(",").map((e) => Number(e.trim())).filter((e) => Number.isFinite(e));
			r.length > 0 && t({ operation: {
				...e.operation,
				values: r
			} });
		}}
                  />
                </label>
                <label>
                  <span>Target Tensor Globs</span>
                  <input
                    .value=${e.target.tensor_patterns.join(", ")}
                    @input=${(n) => t({ target: {
			...e.target,
			tensor_patterns: n.target.value.split(",").map((e) => e.trim()).filter(Boolean)
		} })}
                  />
                </label>
                <label>
                  <span>Min Holdout Delta (Gate)</span>
                  <input
                    type="number"
                    step="0.01"
                    .value=${String(e.gate.min_holdout_delta)}
                    @input=${(n) => t({ gate: {
			...e.gate,
			min_holdout_delta: Number(n.target.value) || 0
		} })}
                  />
                </label>
                <label>
                  <span>Paper URL (optional)</span>
                  <input
                    .value=${e.paper_url}
                    @input=${(e) => t({ paper_url: e.target.value })}
                  />
                </label>
                <label>
                  <span>Project / Reference URL (optional)</span>
                  <input
                    .value=${e.reference_url}
                    @input=${(e) => t({ reference_url: e.target.value })}
                  />
                </label>
              </div>
              <label class="lw-sr-full">
                <span>Summary</span>
                <textarea
                  rows="2"
                  .value=${e.summary}
                  @input=${(e) => t({ summary: e.target.value })}
                ></textarea>
              </label>
            `}

        <div class="lw-row" style="margin-top:10px;">
          <button class="lw-btn lw-btn-primary" ?disabled=${!this.canWrite} @click=${() => void this.saveDraftRecipe()}>Save Custom Recipe</button>
          <button class="lw-btn" @click=${() => {
			this.editorOpen = !1;
		}}>Cancel</button>
        </div>
      </div>
    `;
	}
	renderRunReport(e) {
		let t = e.verdict === "accepted" || e.verdict === "dry_run_pass" ? "lw-badge-exact" : "lw-badge-mod", n = e.probe?.layers.reduce((e, t) => Math.max(e, t.separation_norm), 0) || 1;
		return T`
      <div class="lw-card lw-sr-report">
        <div class="lw-row-between">
          <div>
            <strong>Run #${e.id}: ${e.recipe_name}</strong>
            <span class="lw-badge ${t}" style="margin-left:8px;">${e.verdict.toUpperCase()}</span>
            <span class="lw-muted" style="margin-left:8px;">${e.elapsed_ms.toFixed(0)} ms · source: ${e.source}</span>
          </div>
          <div class="lw-row">
            ${e.patch_saved ? T`<button class="lw-btn lw-btn-primary" @click=${() => this.openPatchesTab()}>
                  Patch: ${e.patch_saved}
                </button>` : O}
            ${e.verdict === "accepted" ? T`<button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => void this.rollbackAll()}>Rollback Weights</button>` : O}
          </div>
        </div>

        <div class="lw-stat-grid" style="margin-top:10px;">
          <div class="lw-stat">
            <span>Holdout Score</span>
            <strong>${e.holdout.score.toFixed(3)}</strong>
          </div>
          <div class="lw-stat">
            <span>Holdout Delta</span>
            <strong>${e.holdout.delta >= 0 ? "+" : ""}${e.holdout.delta.toFixed(3)}</strong>
          </div>
          <div class="lw-stat">
            <span>Best Value</span>
            <strong>${e.best_value}</strong>
          </div>
          <div class="lw-stat">
            <span>Holdout Pairs</span>
            <strong>+${e.holdout.improved} / -${e.holdout.regressed}</strong>
          </div>
        </div>

        ${e.probe && e.probe.layers.length > 0 ? T`
              <div style="margin-top:12px;">
                <div class="lw-subhead">Layer Separation Proxy (weight-conditioned, not hidden states) — Top: Layer ${e.probe.top_layer}</div>
                <div class="lw-sr-bars">
                  ${e.probe.layers.slice(0, 8).map((e) => T`
                      <div class="lw-sr-bar-row">
                        <span class="lw-mono">L${e.layer}</span>
                        <div class="lw-sr-bar-track">
                          <div class="lw-sr-bar-fill" style="width:${Math.max(4, e.separation_norm / n * 100)}%"></div>
                        </div>
                        <span class="lw-mono">${e.separation_norm.toFixed(4)}</span>
                      </div>
                    `)}
                </div>
              </div>
            ` : O}

        <div style="margin-top:12px;">
          <div class="lw-subhead">Reserved Holdout A/B Verification</div>
          <div class="lw-sr-pairs">
            ${e.holdout.pairs.map((e) => T`
                <div class="lw-sr-pair">
                  <div class="lw-sr-pair-prompt"><strong>Prompt:</strong> ${e.prompt}</div>
                  <div class="lw-compare-grid">
                    <div class="lw-compare-box">
                      <div class="lw-muted">Before (${e.before_score.toFixed(2)})</div>
                      <pre>${e.before}</pre>
                    </div>
                    <div class="lw-compare-box">
                      <div class="lw-muted">After (${e.after_score.toFixed(2)})</div>
                      <pre>${e.after}</pre>
                    </div>
                  </div>
                </div>
              `)}
          </div>
        </div>

        ${this.mode === "advanced" ? T`
              <div style="margin-top:12px;">
                <div class="lw-subhead">Diagnosis Trace</div>
                <ul class="lw-sr-trace">
                  ${e.trace.map((e) => T`<li>${e}</li>`)}
                </ul>
              </div>
            ` : O}
      </div>
    `;
	}
	render() {
		let e = this.selectedRecipe, t = this.workloadSummary;
		return T`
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
                class="lw-btn ${this.mode === "autopilot" ? "lw-btn-primary" : ""}"
                @click=${() => {
			this.mode = "autopilot";
		}}
              >Autopilot</button>
              <button
                class="lw-btn ${this.mode === "advanced" ? "lw-btn-primary" : ""}"
                @click=${() => {
			this.mode = "advanced";
		}}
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
          ${this.status?.note ? T`<div class="lw-muted" style="margin-top:8px;">${this.status.note}</div>` : O}
          ${this.canWrite ? O : T`<div class="lw-banner lw-banner-err" style="margin-top:8px;">${Y}</div>`}
        </div>

        ${this.banner ? T`<div class="lw-banner ${this.banner.kind === "err" ? "lw-banner-err" : "lw-banner-ok"}">${this.banner.text}</div>` : O}

        <!-- Opt-in Zero-VRAM Workload Ring Buffer -->
        <div class="lw-card lw-sr-workload">
          <div class="lw-row-between">
            <div>
              <strong>Workload Signal Buffer</strong>
              <span class="lw-muted">
                — ${t ? `${t.count}/${t.max_items} samples` : "loading..."}
                ${t && t.count < 4 ? " (falls back to built-in diagnostic suite until 4+ samples captured)" : ""}
              </span>
            </div>
            <div class="lw-row">
              <button
                class="lw-btn ${t?.enabled ? "lw-btn-primary" : ""}"
                ?disabled=${!this.canWrite}
                @click=${() => void this.toggleCapture()}
              >${t?.enabled ? "Capture: ON" : "Capture: OFF"}</button>
              <button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => {
			this.showAddSample = !this.showAddSample;
		}}>+ Add Example</button>
              ${t && t.count > 0 ? T`<button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => void this.clearWorkload()}>Clear</button>` : O}
            </div>
          </div>
          ${this.showAddSample ? T`
                <div class="lw-sr-add-sample">
                  <input
                    placeholder="Prompt that failed, looped, or succeeded..."
                    .value=${this.samplePrompt}
                    @input=${(e) => {
			this.samplePrompt = e.target.value;
		}}
                  />
                  <input
                    placeholder="Expected reference substring (optional)"
                    .value=${this.sampleReference}
                    @input=${(e) => {
			this.sampleReference = e.target.value;
		}}
                  />
                  <select
                    .value=${this.sampleOutcome}
                    @change=${(e) => {
			this.sampleOutcome = e.target.value;
		}}
                  >
                    <option value="truncated">truncated / ran out of tokens</option>
                    <option value="looped">looped / repeated</option>
                    <option value="manual_bad">bad answer</option>
                    <option value="manual_good">good answer</option>
                  </select>
                  <button class="lw-btn lw-btn-primary" ?disabled=${!this.canWrite} @click=${() => void this.addSample()}>Save</button>
                </div>
              ` : O}
        </div>

        ${this.renderRecipeEditor()}

        <!-- Recipe Cards Grid -->
        <div class="lw-sr-grid">
          ${this.recipes.map((e) => T`
              <div
                class="lw-card lw-sr-card ${e.id === this.selectedRecipeId ? "lw-sr-card-active" : ""}"
                @click=${() => this.selectRecipe(e.id)}
              >
                <div class="lw-row-between">
                  <strong>${e.name}</strong>
                  <span class="lw-badge ${e.builtin ? "lw-badge-exl3" : "lw-badge-exact"}">
                    ${e.builtin ? "Paper Built-in" : "Custom"}
                  </span>
                </div>
                <p class="lw-sr-summary">${e.summary}</p>
                <div class="lw-sr-card-meta">
                  <span class="lw-mono">${e.operation.kind}</span>
                  <span>min ${e.min_params_b}B</span>
                  ${B(e.paper_url) ? T`<a href=${B(e.paper_url)} target="_blank" rel="noopener" @click=${(e) => e.stopPropagation()}>Paper</a>` : O}
                  ${B(e.reference_url) ? T`<a href=${B(e.reference_url)} target="_blank" rel="noopener" @click=${(e) => e.stopPropagation()}>Ref</a>` : O}
                </div>
                <div class="lw-row" style="margin-top:8px;" @click=${(e) => e.stopPropagation()}>
                  <button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => this.openEditRecipe(e)}>
                    ${e.builtin ? "Duplicate & Edit" : "Edit"}
                  </button>
                  ${e.builtin ? O : T`<button class="lw-btn" ?disabled=${!this.canWrite} @click=${() => void this.deleteCustomRecipe(e)}>Delete</button>`}
                </div>
              </div>
            `)}
        </div>

        <!-- Run Controls (Autopilot + Optional Advanced Overrides) -->
        ${e ? T`
              <div class="lw-card">
                <div class="lw-row-between">
                  <div>
                    <strong>Selected: ${e.name}</strong>
                    <div class="lw-muted">
                      Targets: <span class="lw-mono">${e.target.tensor_patterns.join(", ")}</span> ·
                      Sweep: <span class="lw-mono">[${e.operation.values.join(", ")}]</span>
                    </div>
                  </div>
                  <div class="lw-row">
                    <button
                      class="lw-btn"
                      ?disabled=${this.running || !this.canWrite}
                      @click=${() => void this.runSelected(!0)}
                    >Dry Run</button>
                    <button
                      class="lw-btn lw-btn-primary"
                      ?disabled=${this.running || !this.canWrite}
                      @click=${() => void this.runSelected(!1)}
                    >${this.running ? this.busyMsg || "Running..." : "Run & Verify"}</button>
                  </div>
                </div>

                ${this.mode === "advanced" ? T`
                      <div class="lw-sr-form-grid" style="margin-top:12px;">
                        <label>
                          <span>Sweep Values Override</span>
                          <input
                            .value=${this.overrideValues}
                            @input=${(e) => {
			this.overrideValues = e.target.value;
		}}
                          />
                        </label>
                        <label>
                          <span>Target Tensor Globs</span>
                          <input
                            .value=${this.overridePatterns}
                            @input=${(e) => {
			this.overridePatterns = e.target.value;
		}}
                          />
                        </label>
                        <label>
                          <span>Layer Min</span>
                          <input
                            type="number"
                            .value=${this.overrideLayerMin}
                            @input=${(e) => {
			this.overrideLayerMin = e.target.value;
		}}
                          />
                        </label>
                        <label>
                          <span>Layer Max (blank = all)</span>
                          <input
                            type="number"
                            .value=${this.overrideLayerMax}
                            @input=${(e) => {
			this.overrideLayerMax = e.target.value;
		}}
                          />
                        </label>
                        <label>
                          <span>Min Holdout Delta</span>
                          <input
                            type="number"
                            step="0.01"
                            .value=${this.overrideMinDelta}
                            @input=${(e) => {
			this.overrideMinDelta = e.target.value;
		}}
                          />
                        </label>
                      </div>
                    ` : O}
              </div>
            ` : O}

        ${this.activeRun ? this.renderRunReport(this.activeRun) : O}

        ${this.runs.length > 1 ? T`
              <div class="lw-card">
                <div class="lw-subhead">Recent Self-Rewrite Runs</div>
                <div class="lw-sr-history">
                  ${this.runs.map((e) => T`
                      <button
                        class="lw-btn ${this.activeRun?.id === e.id ? "lw-btn-primary" : ""}"
                        @click=${() => {
			this.activeRun = e;
		}}
                      >
                        #${e.id} ${e.recipe_id} (${e.verdict}, ${e.holdout.delta >= 0 ? "+" : ""}${e.holdout.delta.toFixed(2)})
                      </button>
                    `)}
                </div>
              </div>
            ` : O}
      </div>
    `;
	}
};
J([Pe({ type: String })], X.prototype, "backend", void 0), J([I()], X.prototype, "mode", void 0), J([I()], X.prototype, "status", void 0), J([I()], X.prototype, "recipes", void 0), J([I()], X.prototype, "selectedRecipeId", void 0), J([I()], X.prototype, "workloadSummary", void 0), J([I()], X.prototype, "workloadItems", void 0), J([I()], X.prototype, "runs", void 0), J([I()], X.prototype, "activeRun", void 0), J([I()], X.prototype, "loading", void 0), J([I()], X.prototype, "running", void 0), J([I()], X.prototype, "busyMsg", void 0), J([I()], X.prototype, "banner", void 0), J([I()], X.prototype, "me", void 0), J([I()], X.prototype, "showAddSample", void 0), J([I()], X.prototype, "samplePrompt", void 0), J([I()], X.prototype, "sampleReference", void 0), J([I()], X.prototype, "sampleOutcome", void 0), J([I()], X.prototype, "editorOpen", void 0), J([I()], X.prototype, "editorMode", void 0), J([I()], X.prototype, "draftRecipe", void 0), J([I()], X.prototype, "draftJson", void 0), J([I()], X.prototype, "overrideValues", void 0), J([I()], X.prototype, "overridePatterns", void 0), J([I()], X.prototype, "overrideLayerMin", void 0), J([I()], X.prototype, "overrideLayerMax", void 0), J([I()], X.prototype, "overrideMinDelta", void 0), X = J([je("qse-self-rewrite")], X);
// src/weights.ts
var Z = "Read-only: weight edits need the weights:write permission (admin or owner).", Ze = [
	{
		id: "editor",
		label: "Editor"
	},
	{
		id: "self-rewrite",
		label: "Self-Rewrite"
	},
	{
		id: "compare",
		label: "Compare & Sweep"
	},
	{
		id: "layers",
		label: "Layers & MoE"
	},
	{
		id: "outliers",
		label: "Outliers"
	},
	{
		id: "diff",
		label: "Diff & Timeline"
	},
	{
		id: "patches",
		label: "Patches & Export"
	}
], Qe = [
	"attn",
	"mlp",
	"moe",
	"gdn",
	"mamba",
	"norm",
	"embed",
	"head",
	"other"
], $e = [
	{
		id: "multiply",
		label: "Multiply (×)",
		exactHint: "Exact via svh on tensor/row, exact via suh on col"
	},
	{
		id: "scale_svh",
		label: "Scale svh (output channel)",
		exactHint: "Always exact (0 quant error)"
	},
	{
		id: "scale_suh",
		label: "Scale suh (input channel)",
		exactHint: "Always exact (0 quant error)"
	},
	{
		id: "zero",
		label: "Zero / Ablate",
		exactHint: "Exact via svh on tensor/row, trellis re-quant on element"
	},
	{
		id: "add",
		label: "Add (+)",
		exactHint: "EXL3 trellis re-quantization"
	},
	{
		id: "set",
		label: "Set (=)",
		exactHint: "EXL3 trellis re-quantization"
	},
	{
		id: "noise",
		label: "Gaussian Noise (σ)",
		exactHint: "EXL3 trellis re-quantization"
	},
	{
		id: "copy_from",
		label: "Copy From Tensor",
		exactHint: "Exact EXL3 copy if compatible"
	}
], et = [
	{
		id: "tensor",
		label: "Whole Tensor"
	},
	{
		id: "row",
		label: "Output Row"
	},
	{
		id: "row_range",
		label: "Row Range"
	},
	{
		id: "col",
		label: "Input Col"
	},
	{
		id: "col_range",
		label: "Col Range"
	},
	{
		id: "element",
		label: "Single Element"
	}
];
function tt(e, t, n) {
	return !(e === "exl3" && t !== "scale_svh" && t !== "scale_suh" && t !== "copy_from" && (t !== "multiply" && t !== "zero" || n !== "tensor" && n !== "row" && n !== "row_range" && n !== "col" && n !== "col_range"));
}
function Q(e, t = 4) {
	return e == null || !Number.isFinite(e) ? "—" : Math.abs(e) > 0 && Math.abs(e) < 1e-4 ? e.toExponential(2) : e.toFixed(t);
}
function nt(e) {
	return (/* @__PURE__ */ new Date(e * 1e3)).toLocaleTimeString(void 0, {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit"
	});
}
function rt(e, t) {
	let n = t > 1e-12 ? Math.max(-1, Math.min(1, e / t)) : 0, r = Math.abs(n);
	return n >= 0 ? `rgb(${Math.round(32 + r * 218)},${Math.round(42 + r * (135 - r * 55))},${Math.round(58 - r * 34)})` : `rgb(${Math.round(32 - r * 18)},${Math.round(42 + r * 96)},${Math.round(58 + r * 185)})`;
}
var $ = class extends Ke {
	constructor(...e) {
		super(...e), this.params = new URLSearchParams(), this.me = null, this.backends = [], this.selectedBackend = null, this.statusRes = { state: "loading" }, this.tensorsRes = { state: "loading" }, this.selectedName = null, this.inspectRes = { state: "loading" }, this.filterQ = "", this.filterLayer = "", this.filterComponent = "", this.filterFormat = "", this.filterExpert = "", this.filterModified = !1, this.editOp = "multiply", this.editScope = "tensor", this.editValue = "1.25", this.editRow = "0", this.editRowEnd = "8", this.editCol = "0", this.editColEnd = "8", this.editSourceTensor = "", this.editBusy = !1, this.note = null, this.err = null, this.sliceRow = 0, this.sliceColOffset = 0, this.searchMode = "abs_gt", this.searchVal = "0.05", this.searchBusy = !1, this.searchOut = null, this.cmpPrompt = "Explain EXL3 trellis quantization in two concise sentences.", this.cmpSystem = "", this.cmpMaxTokens = "96", this.cmpBusy = !1, this.cmpOut = null, this.sweepStrengths = "0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0", this.sweepBusy = !1, this.sweepOut = null, this.layersRes = { state: "loading" }, this.outlierSigma = "4.0", this.outlierLayer = "", this.outlierComponent = "", this.outlierBusy = !1, this.outlierOut = null, this.diffRes = { state: "loading" }, this.timelineEvents = [], this.patchesRes = { state: "loading" }, this.patchName = "", this.patchDesc = "", this.exportPath = "tandem-exl3-edited.safetensors", this.exportModifiedOnly = !0, this.exportBusy = !1;
	}
	get tab() {
		let e = this.params.get("tab");
		return e === "self-rewrite" || e === "compare" || e === "layers" || e === "outliers" || e === "diff" || e === "patches" ? e : "editor";
	}
	get canWrite() {
		return Be(this.me, "weights:write");
	}
	connectedCallback() {
		super.connectedCallback(), this.initLoad();
	}
	async initLoad() {
		try {
			this.me = await ze.me();
		} catch {
			this.me = null;
		}
		try {
			let e = await H.backends();
			this.backends = e.backends ?? [], !this.selectedBackend && this.backends.length > 0 && (this.selectedBackend = this.backends[0].id);
		} catch {
			this.backends = [];
		}
		await this.refreshCore(!0), this.loadTabData(this.tab);
	}
	setTab(e) {
		let t = Object.fromEntries(Ue().params);
		e === "editor" ? delete t.tab : t.tab = e, We("weights", t), this.loadTabData(e);
	}
	loadTabData(e) {
		e === "layers" && this.refreshLayers(), e === "diff" && this.refreshDiffAndTimeline(), e === "patches" && this.refreshPatches();
	}
	async refreshCore(e = !1) {
		try {
			let e = await H.status(this.selectedBackend);
			this.statusRes = {
				state: "ready",
				data: e
			};
		} catch (e) {
			let t = R(e);
			this.statusRes = {
				state: "error",
				endpoint: t.endpoint,
				message: t.message
			}, this.tensorsRes = {
				state: "error",
				endpoint: t.endpoint,
				message: t.message
			};
			return;
		}
		await this.refreshTensors(e);
	}
	async refreshTensors(e = !1) {
		try {
			let t = await H.listTensors(this.selectedBackend, {
				q: this.filterQ.trim(),
				layer: this.filterLayer === "" ? null : Number(this.filterLayer),
				component: this.filterComponent || null,
				format: this.filterFormat || null,
				expert: this.filterExpert === "" ? null : Number(this.filterExpert),
				modified: this.filterModified,
				limit: 500
			});
			if (this.tensorsRes = {
				state: "ready",
				data: t
			}, (e || !this.selectedName) && t.tensors.length > 0) {
				let e = t.tensors.find((e) => e.kind === "exl3") ?? t.tensors[0];
				this.selectTensor(e.name);
			} else this.selectedName && this.refreshInspect();
		} catch (e) {
			let t = R(e);
			this.tensorsRes = {
				state: "error",
				endpoint: t.endpoint,
				message: t.message
			};
		}
	}
	async selectTensor(e) {
		this.selectedName = e, this.sliceRow = 0, this.sliceColOffset = 0, this.searchOut = null, await this.refreshInspect();
	}
	async refreshInspect() {
		if (this.selectedName) {
			this.inspectRes = { state: "loading" };
			try {
				let e = await H.inspectTensor(this.selectedBackend, this.selectedName, {
					row: this.sliceRow,
					col_offset: this.sliceColOffset,
					col_limit: 48
				});
				this.inspectRes = {
					state: "ready",
					data: e
				};
			} catch (e) {
				let t = R(e);
				this.inspectRes = {
					state: "error",
					endpoint: t.endpoint,
					message: t.message
				};
			}
		}
	}
	async onApplyEdit(e, t) {
		if (!this.canWrite) this.err = Z;
		else if (this.selectedName) {
			this.editBusy = !0, this.note = null, this.err = null;
			try {
				let n = e ?? this.editOp, r = t ?? Number(this.editValue), i = await H.applyEdit(this.selectedBackend, {
					name: this.selectedName,
					op: n,
					scope: this.editScope,
					value: Number.isFinite(r) ? r : 1,
					row: Number(this.editRow) || 0,
					row_end: this.editScope === "row_range" ? Number(this.editRowEnd) || 1 : null,
					col: Number(this.editCol) || 0,
					col_end: this.editScope === "col_range" ? Number(this.editColEnd) || 1 : null,
					source_tensor: n === "copy_from" && this.editSourceTensor.trim() || null
				}), a = i.edit.quant_error ?? {}, o = a.mode === "exact_svh_scale" || a.mode === "exact_suh_scale" ? "exact (0 quant error)" : a.rmse == null ? "applied" : `${a.mode ?? "requant"} RMSE=${Q(a.rmse, 5)}`;
				this.note = `Edited ${this.selectedName} (${n}, ${this.editScope}) — ${i.edit.affected.toLocaleString()} weights, ${o}`, await this.refreshCore(!1);
			} catch (e) {
				this.err = R(e).message;
			} finally {
				this.editBusy = !1;
			}
		}
	}
	async onRestore(e) {
		if (!this.canWrite) this.err = Z;
		else {
			this.note = null, this.err = null;
			try {
				let t = await H.restore(this.selectedBackend, e);
				this.note = `Restored ${t.restored_count} tensor(s) bit-for-bit. Remaining modified: ${t.remaining_modified}.`, await this.refreshCore(!1), this.loadTabData(this.tab);
			} catch (e) {
				this.err = R(e).message;
			}
		}
	}
	async onSearchValues() {
		if (this.selectedName) {
			this.searchBusy = !0, this.err = null;
			try {
				this.searchOut = await H.searchValues(this.selectedBackend, {
					name: this.selectedName,
					mode: this.searchMode,
					value: Number(this.searchVal) || 0,
					limit: 40
				});
			} catch (e) {
				this.err = R(e).message;
			} finally {
				this.searchBusy = !1;
			}
		}
	}
	async onRunCompare() {
		if (!this.canWrite) this.err = Z;
		else if (this.cmpPrompt.trim()) {
			this.cmpBusy = !0, this.err = null;
			try {
				this.cmpOut = await H.compare(this.selectedBackend, {
					prompt: this.cmpPrompt.trim(),
					system: this.cmpSystem.trim(),
					max_tokens: Number(this.cmpMaxTokens) || 96
				});
			} catch (e) {
				this.err = R(e).message;
			} finally {
				this.cmpBusy = !1;
			}
		}
	}
	async onRunSweep() {
		if (!this.canWrite) {
			this.err = Z;
			return;
		}
		if (!this.selectedName || !this.cmpPrompt.trim()) return;
		let e = this.sweepStrengths.split(",").map((e) => Number(e.trim())).filter((e) => Number.isFinite(e));
		if (e.length === 0) this.err = "Provide at least one numeric strength in the comma-separated list.";
		else {
			this.sweepBusy = !0, this.err = null;
			try {
				this.sweepOut = await H.sweep(this.selectedBackend, {
					name: this.selectedName,
					prompt: this.cmpPrompt.trim(),
					strengths: e,
					scope: "tensor",
					max_tokens: 64
				});
			} catch (e) {
				this.err = R(e).message;
			} finally {
				this.sweepBusy = !1;
			}
		}
	}
	async refreshLayers() {
		this.layersRes = { state: "loading" };
		try {
			let e = await H.layerTracks(this.selectedBackend, !0);
			this.layersRes = {
				state: "ready",
				data: e
			};
		} catch (e) {
			let t = R(e);
			this.layersRes = {
				state: "error",
				endpoint: t.endpoint,
				message: t.message
			};
		}
	}
	async onRunOutliers() {
		this.outlierBusy = !0, this.err = null;
		try {
			this.outlierOut = await H.outlierScan(this.selectedBackend, {
				layer: this.outlierLayer === "" ? null : Number(this.outlierLayer),
				component: this.outlierComponent || null,
				threshold_sigma: Number(this.outlierSigma) || 4,
				limit: 60
			});
		} catch (e) {
			this.err = R(e).message;
		} finally {
			this.outlierBusy = !1;
		}
	}
	async refreshDiffAndTimeline() {
		this.diffRes = { state: "loading" };
		try {
			let [e, t] = await Promise.all([H.diff(this.selectedBackend), H.timeline(this.selectedBackend, 100)]);
			this.diffRes = {
				state: "ready",
				data: e
			}, this.timelineEvents = t.events;
		} catch (e) {
			let t = R(e);
			this.diffRes = {
				state: "error",
				endpoint: t.endpoint,
				message: t.message
			};
		}
	}
	async refreshPatches() {
		this.patchesRes = { state: "loading" };
		try {
			let e = await H.listPatches(this.selectedBackend);
			this.patchesRes = {
				state: "ready",
				data: e
			};
		} catch (e) {
			let t = R(e);
			this.patchesRes = {
				state: "error",
				endpoint: t.endpoint,
				message: t.message
			};
		}
	}
	async onSavePatch() {
		if (!this.canWrite) this.err = Z;
		else if (this.patchName.trim()) {
			this.note = null, this.err = null;
			try {
				let e = await H.savePatch(this.selectedBackend, {
					name: this.patchName.trim(),
					description: this.patchDesc.trim()
				});
				this.note = `Saved EXL3 patch "${e.patch.name}" (${e.patch.tensor_count} tensor(s), ${U(e.patch.bytes)}).`, this.patchName = "", this.patchDesc = "", await this.refreshPatches();
			} catch (e) {
				this.err = R(e).message;
			}
		}
	}
	async onLoadPatch(e) {
		if (!this.canWrite) this.err = Z;
		else {
			this.note = null, this.err = null;
			try {
				let t = await H.loadPatch(this.selectedBackend, e);
				this.note = `Loaded patch "${t.patch}" (${t.applied_count} tensor(s) applied live).`, await this.refreshCore(!1);
			} catch (e) {
				this.err = R(e).message;
			}
		}
	}
	async onDeletePatch(e) {
		if (!this.canWrite) this.err = Z;
		else {
			this.note = null, this.err = null;
			try {
				await H.deletePatch(this.selectedBackend, e), this.note = `Deleted patch "${e}".`, await this.refreshPatches();
			} catch (e) {
				this.err = R(e).message;
			}
		}
	}
	async onExport() {
		if (!this.canWrite) this.err = Z;
		else if (this.exportPath.trim()) {
			this.exportBusy = !0, this.note = null, this.err = null;
			try {
				let e = await H.exportSafetensors(this.selectedBackend, {
					path: this.exportPath.trim(),
					modified_only: this.exportModifiedOnly
				});
				this.note = `Exported ${e.tensor_count} tensor(s) (${U(e.bytes)}) to ${e.path}`;
			} catch (e) {
				this.err = R(e).message;
			} finally {
				this.exportBusy = !1;
			}
		}
	}
	jumpToTensor(e, t) {
		this.selectedName = e, this.sliceRow = t ?? 0, this.sliceColOffset = 0, this.setTab("editor"), this.refreshInspect();
	}
	renderHeatmap(e) {
		let t = Math.max(Math.abs(e.min), Math.abs(e.max), 1e-6);
		return E`
      <svg class="lw-heatmap-svg" viewBox="0 0 ${e.cols * 6} ${e.rows * 4}" role="img" aria-label="Weight matrix heatmap">
        ${e.data.map((e, n) => e.map((e, r) => E`<rect x=${r * 6} y=${n * 4} width=${6} height=${4} fill=${rt(e, t)} />`))}
      </svg>
    `;
	}
	renderHistogram(e) {
		let t = Math.max(...e.counts, 1);
		return E`
      <svg class="lw-hist-svg" viewBox="0 0 ${e.counts.length * 10} ${110}" role="img" aria-label="Weight distribution histogram">
        ${e.counts.map((e, n) => {
			let r = Math.max(1, Math.round(e / t * 100));
			return E`<rect x=${n * 10 + 1} y=${110 - r} width=${8} height=${r} rx="1.5" fill="var(--cobalt)" opacity="0.85" />`;
		})}
      </svg>
    `;
	}
	renderEditor(e) {
		let t = this.tensorsRes.state === "ready" ? this.tensorsRes.data.tensors : [], n = this.tensorsRes.state === "ready" ? this.tensorsRes.data.total : 0;
		return T`
      <div class="lw-split">
        <aside class="lw-browser">
          <input
            class="lw-input mono"
            type="search"
            placeholder="Search tensors (e.g. q_proj, experts.0)…"
            .value=${this.filterQ}
            @input=${(e) => {
			this.filterQ = e.target.value, this.refreshTensors(!1);
		}}
          />
          <div class="lw-filter-row">
            <select
              class="lw-select"
              .value=${this.filterLayer}
              @change=${(e) => {
			this.filterLayer = e.target.value, this.refreshTensors(!1);
		}}
            >
              <option value="">All layers (${e.num_layers})</option>
              ${Array.from({ length: e.num_layers }, (e, t) => T`<option value=${String(t)}>Layer ${t}</option>`)}
            </select>
            <select
              class="lw-select"
              .value=${this.filterComponent}
              @change=${(e) => {
			this.filterComponent = e.target.value, this.refreshTensors(!1);
		}}
            >
              <option value="">All components</option>
              ${Qe.map((e) => T`<option value=${e}>${e}</option>`)}
            </select>
          </div>
          <div class="lw-filter-row">
            <select
              class="lw-select"
              .value=${this.filterFormat}
              @change=${(e) => {
			this.filterFormat = e.target.value, this.refreshTensors(!1);
		}}
            >
              <option value="">All formats</option>
              <option value="exl3">EXL3 quantized</option>
              <option value="tensor">Plain dense</option>
            </select>
            ${e.num_experts > 0 ? T`<select
                  class="lw-select"
                  .value=${this.filterExpert}
                  @change=${(e) => {
			this.filterExpert = e.target.value, this.refreshTensors(!1);
		}}
                >
                  <option value="">All experts (${e.num_experts})</option>
                  ${Array.from({ length: e.num_experts }, (e, t) => T`<option value=${String(t)}>Expert ${t}</option>`)}
                </select>` : T`<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);padding-left:4px;">
                  <input
                    type="checkbox"
                    .checked=${this.filterModified}
                    @change=${(e) => {
			this.filterModified = e.target.checked, this.refreshTensors(!1);
		}}
                  />
                  Modified only
                </label>`}
          </div>
          ${e.num_experts > 0 ? T`<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);">
                <input
                  type="checkbox"
                  .checked=${this.filterModified}
                  @change=${(e) => {
			this.filterModified = e.target.checked, this.refreshTensors(!1);
		}}
                />
                Modified only (${e.modified_tensors})
              </label>` : O}
          <div class="lw-viz-label">
            <span>Showing ${t.length} of ${n}</span>
            <span>EXL3: ${e.exl3_tensors}</span>
          </div>
          <div class="lw-tensor-list">
            ${t.length === 0 ? q("No matching tensors", "Clear filters to see loaded model weights.") : t.map((e) => T`
                    <button
                      class="lw-tensor-item ${this.selectedName === e.name ? "on" : ""}"
                      @click=${() => void this.selectTensor(e.name)}
                    >
                      <span class="lw-tensor-name">
                        ${e.modified ? T`<span class="lw-dot-mod" title="Modified live"></span>` : O}
                        ${e.name}
                      </span>
                      <span class="lw-tensor-meta">
                        <span class="lw-badge ${e.kind === "exl3" ? "exl3" : ""}">${e.format}</span>
                        <span>${e.shape.join("×")}</span>
                        <span>${U(e.nbytes)}</span>
                      </span>
                    </button>
                  `)}
          </div>
        </aside>

        <div class="lw-inspector">
          ${this.inspectRes.state === "loading" ? G(6) : this.inspectRes.state === "error" ? K(this.inspectRes.endpoint, this.inspectRes.message, () => void this.refreshInspect()) : this.inspectRes.state === "ready" ? this.renderTensorInspector(this.inspectRes.data) : q("Select a tensor")}
        </div>
      </div>
    `;
	}
	renderTensorInspector(e) {
		let t = tt(e.kind, this.editOp, this.editScope), n = $e.find((e) => e.id === this.editOp);
		return T`
      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">
            <span style="font-family:var(--font-mono)">${e.name}</span>
            <span class="lw-badge ${e.kind === "exl3" ? "exl3" : ""}">${e.format}</span>
            <span class="lw-badge">${e.shape.join(" × ")}</span>
            ${e.modified ? T`<span class="lw-badge mod">MODIFIED LIVE</span>` : O}
          </div>
          <div class="lw-row-actions">
            ${e.modified ? T`<button class="btn btn-sm" ?disabled=${!this.canWrite} @click=${() => void this.onRestore({ tensor: e.name })}>
                  Restore Tensor
                </button>` : O}
            <button class="btn btn-sm btn-ghost" @click=${() => void this.refreshInspect()}>Refresh</button>
          </div>
        </div>

        <div class="lw-mini-stats">
          <div class="lw-mini"><div class="lw-mini-k">Min / Max</div><div class="lw-mini-v">${Q(e.stats.min, 3)} / ${Q(e.stats.max, 3)}</div></div>
          <div class="lw-mini"><div class="lw-mini-k">Mean / Std</div><div class="lw-mini-v">${Q(e.stats.mean, 4)} / ${Q(e.stats.std, 4)}</div></div>
          <div class="lw-mini"><div class="lw-mini-k">L2 Norm</div><div class="lw-mini-v">${Q(e.stats.l2, 2)}</div></div>
          <div class="lw-mini"><div class="lw-mini-k">Outlier Ratio</div><div class="lw-mini-v">${Q(e.stats.outlier_ratio, 2)} σ</div></div>
          <div class="lw-mini"><div class="lw-mini-k">Zero %</div><div class="lw-mini-v">${(e.stats.zero_frac * 100).toFixed(1)}%</div></div>
          ${e.scales ? T`<div class="lw-mini"><div class="lw-mini-k">suh / svh |μ|</div><div class="lw-mini-v">${Q(e.scales.suh_abs_mean, 3)} / ${Q(e.scales.svh_abs_mean, 3)}</div></div>` : O}
        </div>

        ${e.diff ? T`<div class="lw-banner ok">
              Live Delta vs Original — RMSE: ${Q(e.diff.rmse, 5)} · Max |Δ|: ${Q(e.diff.max_abs_diff, 5)} · Changed: ${e.diff.changed_elements.toLocaleString()} / ${e.diff.total_elements.toLocaleString()}
            </div>` : O}

        <div class="lw-viz-grid">
          <div class="lw-viz-box">
            <div class="lw-viz-label">
              <span>Weight Matrix Heatmap (${e.heatmap.rows}×${e.heatmap.cols} pooled)</span>
              <span>[${Q(e.heatmap.min, 3)}, ${Q(e.heatmap.max, 3)}]</span>
            </div>
            ${this.renderHeatmap(e.heatmap)}
          </div>
          <div class="lw-viz-box">
            <div class="lw-viz-label">
              <span>Value Distribution</span>
              <span>${e.histogram.counts.length} bins</span>
            </div>
            ${this.renderHistogram(e.histogram)}
          </div>
        </div>
      </section>

      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">
            Live EXL3 Weight Workbench
            ${e.kind === "exl3" ? t ? T`<span class="lw-badge exact">Exact Channel Scale (0 quant error)</span>` : T`<span class="lw-badge requant">EXL3 Trellis Re-quantize (${e.bpw} bpw)</span>` : T`<span class="lw-badge exact">Exact Dense Edit</span>`}
          </div>
          <span style="font-size:11px;color:var(--muted)">${n?.exactHint ?? ""}</span>
        </div>

        <div class="lw-edit-grid">
          <div class="lw-field">
            <label>Operation</label>
            <select
              class="lw-select"
              .value=${this.editOp}
              @change=${(e) => {
			this.editOp = e.target.value;
		}}
            >
              ${$e.map((e) => T`<option value=${e.id}>${e.label}</option>`)}
            </select>
          </div>
          <div class="lw-field">
            <label>Scope</label>
            <select
              class="lw-select"
              .value=${this.editScope}
              @change=${(e) => {
			this.editScope = e.target.value;
		}}
            >
              ${et.map((e) => T`<option value=${e.id}>${e.label}</option>`)}
            </select>
          </div>
          ${this.editOp === "copy_from" ? T`<div class="lw-field">
                <label>Source Tensor Name</label>
                <input
                  class="lw-input mono"
                  placeholder="layers.0.self_attn.q_proj"
                  .value=${this.editSourceTensor}
                  @input=${(e) => {
			this.editSourceTensor = e.target.value;
		}}
                />
              </div>` : this.editOp === "zero" ? O : T`<div class="lw-field">
                  <label>Value</label>
                  <input
                    class="lw-input mono"
                    type="number"
                    step="0.05"
                    .value=${this.editValue}
                    @input=${(e) => {
			this.editValue = e.target.value;
		}}
                  />
                </div>`}
          ${this.editScope === "row" || this.editScope === "row_range" || this.editScope === "element" ? T`<div class="lw-field">
                <label>Row (0..${e.rows - 1})</label>
                <input
                  class="lw-input mono"
                  type="number"
                  min="0"
                  max=${e.rows - 1}
                  .value=${this.editRow}
                  @input=${(e) => {
			this.editRow = e.target.value;
		}}
                />
              </div>` : O}
          ${this.editScope === "row_range" ? T`<div class="lw-field">
                <label>Row End (excl.)</label>
                <input
                  class="lw-input mono"
                  type="number"
                  min="1"
                  max=${e.rows}
                  .value=${this.editRowEnd}
                  @input=${(e) => {
			this.editRowEnd = e.target.value;
		}}
                />
              </div>` : O}
          ${this.editScope === "col" || this.editScope === "col_range" || this.editScope === "element" ? T`<div class="lw-field">
                <label>Col (0..${e.cols - 1})</label>
                <input
                  class="lw-input mono"
                  type="number"
                  min="0"
                  max=${e.cols - 1}
                  .value=${this.editCol}
                  @input=${(e) => {
			this.editCol = e.target.value;
		}}
                />
              </div>` : O}
          ${this.editScope === "col_range" ? T`<div class="lw-field">
                <label>Col End (excl.)</label>
                <input
                  class="lw-input mono"
                  type="number"
                  min="1"
                  max=${e.cols}
                  .value=${this.editColEnd}
                  @input=${(e) => {
			this.editColEnd = e.target.value;
		}}
                />
              </div>` : O}
          <button class="btn btn-primary" ?disabled=${this.editBusy || !this.canWrite} @click=${() => void this.onApplyEdit()}>
            ${this.editBusy ? "Applying…" : "Apply Live Edit"}
          </button>
        </div>

        <div class="lw-presets">
          <span style="font-size:11px;color:var(--muted)">Quick scale:</span>
          ${[
			{
				label: "0× Ablate",
				op: "zero",
				v: 0
			},
			{
				label: "0.5×",
				op: "multiply",
				v: .5
			},
			{
				label: "0.85×",
				op: "multiply",
				v: .85
			},
			{
				label: "1.15×",
				op: "multiply",
				v: 1.15
			},
			{
				label: "1.5×",
				op: "multiply",
				v: 1.5
			},
			{
				label: "2.0×",
				op: "multiply",
				v: 2
			}
		].map((e) => T`
              <button class="lw-preset" ?disabled=${this.editBusy || !this.canWrite} @click=${() => void this.onApplyEdit(e.op, e.v)}>
                ${e.label}
              </button>
            `)}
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
              max=${e.rows - 1}
              .value=${String(this.sliceRow)}
              @change=${(t) => {
			this.sliceRow = Math.max(0, Math.min(e.rows - 1, Number(t.target.value) || 0)), this.refreshInspect();
		}}
            />
            <label style="font-size:11px;color:var(--muted)">Col offset:</label>
            <input
              class="lw-input mono"
              style="width:82px"
              type="number"
              min="0"
              max=${Math.max(0, e.cols - 1)}
              step="48"
              .value=${String(this.sliceColOffset)}
              @change=${(t) => {
			this.sliceColOffset = Math.max(0, Math.min(e.cols - 1, Number(t.target.value) || 0)), this.refreshInspect();
		}}
            />
          </div>
        </div>
        <div class="lw-slice-grid">
          ${e.row_slice.values.map((t, n) => {
			let r = e.row_slice.col_offset + n, i = e.row_slice.original ? e.row_slice.original[n] : null, a = i === null ? 0 : t - i, o = i !== null && Math.abs(a) > 1e-6;
			return T`
              <div class="lw-cell ${o ? "delta" : ""}">
                <span class="lw-cell-idx">[${e.row_slice.row},${r}]</span>
                <span>${Q(t, 4)}</span>
                ${o ? T`<span class="lw-cell-d">${a >= 0 ? "+" : ""}${Q(a, 4)}</span>` : O}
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
              @change=${(e) => {
			this.searchMode = e.target.value;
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
              @input=${(e) => {
			this.searchVal = e.target.value;
		}}
            />
          </div>
          <button class="btn btn-sm" ?disabled=${this.searchBusy} @click=${() => void this.onSearchValues()}>
            ${this.searchBusy ? "Searching…" : "Search Tensor"}
          </button>
        </div>

        ${this.searchOut ? T`<div class="lw-viz-label">
                <span>Found ${this.searchOut.total_hits.toLocaleString()} hit(s) (showing ${this.searchOut.hits.length})</span>
              </div>
              <div class="lw-slice-grid">
                ${this.searchOut.hits.map((e) => T`
                    <button
                      class="lw-cell"
                      style="cursor:pointer;text-align:left"
                      @click=${() => {
			this.sliceRow = e.row, this.sliceColOffset = Math.floor(e.col / 48) * 48, this.refreshInspect();
		}}
                    >
                      <span class="lw-cell-idx">[${e.row},${e.col}]</span>
                      <span>${Q(e.value, 4)}</span>
                    </button>
                  `)}
              </div>` : O}
      </section>
    `;
	}
	renderCompare() {
		return T`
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
            @input=${(e) => {
			this.cmpPrompt = e.target.value;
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
              @input=${(e) => {
			this.cmpSystem = e.target.value;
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
              @input=${(e) => {
			this.cmpMaxTokens = e.target.value;
		}}
            />
          </div>
          <button class="btn btn-primary" ?disabled=${this.cmpBusy || !this.canWrite} @click=${() => void this.onRunCompare()}>
            ${this.cmpBusy ? "Running A/B…" : "Compare Original vs Edited"}
          </button>
        </div>

        ${this.cmpOut ? T`
              <div class="lw-row-actions">
                ${this.cmpOut.changed ? T`<span class="lw-badge changed">Output Changed</span>` : T`<span class="lw-badge exact">Identical Output</span>`}
                ${this.cmpOut.has_edits ? O : T`<span style="font-size:12px;color:var(--muted)">No live edits active yet — apply an edit in Editor first.</span>`}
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
            ` : O}
      </section>

      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Strength Sweep on Selected Tensor</div>
          <span class="lw-badge exl3">${this.selectedName ?? "Select a tensor in Editor"}</span>
        </div>
        <div class="lw-edit-grid">
          <div class="lw-field">
            <label>Multipliers (comma-separated, up to 12)</label>
            <input
              class="lw-input mono"
              .value=${this.sweepStrengths}
              @input=${(e) => {
			this.sweepStrengths = e.target.value;
		}}
            />
          </div>
          <button
            class="btn btn-primary"
            ?disabled=${this.sweepBusy || !this.selectedName || !this.canWrite}
            @click=${() => void this.onRunSweep()}
          >
            ${this.sweepBusy ? "Sweeping…" : "Run Strength Sweep"}
          </button>
        </div>

        ${this.sweepOut ? T`
              <div class="lw-sweep-grid">
                ${this.sweepOut.results.map((e) => T`
                    <div class="lw-out-box ${e.strength === 1 ? "" : "edited"}">
                      <div class="lw-viz-label">
                        <strong>${e.strength}×</strong>
                        <span>${e.tokens} tok · ${e.elapsed_ms} ms</span>
                      </div>
                      <pre class="lw-out-text">${e.text}</pre>
                    </div>
                  `)}
              </div>
            ` : O}
      </section>
    `;
	}
	renderLayers(e) {
		if (this.layersRes.state === "loading") return G(5);
		if (this.layersRes.state === "error") return K(this.layersRes.endpoint, this.layersRes.message, () => void this.refreshLayers());
		if (this.layersRes.state !== "ready") return q("No layer data");
		let t = this.layersRes.data.tracks, n = Math.max(...t.map((e) => e.max_outlier_ratio ?? 0), 1);
		return T`
      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Per-Layer Weight Tracks (${t.length} layers)</div>
          <button class="btn btn-sm btn-ghost" @click=${() => void this.refreshLayers()}>Recalculate</button>
        </div>
        ${t.length === 0 ? q("No layered tensors found") : t.map((e) => T`
                <div class="lw-layer-row">
                  <strong>Layer ${e.layer}</strong>
                  <span class="lw-badge exl3">${e.mean_bpw == null ? "dense" : `${e.mean_bpw.toFixed(2)} bpw`}</span>
                  <div class="lw-bar-track" title="Max outlier ratio ${Q(e.max_outlier_ratio, 2)} σ">
                    <div
                      class="lw-bar-fill ${e.modified_count > 0 ? "mod" : ""}"
                      style="width:${Math.min(100, Math.round((e.max_outlier_ratio ?? 0) / n * 100))}%"
                    ></div>
                  </div>
                  <span>σ=${Q(e.max_outlier_ratio, 1)}</span>
                  <span>${e.modified_count > 0 ? T`<span class="lw-badge mod">${e.modified_count} mod</span>` : `${e.tensor_count} tensors`}</span>
                  <div class="lw-row-actions">
                    <button
                      class="btn btn-sm btn-ghost"
                      @click=${() => {
			this.filterLayer = String(e.layer), this.setTab("editor"), this.refreshTensors(!0);
		}}
                    >
                      Inspect
                    </button>
                    ${e.modified_count > 0 ? T`<button class="btn btn-sm" ?disabled=${!this.canWrite} @click=${() => void this.onRestore({ layer: e.layer })}>Restore</button>` : O}
                  </div>
                </div>
              `)}
      </section>

      ${e.num_experts > 0 ? T`<section class="lw-card">
            <div class="lw-card-head">
              <div class="lw-card-title">MoE Expert Quick Filter (${e.num_experts} experts)</div>
              <span style="font-size:12px;color:var(--muted)">Jump straight to any expert's EXL3 blocks to scale, ablate, or inspect.</span>
            </div>
            <div class="lw-presets">
              ${Array.from({ length: e.num_experts }, (e, t) => T`
                  <button
                    class="lw-preset"
                    @click=${() => {
			this.filterExpert = String(t), this.filterLayer = "", this.setTab("editor"), this.refreshTensors(!0);
		}}
                  >
                    Expert ${t}
                  </button>
                `)}
            </div>
          </section>` : O}
    `;
	}
	renderOutliers(e) {
		return T`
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
              @input=${(e) => {
			this.outlierSigma = e.target.value;
		}}
            />
          </div>
          <div class="lw-field">
            <label>Layer</label>
            <select
              class="lw-select"
              .value=${this.outlierLayer}
              @change=${(e) => {
			this.outlierLayer = e.target.value;
		}}
            >
              <option value="">All layers</option>
              ${Array.from({ length: e.num_layers }, (e, t) => T`<option value=${String(t)}>Layer ${t}</option>`)}
            </select>
          </div>
          <div class="lw-field">
            <label>Component</label>
            <select
              class="lw-select"
              .value=${this.outlierComponent}
              @change=${(e) => {
			this.outlierComponent = e.target.value;
		}}
            >
              <option value="">All components</option>
              ${Qe.map((e) => T`<option value=${e}>${e}</option>`)}
            </select>
          </div>
          <button class="btn btn-primary" ?disabled=${this.outlierBusy} @click=${() => void this.onRunOutliers()}>
            ${this.outlierBusy ? "Scanning…" : "Scan Outliers"}
          </button>
        </div>

        ${this.outlierOut ? T`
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
                    ${this.outlierOut.outliers.map((e) => T`
                        <tr>
                          <td>${e.tensor}</td>
                          <td><span class="lw-badge exl3">${e.format}</span></td>
                          <td>[${e.peak_row}, ${e.peak_col}]</td>
                          <td>${Q(e.peak_value, 4)}</td>
                          <td><strong>${Q(e.outlier_ratio, 2)} σ</strong></td>
                          <td>
                            <button class="btn btn-sm btn-ghost" @click=${() => this.jumpToTensor(e.tensor, e.peak_row)}>
                              Open
                            </button>
                          </td>
                        </tr>
                      `)}
                  </tbody>
                </table>
              </div>
            ` : q("Ready to scan", "Pick a σ threshold and click Scan Outliers.")}
      </section>
    `;
	}
	renderDiff() {
		if (this.diffRes.state === "loading") return G(5);
		if (this.diffRes.state === "error") return K(this.diffRes.endpoint, this.diffRes.message, () => void this.refreshDiffAndTimeline());
		if (this.diffRes.state !== "ready") return q("No diff data");
		let e = this.diffRes.data.tensors;
		return T`
      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Modified Tensors (${e.length})</div>
          <div class="lw-row-actions">
            ${e.length > 0 ? T`<button class="btn btn-sm" ?disabled=${!this.canWrite} @click=${() => void this.onRestore({ all: !0 })}>Restore All</button>` : O}
            <button class="btn btn-sm btn-ghost" @click=${() => void this.refreshDiffAndTimeline()}>Refresh</button>
          </div>
        </div>
        ${e.length === 0 ? q("No modified tensors", "All model weights match their original loaded values.") : T`<div class="lw-table-wrap">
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
                  ${e.map((e) => T`
                      <tr>
                        <td>${e.name}</td>
                        <td><span class="lw-badge exl3">${e.format}</span></td>
                        <td>${Q(e.rmse, 5)}</td>
                        <td>${Q(e.max_abs_diff, 5)}</td>
                        <td>${(e.changed_elements / Math.max(1, e.total_elements) * 100).toFixed(1)}%</td>
                        <td class="lw-row-actions">
                          <button class="btn btn-sm btn-ghost" @click=${() => this.jumpToTensor(e.name)}>Inspect</button>
                          <button class="btn btn-sm" ?disabled=${!this.canWrite} @click=${() => void this.onRestore({ tensor: e.name })}>Restore</button>
                        </td>
                      </tr>
                    `)}
                </tbody>
              </table>
            </div>`}
      </section>

      <section class="lw-card">
        <div class="lw-card-title">Edit Timeline (${this.timelineEvents.length})</div>
        ${this.timelineEvents.length === 0 ? q("No events yet", "Every live edit, restore, and patch load is recorded here.") : T`<div class="lw-table-wrap">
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
                  ${this.timelineEvents.map((e) => T`
                      <tr>
                        <td>${e.id}</td>
                        <td>${nt(e.ts)}</td>
                        <td>${e.tensor}</td>
                        <td><strong>${e.op}</strong></td>
                        <td>${e.scope}</td>
                        <td>${e.affected.toLocaleString()}</td>
                        <td>${e.quant_error?.mode ?? "—"}</td>
                      </tr>
                    `)}
                </tbody>
              </table>
            </div>`}
      </section>
    `;
	}
	renderPatches(e) {
		return T`
      <section class="lw-card">
        <div class="lw-card-head">
          <div class="lw-card-title">Save Current Live Edits as an EXL3 Patch</div>
          <span class="lw-badge ${e.modified_tensors > 0 ? "mod" : ""}">${e.modified_tensors} modified tensor(s)</span>
        </div>
        <div class="lw-edit-grid">
          <div class="lw-field">
            <label>Patch Name</label>
            <input
              class="lw-input mono"
              placeholder="e.g. boost-attn-l4"
              .value=${this.patchName}
              @input=${(e) => {
			this.patchName = e.target.value;
		}}
            />
          </div>
          <div class="lw-field">
            <label>Description</label>
            <input
              class="lw-input"
              placeholder="Optional note about what this patch does"
              .value=${this.patchDesc}
              @input=${(e) => {
			this.patchDesc = e.target.value;
		}}
            />
          </div>
          <button
            class="btn btn-primary"
            ?disabled=${e.modified_tensors === 0 || !this.patchName.trim() || !this.canWrite}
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
        ${this.patchesRes.state === "loading" ? G(3) : this.patchesRes.state === "error" ? K(this.patchesRes.endpoint, this.patchesRes.message, () => void this.refreshPatches()) : this.patchesRes.state === "ready" ? this.patchesRes.data.patches.length === 0 ? q("No saved patches", "Patches are stored by the engine.") : T`<div class="lw-table-wrap">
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
                      ${this.patchesRes.data.patches.map((e) => T`
                          <tr>
                            <td><strong>${e.name}</strong></td>
                            <td>${e.description || "—"}</td>
                            <td>${e.tensor_count}</td>
                            <td>${U(e.bytes)}</td>
                            <td class="lw-row-actions">
                              <button class="btn btn-sm btn-primary" ?disabled=${!this.canWrite} @click=${() => void this.onLoadPatch(e.name)}>Apply</button>
                              <button class="btn btn-sm btn-ghost" ?disabled=${!this.canWrite} @click=${() => void this.onDeletePatch(e.name)}>Delete</button>
                            </td>
                          </tr>
                        `)}
                    </tbody>
                  </table>
                </div>` : q("No saved patches")}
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
              @input=${(e) => {
			this.exportPath = e.target.value;
		}}
            />
          </div>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;padding-bottom:8px;">
            <input
              type="checkbox"
              .checked=${this.exportModifiedOnly}
              @change=${(e) => {
			this.exportModifiedOnly = e.target.checked;
		}}
            />
            Export modified tensors only
          </label>
          <button class="btn btn-primary" ?disabled=${this.exportBusy || !this.canWrite} @click=${() => void this.onExport()}>
            ${this.exportBusy ? "Exporting…" : "Export Safetensors"}
          </button>
        </div>
      </section>
    `;
	}
	render() {
		return T`
      <div class="view-weights">
        <header class="lw-head">
          <div class="lw-head-title">
            <h2>Live Weights</h2>
            <span class="lw-badge exl3">EXL3 Native</span>
            ${this.statusRes.state === "ready" ? T`<span class="lw-badge">${this.statusRes.data.model}</span>` : O}
          </div>
          <div class="lw-head-right">
            ${this.backends.length > 0 ? T`<select
                  class="lw-select"
                  style="width:auto;min-width:170px"
                  .value=${this.selectedBackend ?? ""}
                  @change=${(e) => {
			this.selectedBackend = e.target.value || null, this.selectedName = null, this.refreshCore(!0);
		}}
                >
                  ${this.backends.map((e) => T`<option value=${e.id}>${e.label} (${e.state})</option>`)}
                </select>` : O}
            ${this.statusRes.state === "ready" && this.statusRes.data.modified_tensors > 0 ? T`<button class="btn btn-sm" ?disabled=${!this.canWrite} @click=${() => void this.onRestore({ all: !0 })}>
                  Restore All (${this.statusRes.data.modified_tensors})
                </button>` : O}
            <button class="btn btn-sm btn-ghost" @click=${() => void this.refreshCore(!1)}>Refresh</button>
          </div>
        </header>

        ${this.note ? T`<div class="lw-banner ok">${this.note}</div>` : O}
        ${this.err ? T`<div class="lw-banner err">${this.err}</div>` : O}
        ${this.me && !this.canWrite ? T`<div class="lw-banner readonly">
              Read-only — you can inspect tensors, search, scan outliers and read patches. Editing weights, Restore, Compare/Sweep, applying patches and Export need the <code>weights:write</code> permission (admin or owner).
            </div>` : O}

        ${this.statusRes.state === "loading" ? G(5) : this.statusRes.state === "error" ? K(this.statusRes.endpoint, this.statusRes.message, () => void this.refreshCore(!0)) : this.statusRes.state === "ready" ? this.renderReady(this.statusRes.data) : q("Engine not ready")}
      </div>
    `;
	}
	renderReady(e) {
		return T`
      <div class="lw-stats">
        <div class="lw-stat">
          <span class="lw-stat-k">Loaded Tensors</span>
          <span class="lw-stat-v">${e.total_tensors}</span>
          <span class="lw-stat-sub">${e.exl3_tensors} EXL3 · ${e.plain_tensors} dense</span>
        </div>
        <div class="lw-stat">
          <span class="lw-stat-k">EXL3 Bitrates</span>
          <span class="lw-stat-v">${e.exl3_rates.length > 0 ? e.exl3_rates.map((e) => `${e}b`).join(" · ") : "—"}</span>
          <span class="lw-stat-sub">${e.num_layers} layers${e.num_experts > 0 ? ` · ${e.num_experts} experts` : ""}</span>
        </div>
        <div class="lw-stat">
          <span class="lw-stat-k">Weight Memory</span>
          <span class="lw-stat-v">${U(e.total_bytes)}</span>
          <span class="lw-stat-sub">In-process zero-reload</span>
        </div>
        <div class="lw-stat ${e.modified_tensors > 0 ? "warn" : ""}">
          <span class="lw-stat-k">Modified Live</span>
          <span class="lw-stat-v">${e.modified_tensors}</span>
          <span class="lw-stat-sub">${e.timeline_count} timeline event(s)</span>
        </div>
      </div>

      <nav class="lw-tabs" aria-label="Live Weights sections">
        ${Ze.map((t) => T`
            <button class="lw-tab ${this.tab === t.id ? "on" : ""}" @click=${() => this.setTab(t.id)}>
              ${t.label}
              ${t.id === "diff" && e.modified_tensors > 0 ? T`<span class="lw-tab-count">${e.modified_tensors}</span>` : O}
            </button>
          `)}
      </nav>

      ${this.tab === "editor" ? this.renderEditor(e) : this.tab === "self-rewrite" ? T`<qse-self-rewrite
              .backend=${this.selectedBackend}
              @weights-changed=${() => void this.refreshCore(!1)}
              @open-tab=${(e) => this.setTab(e.detail)}
            ></qse-self-rewrite>` : this.tab === "compare" ? this.renderCompare() : this.tab === "layers" ? this.renderLayers(e) : this.tab === "outliers" ? this.renderOutliers(e) : this.tab === "diff" ? this.renderDiff() : this.renderPatches(e)}
    `;
	}
};
J([Pe({ attribute: !1 })], $.prototype, "params", void 0), J([I()], $.prototype, "me", void 0), J([I()], $.prototype, "backends", void 0), J([I()], $.prototype, "selectedBackend", void 0), J([I()], $.prototype, "statusRes", void 0), J([I()], $.prototype, "tensorsRes", void 0), J([I()], $.prototype, "selectedName", void 0), J([I()], $.prototype, "inspectRes", void 0), J([I()], $.prototype, "filterQ", void 0), J([I()], $.prototype, "filterLayer", void 0), J([I()], $.prototype, "filterComponent", void 0), J([I()], $.prototype, "filterFormat", void 0), J([I()], $.prototype, "filterExpert", void 0), J([I()], $.prototype, "filterModified", void 0), J([I()], $.prototype, "editOp", void 0), J([I()], $.prototype, "editScope", void 0), J([I()], $.prototype, "editValue", void 0), J([I()], $.prototype, "editRow", void 0), J([I()], $.prototype, "editRowEnd", void 0), J([I()], $.prototype, "editCol", void 0), J([I()], $.prototype, "editColEnd", void 0), J([I()], $.prototype, "editSourceTensor", void 0), J([I()], $.prototype, "editBusy", void 0), J([I()], $.prototype, "note", void 0), J([I()], $.prototype, "err", void 0), J([I()], $.prototype, "sliceRow", void 0), J([I()], $.prototype, "sliceColOffset", void 0), J([I()], $.prototype, "searchMode", void 0), J([I()], $.prototype, "searchVal", void 0), J([I()], $.prototype, "searchBusy", void 0), J([I()], $.prototype, "searchOut", void 0), J([I()], $.prototype, "cmpPrompt", void 0), J([I()], $.prototype, "cmpSystem", void 0), J([I()], $.prototype, "cmpMaxTokens", void 0), J([I()], $.prototype, "cmpBusy", void 0), J([I()], $.prototype, "cmpOut", void 0), J([I()], $.prototype, "sweepStrengths", void 0), J([I()], $.prototype, "sweepBusy", void 0), J([I()], $.prototype, "sweepOut", void 0), J([I()], $.prototype, "layersRes", void 0), J([I()], $.prototype, "outlierSigma", void 0), J([I()], $.prototype, "outlierLayer", void 0), J([I()], $.prototype, "outlierComponent", void 0), J([I()], $.prototype, "outlierBusy", void 0), J([I()], $.prototype, "outlierOut", void 0), J([I()], $.prototype, "diffRes", void 0), J([I()], $.prototype, "timelineEvents", void 0), J([I()], $.prototype, "patchesRes", void 0), J([I()], $.prototype, "patchName", void 0), J([I()], $.prototype, "patchDesc", void 0), J([I()], $.prototype, "exportPath", void 0), J([I()], $.prototype, "exportModifiedOnly", void 0), J([I()], $.prototype, "exportBusy", void 0), $ = J([je("qse-live-weights")], $);
// src/panel.ts
var it = class extends HTMLElement {
	connectedCallback() {
		if (this.shadowRoot) return;
		let e = this.attachShadow({ mode: "open" });
		e.adoptedStyleSheets = [
			":root{--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark;--bg:#080c13;--bg-2:#10161f;--bg-3:#171f2b;--bg-inset:#04070c;--bg-glass:#0b1018d6;--bg-raise:#1c2634;--glass:linear-gradient(180deg, #bed7ff0e, #bed7ff03 60%);--rule:#96b4e11c;--rule-strong:#96b4e138;--grid:#96b4e112;--ink:#f0f4fa;--ink-2:#9db0c6;--ink-3:#6a7d94;--ink-inverse:#080c13;--cobalt:#4a8ff5;--cobalt-hi:#8ec1ff;--cobalt-dim:#1c5cab;--cobalt-wash:#4a8ff529;--orange:#ff6a2a;--orange-hi:#ffac5e;--orange-wash:#ff6a2a29;--violet:#8f72ff;--teal:#26c6b0;--signal:linear-gradient(90deg, var(--cobalt), var(--orange));--think:#9ec5f4;--tl-ink-on-dark:#f4f7fb;--tl-ink-on-light:#0f1620;--aurora-1:#4a8ff557;--aurora-2:#8f72ff38;--aurora-3:#ff6a2a29;--aurora-grid:#96b4e10e;--series-cobalt:#3987e5;--series-aqua:#199e70;--series-orange:#d95926;--series-violet:#9085e9;--series-yellow:#c98500;--series-red:#e66767;--series-muted:#55657a;--n1:#337aef;--n2:#36d2ba;--n3:#c4a4fe;--n4:#bb4cb5;--heat-0:#ffffff0b;--heat-1:#1c5cab;--heat-2:#256abf;--heat-3:#3987e5;--heat-4:#6da7ec;--heat-5:#9ec5f4;--m-weights:#3987e5;--m-kv:#6da7ec;--m-cache:#9085e9;--m-other:#66778a;--m-page:#3b4756;--m-free:#ffffff0d;--ok:#2fb27f;--ok-wash:#199e7029;--warn:#c98500;--warn-ink:#f0b13a;--warn-wash:#c9850029;--err:#ef6b6b;--err-wash:#e6676726;--busy:#4a8ff5;--log-debug:#6a7d94;--log-info:#c9d3df;--log-warning:#f0b13a;--log-error:#f08080;--font-ui:-apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Segoe UI\", Inter, Roboto, Helvetica, Arial, sans-serif;--font-disp:-apple-system, BlinkMacSystemFont, \"SF Pro Display\", \"Segoe UI Variable Display\", \"Segoe UI\", Inter, Roboto, sans-serif;--font-mono:ui-monospace, \"SF Mono\", SFMono-Regular, Menlo, Consolas, \"Liberation Mono\", monospace;--fs-xs:11px;--fs-sm:12px;--fs-base:13.5px;--fs-md:15px;--fs-lg:18px;--fs-xl:26px;--fs-hero:52px;--radius:8px;--radius-sm:5px;--radius-lg:12px;--rail-w:76px;--topbar-h:52px;--tabbar-h:60px;--gutter:24px;--content-max:1480px;--focus:0 0 0 2px var(--bg), 0 0 0 4px var(--cobalt-hi);--shadow-1:inset 0 1px 0 #ffffff09, 0 6px 20px -12px #0000008c;--shadow-lift:inset 0 1px 0 #ffffff0f, 0 12px 28px -14px #000000ad, 0 0 0 1px #8ec1ff24;--shadow-pop:0 16px 42px #0000008f, 0 0 0 1px #96b4e124;--shadow-sheet:0 -8px 30px #00000073;--glow-op:.45;--ease:cubic-bezier(.2, .7, .2, 1);--ease-out:cubic-bezier(.16, 1, .3, 1);--ease-spring:cubic-bezier(.3, 1.35, .45, 1);--dur-1:.12s;--dur-2:.22s;--dur-3:.42s}:root[data-theme=light]{--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light;--bg:#e6ebf3;--bg-2:#fff;--bg-3:#f1f4f9;--bg-inset:#eaeff6;--bg-glass:#f6f8fce0;--bg-raise:#fff;--glass:linear-gradient(180deg, #ffffffeb, #ffffff9e);--rule:#1428461a;--rule-strong:#14284636;--grid:#14284613;--ink:#0d1521;--ink-2:#48586b;--ink-3:#74839a;--ink-inverse:#fff;--cobalt:#2468cf;--cobalt-hi:#184fa8;--cobalt-dim:#1c5cab;--cobalt-wash:#2468cf1f;--orange:#d9531f;--orange-hi:#b03f12;--orange-wash:#d9531f21;--violet:#6a4fe0;--teal:#1a9e8c;--think:#1c5cab;--aurora-1:#2468cf33;--aurora-2:#6a4fe024;--aurora-3:#d9531f1f;--aurora-grid:#1428460f;--series-cobalt:#2a78d6;--series-aqua:#1baf7a;--series-orange:#eb6834;--series-violet:#4a3aa7;--series-yellow:#eda100;--series-red:#e34948;--series-muted:#9aa7b4;--n1:#235bc8;--n2:#3eb59e;--n3:#a072e6;--n4:#8c197c;--heat-0:#0f16200f;--heat-1:#b7d3f6;--heat-2:#6da7ec;--heat-3:#2a78d6;--heat-4:#1c5cab;--heat-5:#0d366b;--m-weights:#2a78d6;--m-kv:#6da7ec;--m-cache:#6250d6;--m-other:#9aa7b4;--m-page:#cfd7e0;--m-free:#0f16200d;--ok:#0f8a5c;--ok-wash:#0f8a5c1f;--warn:#b57a00;--warn-ink:#8a5c00;--warn-wash:#b57a0021;--err:#c93c3c;--err-wash:#c93c3c1c;--busy:#2468cf;--log-debug:#74839a;--log-info:#1f2a36;--log-warning:#8a5c00;--log-error:#b42323;--focus:0 0 0 2px var(--bg), 0 0 0 4px var(--cobalt);--shadow-1:0 1px 2px #1428460f, 0 10px 26px -16px #14284642;--shadow-lift:0 2px 4px #1428460f, 0 18px 36px -16px #14284652, 0 0 0 1px #2468cf24;--shadow-pop:0 18px 46px #14284638, 0 0 0 1px #1428461a;--shadow-sheet:0 -8px 30px #14284624;--glow-op:.22}@media (prefers-reduced-motion:reduce){:root{--ease-spring:var(--ease-out);--dur-1:0s;--dur-2:0s;--dur-3:0s}}",
			"*,:before,:after{box-sizing:border-box}html,body{height:100%;margin:0}body{background:var(--bg);color:var(--ink);font:400 var(--fs-base) / 1.45 var(--font-ui);-webkit-font-smoothing:antialiased;text-rendering:optimizelegibility}qse-app,qse-usage,qse-performance,qse-dev,qse-system,qse-ribbon,qse-bars,qse-scatter,qse-heatmap,qse-timing-bar{display:block}a{color:var(--cobalt-hi);text-decoration:none}a:hover{text-decoration:underline}code,pre,.num,.mono{font-family:var(--font-mono);font-variant-numeric:tabular-nums}code{background:var(--bg-3);border-radius:var(--radius-sm);padding:1px 5px;font-size:.92em}h1,h2,h3,h4,p{margin:0}button,input,select,textarea{font:inherit;color:inherit}:focus-visible{box-shadow:var(--focus);border-radius:var(--radius-sm);outline:none}::selection{background:var(--cobalt-wash)}.sr-only{clip:rect(0 0 0 0);white-space:nowrap;width:1px;height:1px;position:absolute;overflow:hidden}.muted{color:var(--ink-2)}.small{font-size:var(--fs-sm)}.warn-ink{color:var(--warn-ink)}.err-ink{color:var(--err)}.unit{color:var(--ink-2);margin-left:2px;font-size:.6em}.grow{flex:1}.login-error{color:var(--err);font-size:var(--fs-sm)}.pill{font-family:var(--font-mono);font-size:var(--fs-xs);letter-spacing:.02em;border:1px solid var(--rule-strong);color:var(--ink-2);white-space:nowrap;border-radius:999px;align-items:center;gap:6px;padding:2px 9px 2px 7px;font-weight:600;display:inline-flex}.pill:before{content:\"\";background:currentColor;border-radius:50%;width:7px;height:7px}.pill-ok{color:var(--ok)}.pill-err,.pill-offline{color:var(--err);border-color:var(--err)}.pill-drain{color:var(--cobalt-hi);border-color:var(--cobalt)}.pill-muted{color:var(--ink-2);border-color:var(--rule-strong)}a.pill:hover{filter:brightness(1.08);text-decoration:none}.pill-busy{color:var(--busy)}.pill-busy:before{animation:1.2s ease-in-out infinite pulse}.pill-draining,.pill-warn{color:var(--warn-ink);border-color:var(--warn)}.pill-warn:before{display:none}.pill-setup{color:var(--cobalt);border-color:var(--cobalt)}.pill-restarting{color:var(--cobalt-hi);border-color:var(--cobalt)}.pill-restarting:before{animation:1.2s ease-in-out infinite pulse}.beta-pill{border:1px solid var(--cobalt);color:var(--cobalt-hi);background:var(--cobalt-wash);font-family:var(--font-mono);letter-spacing:.02em;white-space:nowrap;border-radius:999px;padding:0 5px;font-size:9px;font-weight:600;line-height:14px;display:inline-block}.banner{border-radius:var(--radius);font-size:var(--fs-sm);align-items:center;gap:8px;margin-bottom:16px;padding:10px 14px;display:flex}.banner-offline{background:var(--orange-wash);color:var(--ink);border:1px solid var(--orange)}.btn{border-radius:var(--radius);border:1px solid var(--rule-strong);background:var(--bg-3);color:var(--ink);cursor:pointer;font-size:var(--fs-sm);white-space:nowrap;align-items:center;gap:6px;padding:7px 12px;font-weight:500;line-height:1.2;display:inline-flex}.btn:hover{border-color:var(--ink-3)}.btn:disabled{opacity:.55;cursor:default}.btn-primary{background:var(--cobalt);border-color:var(--cobalt);color:#fff}.btn-primary:hover{background:var(--cobalt-hi);border-color:var(--cobalt-hi)}.btn-ghost{color:var(--ink-2);background:0 0;border-color:#0000}.btn-ghost:hover{color:var(--ink);background:var(--bg-3);border-color:#0000}.btn-ghost.is-on{color:var(--ink);background:var(--cobalt-wash)}.btn-sm{padding:4px 8px}.btn-icon{padding:6px}.icon{flex:none;width:18px;height:18px}.copy-done{color:var(--ok);display:none}.btn.is-done .copy-done{display:inline-flex}.btn.is-done>.icon:first-child{display:none}.field{font-size:var(--fs-sm);color:var(--ink-2);align-items:center;gap:8px;display:inline-flex}.field>span{white-space:nowrap}.field input,.field select,.field textarea{background:var(--bg-inset);border:1px solid var(--rule-strong);border-radius:var(--radius);color:var(--ink);font-size:var(--fs-sm);min-height:32px;padding:6px 9px}.field select{padding-right:24px}.field-block{flex-direction:column;align-items:stretch;gap:6px;display:flex}.field-block textarea{font-family:var(--font-mono);resize:vertical;line-height:1.5}.field-search{position:relative}.field-search .icon{color:var(--ink-3);pointer-events:none;position:absolute;left:8px}.field-search input{min-width:200px;padding-left:30px}.seg{border:1px solid var(--rule-strong);border-radius:var(--radius);background:var(--bg-inset);gap:2px;padding:2px;display:inline-flex}.seg-btn{border-radius:calc(var(--radius) - 3px);color:var(--ink-2);cursor:pointer;font-size:var(--fs-sm);font-family:var(--font-mono);min-height:28px;transition:background var(--dur-1), color var(--dur-1), border-color var(--dur-1);background:0 0;border:1px solid #0000;padding:4px 10px}.seg-btn:hover{color:var(--ink);background:color-mix(in srgb, var(--bg-3) 65%, transparent)}.seg-btn.is-on{background:var(--bg-raise);border-color:color-mix(in srgb, var(--cobalt) 42%, var(--rule-strong));color:var(--ink);font-weight:600}.seg-btn:disabled{opacity:.45;cursor:not-allowed}.seg-btn:focus-visible{box-shadow:inset 0 0 0 2px var(--cobalt-hi);border-radius:0}.switch{font-size:var(--fs-sm);color:var(--ink-2);cursor:pointer;align-items:center;gap:8px;min-height:32px;display:inline-flex}.switch input{appearance:none;background:var(--rule-strong);cursor:pointer;border-radius:999px;width:34px;height:20px;margin:0;transition:background .15s;position:relative}.switch input:after{content:\"\";background:var(--ink);border-radius:50%;width:14px;height:14px;transition:transform .15s;position:absolute;top:3px;left:3px}.switch input:checked{background:var(--cobalt)}.switch input:checked:after{background:#fff;transform:translate(14px)}.chip{border:1px solid var(--orange);background:var(--orange-wash);color:var(--ink);font-size:var(--fs-sm);cursor:pointer;border-radius:999px;align-items:center;gap:6px;padding:4px 8px 4px 10px;display:inline-flex}.chip .icon{width:14px;height:14px}.chips{flex-wrap:wrap;gap:6px;display:flex}.toolbar{flex-wrap:wrap;align-items:center;gap:10px 14px;margin:18px 0 14px;display:flex}.panel{background:var(--bg-2);border:1px solid var(--rule);border-radius:var(--radius-lg);box-shadow:var(--shadow-1);min-width:0;padding:16px 20px}.panel.is-warn{border-color:var(--orange);box-shadow:inset 0 0 0 1px var(--orange-wash)}.panel-head{justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px;display:flex}.panel-titles{min-width:0}.panel-title{font-size:var(--fs-md);letter-spacing:-.01em;flex-wrap:wrap;align-items:center;gap:8px;font-weight:600;display:flex}.panel-sub{color:var(--ink-2);font-size:var(--fs-sm);margin-top:2px}.panel-tools{flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px;display:flex}.panel-foot{color:var(--ink-2);font-size:var(--fs-sm);margin-top:10px;line-height:1.5}.grid-2{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:16px;display:grid}.grid-2-tight{gap:12px;margin-top:0}.grid-2-wide{grid-template-columns:minmax(0,3fr) minmax(0,2fr)}.grid-3{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;display:grid}.view>.panel+.panel,.view>.grid-2+.panel,.view>.panel+.grid-2{margin-top:16px}.stats{border:1px solid var(--rule);border-radius:var(--radius);background:var(--bg-2);grid-template-columns:repeat(4,minmax(0,1fr));display:grid;overflow:hidden}.stat{min-width:0;padding:14px 16px 12px}.stats .stat+.stat{border-left:1px solid var(--rule)}.stat-label{color:var(--ink-2);font-size:var(--fs-sm);white-space:nowrap;text-overflow:ellipsis;margin-bottom:4px;overflow:hidden}.stat-value{font-size:var(--fs-xl);letter-spacing:-.02em;white-space:nowrap;align-items:baseline;gap:5px;font-weight:600;line-height:1.1;display:flex}.stat-unit{font-size:var(--fs-sm);color:var(--ink-2);letter-spacing:0;font-weight:500}.stat-sub{color:var(--ink-2);font-size:var(--fs-sm);flex-wrap:wrap;align-items:center;gap:6px;margin-top:4px;display:flex}.stat-err{color:var(--warn-ink)}.stat.is-na .stat-value{color:var(--ink-3);font-size:var(--fs-lg);font-weight:500}.stat.is-warn{background:var(--orange-wash)}.pulse{background:var(--orange-hi);border-radius:50%;width:8px;height:8px;animation:1s ease-in-out infinite pulse;display:inline-block}@keyframes pulse{50%{opacity:.25}}.split{border-radius:3px;gap:2px;height:6px;margin-top:10px;display:flex;overflow:hidden}.split-seg{min-width:2px;height:100%;display:block}.split-legend{font-size:var(--fs-xs);color:var(--ink-2);flex-wrap:wrap;gap:4px 12px;margin-top:8px;display:flex}.split-legend span{align-items:center;gap:5px;display:inline-flex}.split-legend b{color:var(--ink);font-weight:500}.swatch{border-radius:2px;flex:none;width:10px;height:10px;display:inline-block}.swatch-round{border-radius:50%}.swatch-diamond{transform:rotate(45deg)scale(.85)}.swatch-outline{border:1.5px solid var(--ink-2);background:0 0}.swatch-dash{background:0 0;border-top:2px dashed;height:0}.hero{flex-direction:column;gap:16px;display:flex}.hero-main{flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:24px;padding:6px 2px 2px;display:flex}.hero-figure{flex-direction:column;gap:2px;display:flex}.hero-number{font-family:var(--font-ui);font-size:var(--fs-hero);letter-spacing:-.035em;color:var(--ink);font-weight:700;line-height:1}.hero-caption{color:var(--ink-2);font-size:var(--fs-md)}.hero-caption em{color:var(--orange-hi);font-style:normal}.hero-facts{flex-wrap:wrap;gap:28px;margin:0;display:flex}.hero-facts>div{flex-direction:column;display:flex}.hero-facts dt{color:var(--ink-2);font-size:var(--fs-sm)}.hero-facts dd{font-size:var(--fs-lg);letter-spacing:-.01em;margin:0;font-weight:600}.note{font-size:var(--fs-sm);border-radius:var(--radius);border:1px solid var(--rule-strong);color:var(--ink-2);padding:8px 12px}.note-info{border-color:var(--cobalt-dim);background:var(--cobalt-wash);color:var(--ink)}.skeleton{flex-direction:column;gap:10px;padding:6px 0;display:flex}.skeleton-line{background:linear-gradient(90deg, var(--bg-3) 25%, var(--rule-strong) 50%, var(--bg-3) 75%);background-size:200% 100%;border-radius:6px;height:12px;animation:1.4s linear infinite shimmer}.skeleton-hero .skeleton-line:first-child{height:44px;width:40%!important}.skeleton-heat .skeleton-line{height:18px}@keyframes shimmer{to{background-position:-200% 0}}.state{border-radius:var(--radius);border:1px dashed var(--rule-strong);color:var(--ink-2);flex-direction:column;align-items:flex-start;gap:6px;padding:14px 16px;display:flex}.state-title{color:var(--ink);align-items:center;gap:8px;font-weight:600;display:inline-flex}.state-error{border-style:solid;border-color:var(--err)}.state-error .state-title .icon{color:var(--err)}.state-body{font-size:var(--fs-sm)}.table{border-collapse:collapse;width:100%;font-size:var(--fs-sm)}.table th,.table td{text-align:left;border-bottom:1px solid var(--rule);vertical-align:middle;white-space:nowrap;padding:7px 10px}.table th{color:var(--ink-2);font-weight:500}.table tbody tr:last-child td{border-bottom:0}.num-col{text-align:right!important}.table td.cell-wrap{white-space:normal;overflow-wrap:anywhere}.table-scroll{-webkit-overflow-scrolling:touch;overflow-x:auto}.req-row{cursor:pointer}.req-row:hover td{background:var(--bg-3)}.req-row.is-open td{background:var(--cobalt-wash)}.req-row.is-failed td:first-child{box-shadow:inset 3px 0 0 var(--err)}.req-expand td{background:var(--bg-3);white-space:normal;padding:14px 16px}.req-detail{flex-direction:column;gap:12px;display:flex}.req-detail-head{font-size:var(--fs-sm);flex-wrap:wrap;align-items:center;gap:10px;display:flex}.kv{font-size:var(--fs-sm);flex-direction:column;gap:6px;margin:0;display:flex}.kv>div{justify-content:space-between;align-items:baseline;gap:12px;display:flex}.kv dt{color:var(--ink-2);white-space:nowrap}.kv dd{text-align:right;word-break:break-all;align-items:center;gap:6px;min-width:0;margin:0;display:inline-flex}.kv-grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px 16px;display:grid}.kv-grid>div{flex-direction:column;align-items:flex-start;gap:1px}.kv-grid dd{text-align:left;font-weight:500}.tag{border:1px solid var(--rule-strong);font-size:var(--fs-xs);color:var(--ink-2);font-family:var(--font-mono);border-radius:999px;padding:1px 6px;display:inline-block}.tag-think{border-color:var(--series-violet);color:var(--series-violet)}.finish{font-family:var(--font-mono);font-size:var(--fs-xs)}.finish-error,.finish-refused,.finish-timeout{color:var(--err)}.finish-abandoned,.finish-length{color:var(--warn-ink)}.finish-tool_calls{color:var(--series-violet)}.meter{background:var(--cobalt-wash);border-radius:4px;height:8px;margin-top:10px;overflow:hidden}.meter-fill{background:var(--cobalt);border-radius:4px;height:100%;display:block}.meter-fill.is-warn{background:var(--orange)}.meter-block{margin-bottom:12px}.meter-head{font-size:var(--fs-sm);color:var(--ink-2);justify-content:space-between;display:flex}.reading{color:var(--ink-2);font-size:var(--fs-sm);flex-direction:column;gap:6px;margin:0;padding-left:18px;line-height:1.55;display:flex}.reading b{color:var(--ink);font-weight:600}.model-card{border-bottom:1px solid var(--rule);align-items:flex-start;gap:12px;margin-bottom:12px;padding-bottom:12px;display:flex}.model-card .kv{flex:1}.cfg-scroll{border-top:1px solid var(--rule);max-height:520px;margin-top:4px;overflow:auto}.cfg-group{margin-top:12px}.cfg-group-title{font-size:var(--fs-sm);color:var(--ink-2);margin-bottom:4px;font-weight:600}.table-cfg td{font-family:var(--font-mono);font-size:var(--fs-xs);white-space:normal;word-break:break-all;padding:4px 8px}.cfg-key{color:var(--ink-2);width:45%}.cfg-val.is-secret{color:var(--ink-3);font-style:italic}.chart{-webkit-user-select:none;user-select:none;outline:none;position:relative}.chart:focus-visible{box-shadow:var(--focus);border-radius:var(--radius)}.chart svg{max-width:100%;display:block;overflow:visible}.chart .grid{stroke:var(--grid);stroke-width:1px}.chart .axis{fill:var(--ink-2);font-family:var(--font-mono);font-variant-numeric:tabular-nums;font-size:10.5px}.chart .axis-title{fill:var(--ink-3)}.chart .chart-nodata{font-family:var(--font-ui);font-size:12px}.chart .band{opacity:.1}.chart .crosshair{stroke:var(--orange);stroke-width:1px;stroke-dasharray:2 3}.chart .ring{stroke:var(--bg-2);stroke-width:2px}.chart .hover-band{fill:var(--ink);opacity:.06}.chart .dot{cursor:pointer;stroke:var(--bg-2);stroke-width:2px;outline:none}.chart .dot.is-hover,.chart .dot:focus-visible{stroke:var(--orange-hi)}.tip{background:var(--bg-glass);-webkit-backdrop-filter:blur(8px);border:1px solid var(--rule-strong);border-radius:var(--radius);font-size:var(--fs-xs);pointer-events:none;min-width:150px;max-width:240px;box-shadow:var(--shadow-pop);z-index:5;padding:8px 10px;position:absolute;top:6px;transform:translate(-50%)}.tip-title{color:var(--ink-2);font-family:var(--font-mono);margin-bottom:4px}.tip-row{grid-template-columns:10px 1fr auto;align-items:center;gap:6px;display:grid}.tip-row .num{font-weight:600}.tip-row-sub{color:var(--ink-2)}.tip-row-total{border-top:1px solid var(--rule);margin-top:3px;padding-top:3px}.tip-body{color:var(--ink);line-height:1.4}.legend{font-size:var(--fs-xs);color:var(--ink-2);flex-wrap:wrap;gap:4px 14px;margin-top:6px;display:flex}.legend-item{align-items:center;gap:6px;display:inline-flex}.fc-head{flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px 12px;margin-bottom:8px;display:flex}.fc-note{color:var(--ink-3);font-size:var(--fs-xs)}.mode-switch .seg-btn{min-height:28px;padding:4px 9px}.chart .fc-glow{opacity:var(--glow-op)}.chart .fc-cap{stroke:var(--ink-3);stroke-dasharray:4 4}.chart .fc-ev{stroke:var(--ink-3);stroke-dasharray:2 3;opacity:.6}.chart .fc-ev-mark{fill:var(--ink-2)}.chart .fc-ev-n{font:600 9px var(--font-mono);fill:var(--ink-2)}.chart .fc-ev-mark.is-alert{fill:var(--warn-ink)}.chart .fc-mini-t{fill:var(--ink);font-size:var(--fs-sm)}.fc-sw-line{border-radius:2px;height:3px}.fc-agg{color:var(--ink-3)}.fc-tip-ev{color:var(--ink-2);margin-top:4px}.fc-table-wrap{overflow-x:auto}.fc-table{border-collapse:collapse;width:100%;font-size:var(--fs-sm)}.fc-table th,.fc-table td{border-bottom:1px solid var(--rule);text-align:left;padding:6px 8px;font-weight:400}.fc-table .num{text-align:right;font-family:var(--font-mono);font-variant-numeric:tabular-nums}.fc-table thead th{color:var(--ink-3);font-size:var(--fs-xs)}.fc-table tfoot th,.fc-table tfoot td{color:var(--ink);border-bottom:0;font-weight:600}.node-chip{min-width:0;color:var(--ink);font-size:var(--fs-sm);white-space:nowrap;align-items:center;gap:6px;text-decoration:none;display:inline-flex}.node-chip.is-lg{font-size:var(--fs-md)}a.node-chip:hover .node-alias{text-decoration:underline}.node-sw{background:var(--c);border:1.5px solid var(--c);border-radius:50%;flex:none;width:9px;height:9px}.node-sw.is-hollow{background:0 0}.node-alias{text-overflow:ellipsis;overflow:hidden}.node-st{color:var(--ink-2);font-size:.85em}.node-st.is-alert{color:var(--warn-ink)}.node-extra{color:var(--ink-2)}.heat{flex-direction:column;gap:10px;display:flex}.heat-scroll{-webkit-overflow-scrolling:touch;padding-bottom:4px;overflow:auto hidden}.heat-svg{display:block}.heat-cell{fill:var(--heat-0);cursor:pointer;outline:none;transition:fill .12s}.heat-cell.level-1{fill:var(--heat-1)}.heat-cell.level-2{fill:var(--heat-2)}.heat-cell.level-3{fill:var(--heat-3)}.heat-cell.level-4{fill:var(--heat-4)}.heat-cell.level-5{fill:var(--heat-5)}.heat-cell.is-today{stroke:var(--orange-hi);stroke-width:2px}.heat-cell.is-active,.heat-cell:focus-visible{stroke:var(--ink);stroke-width:1.5px}.heat-cell:focus-visible{box-shadow:none}.heat-foot{flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:16px;display:flex}.heat-legend{font-size:var(--fs-xs);color:var(--ink-2);font-family:var(--font-mono);align-items:center;gap:3px;display:inline-flex}.heat-legend span:first-child{margin-right:3px}.heat-legend span:last-child{margin-left:3px}.heat-swatch{background:var(--heat-0);border-radius:2.5px;width:11px;height:11px}.heat-swatch.level-1{background:var(--heat-1)}.heat-swatch.level-2{background:var(--heat-2)}.heat-swatch.level-3{background:var(--heat-3)}.heat-swatch.level-4{background:var(--heat-4)}.heat-swatch.level-5{background:var(--heat-5)}.heat-tip{font-size:var(--fs-sm);color:var(--ink-2);min-width:0;max-width:100%;min-height:20px;display:grid}.heat-tip-now,.heat-tip-sizer{flex-wrap:wrap;grid-area:1/1;align-items:baseline;gap:4px 14px;min-width:0;display:flex}.heat-tip-sizer{visibility:hidden;pointer-events:none}.heat-tip-date{color:var(--ink);font-weight:600}.heat-tip-date em{color:var(--orange-hi);font-style:normal;font-weight:500}.heat-tip-vals{flex-wrap:wrap;gap:4px 12px;display:inline-flex}.heat-tip-vals b{color:var(--ink);font-weight:600}.timing{font-size:var(--fs-sm);flex-direction:column;gap:8px;display:flex}.timing-track{border-radius:4px;gap:2px;height:22px;display:flex;overflow:hidden}.timing-seg{white-space:nowrap;align-items:center;min-width:2px;height:100%;padding:0 8px;display:flex;overflow:hidden}.timing-seg-label{color:#fff;font-size:var(--fs-xs)}.seg-queue{background:var(--series-muted)}.seg-prefill{background:var(--series-cobalt)}.seg-decode{background:var(--series-orange)}.timing-legend{color:var(--ink-2);flex-wrap:wrap;gap:4px 14px;display:flex}.timing-legend span{align-items:center;gap:6px;display:inline-flex}.timing-legend b{color:var(--ink);font-weight:500}.timing-total{margin-left:auto}.timing-empty{color:var(--ink-3)}.live-head,.history-head{flex-wrap:wrap;align-items:center;gap:12px;margin-bottom:12px;display:flex}.live-head .btn{margin-left:auto}.history{margin-top:16px}.ledger-line{flex-wrap:wrap;align-items:center;gap:6px 12px;margin:-4px 0 16px;display:flex}.ledger-line .seg-btn[disabled]{opacity:.5}.chip .node-chip{pointer-events:none}.place-line{flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0;display:inline-flex}.here-head{border-top:1px solid var(--rule);flex-wrap:wrap;align-items:center;gap:8px 12px;margin:4px 0 12px;padding-top:14px;display:flex}.history-head{justify-content:space-between;align-items:flex-start}.history-head .toolbar{margin:0}.history .grid-2{margin-top:0}.panel-console .panel-body{margin:0 -18px -14px}.console-export{padding:0 18px 12px}.console-export-actions{flex-wrap:wrap;gap:8px;margin-top:4px;display:flex}.console-export-actions a.btn:hover{text-decoration:none}.console-export-saved{font-size:var(--fs-sm);color:var(--ink-2);flex-wrap:wrap;align-items:center;gap:4px 12px;display:flex}.console-export-saved>span>.icon{color:var(--ok);vertical-align:-4px}.console-export-saved code{overflow-wrap:anywhere}.console-export-saved a{align-items:center;gap:4px;display:inline-flex}.console{background:var(--bg-inset);border-top:1px solid var(--rule);border-radius:0 0 var(--radius) var(--radius);position:relative}.console-status{font-size:var(--fs-xs);color:var(--ink-2);border-bottom:1px solid var(--rule);font-family:var(--font-mono);align-items:center;gap:6px;padding:6px 14px;display:flex}.dot{background:var(--ink-3);border-radius:50%;width:7px;height:7px;display:inline-block}.dot-open{background:var(--ok)}.dot-connecting,.dot-reconnecting,.dot-error{background:var(--warn);animation:1s ease-in-out infinite pulse}.dot-unauthorized{background:var(--err)}.console-scroll{height:440px;font-family:var(--font-mono);outline:none;font-size:12px;line-height:22px;overflow:auto}.console-scroll:focus-visible{box-shadow:inset 0 0 0 2px var(--cobalt)}.console-rows{will-change:transform}.log-line{white-space:nowrap;color:var(--log-info);align-items:flex-start;gap:10px;padding:0 14px;display:flex;overflow:hidden}.log-line:hover{background:var(--bg-3)}.console.is-wrap .log-line{white-space:pre-wrap;overflow:visible}.console.is-wrap .log-msg{white-space:pre-wrap;word-break:break-word}.log-ts{color:var(--ink-3);flex:none}.log-node{flex:none;align-items:center;max-width:120px;display:inline-flex;overflow:hidden}.log-node .node-chip{font-size:var(--fs-xs)}.dev-source{flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:12px;display:flex}.dev-src{border:1px solid var(--rule);background:var(--bg-2);min-height:32px;color:var(--ink-2);font:inherit;font-size:var(--fs-sm);cursor:pointer;border-radius:999px;align-items:center;gap:6px;padding:3px 10px;display:inline-flex}.dev-src.is-on{border-color:var(--cobalt);color:var(--ink);background:color-mix(in srgb, var(--cobalt) 12%, var(--bg-2))}.log-tag{width:62px;color:var(--ink-3);text-align:right;flex:none}.tag-req{color:var(--cobalt-hi)}.tag-cache{color:var(--series-aqua)}.tag-drafter,.tag-think{color:var(--series-violet)}.tag-server{color:var(--ink-2)}.tag-traceback{color:var(--err)}.log-msg{text-overflow:ellipsis;flex:1;min-width:0;overflow:hidden}.log-msg .log-req{color:inherit}.log-msg .log-req:hover{text-decoration:underline;-webkit-text-decoration-color:var(--cobalt-hi);text-decoration-color:var(--cobalt-hi)}.log-line.level-debug{color:var(--log-debug)}.log-line.level-warning{color:var(--log-warning)}.log-line.level-error{color:var(--log-error)}.log-gap{color:var(--orange-hi);padding-left:14px;font-style:italic}.log-copy{opacity:0;flex:none;margin:-2px 0}.log-line:hover .log-copy,.log-line:focus-within .log-copy{opacity:1}mark{background:var(--orange-wash);color:var(--orange-hi);border-radius:2px;padding:0 1px}.chip-float{box-shadow:var(--shadow-pop);background:var(--orange);border-color:var(--orange);color:var(--ink-inverse);position:absolute;bottom:14px;left:50%;transform:translate(-50%)}.console-empty{color:var(--ink-3);pointer-events:none;place-items:center;display:grid;position:absolute;inset:40px 0 0}.testbox{flex-direction:column;gap:10px;display:flex}.testbox-row{flex-wrap:wrap;align-items:center;gap:14px;display:flex}.testbox-row input[type=number]{width:90px}.test-reasoning{font-size:var(--fs-sm);color:var(--ink-2);margin-top:12px}.test-reasoning summary{cursor:pointer}.test-reasoning pre,.test-answer,.test-json pre{white-space:pre-wrap;word-break:break-word;background:var(--bg-inset);border:1px solid var(--rule);border-radius:var(--radius);margin:6px 0 0;padding:10px 12px;font-size:12px;line-height:1.5}.test-answer{color:var(--ink);min-height:44px;margin-top:12px}.test-answer.is-streaming:after{content:\"▍\";color:var(--orange-hi);animation:.8s steps(2,end) infinite pulse}.test-result{flex-direction:column;gap:12px;margin-top:12px;display:flex}.test-result .stat-value{font-size:var(--fs-lg)}.test-json{grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;display:grid}.test-json h4{font-size:var(--fs-sm);color:var(--ink-2);font-weight:500}.test-json pre{max-height:260px;overflow:auto}@media (max-width:1100px){.grid-3{grid-template-columns:repeat(2,minmax(0,1fr))}.grid-2-wide{grid-template-columns:minmax(0,1fr)}}@media (max-width:768px){:root{--gutter:14px;--fs-hero:40px}.grid-2,.grid-3,.grid-2-tight{grid-template-columns:minmax(0,1fr)}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.stats .stat:nth-child(n+3){border-top:1px solid var(--rule)}.stats .stat:nth-child(odd){border-left:0}.stats .stat:nth-child(2n){border-left:1px solid var(--rule)}.hero-main{flex-direction:column;align-items:flex-start;gap:12px}.hero-facts{gap:18px}.panel{padding:14px 14px 12px}.panel-head{flex-direction:column;align-items:stretch}.panel-tools{justify-content:flex-start}.panel-console .panel-body{margin:0 -14px -12px}.console-export{padding:0 14px 12px}.console-scroll{height:360px}.log-tag{display:none}.field-search input{min-width:140px}.history-head{flex-direction:column}.table-req th:nth-child(8),.table-req td:nth-child(8),.table-req th:nth-child(11),.table-req td:nth-child(11){display:none}}@media (max-width:480px){.stats{grid-template-columns:minmax(0,1fr)}.stats .stat{border-left:0!important}.stats .stat+.stat{border-top:1px solid var(--rule)}.seg-btn{padding:6px 8px}.hero-number{font-size:38px}}@media (prefers-reduced-motion:reduce){.pulse,.pill-busy:before,.dot-connecting,.dot-reconnecting,.dot-error,.skeleton-line,.test-answer.is-streaming:after{animation:none}.heat-cell,.switch input,.switch input:after{transition:none}}.live-state{color:var(--ink-2);font-size:var(--fs-sm);align-items:center;gap:6px;display:inline-flex}.live-now{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;display:grid}.live-fig{background:var(--bg-2);border:1px solid var(--rule);border-radius:var(--radius);gap:2px;min-width:0;padding:14px 18px 10px;display:grid}.live-fig-label{color:var(--ink-2);font-size:var(--fs-sm)}.live-fig-value{white-space:nowrap;align-items:baseline;gap:8px;display:flex}.live-fig-num{letter-spacing:-.03em;font-variant-numeric:tabular-nums;font-size:40px;font-weight:600;line-height:1.05}.live-fig.is-na .live-fig-num{color:var(--ink-3)}.live-fig-unit{color:var(--ink-2);font-size:var(--fs-md);font-weight:500}.live-fig-cap{text-overflow:ellipsis;min-width:0;color:var(--ink-3);font-size:var(--fs-xs);cursor:help;margin-left:auto;overflow:hidden}.live-fig-sub{color:var(--ink-2);font-size:var(--fs-sm);align-items:center;gap:6px;min-height:18px;display:flex}.live-fig.is-busy .live-fig-sub{color:var(--orange-hi)}.live-fig qse-spark{margin-top:8px;display:block}.live-fig-foot{color:var(--ink-3);font-size:var(--fs-xs);justify-content:space-between;margin-top:2px;display:flex}.spark{touch-action:pan-y;outline:none;position:relative}.spark:focus-visible{box-shadow:var(--focus);border-radius:var(--radius-sm)}.spark svg{width:100%;height:44px;display:block;overflow:visible}.spark-base{stroke:var(--rule-strong);stroke-dasharray:2 4}.spark-now{fill:var(--orange-hi);stroke:var(--bg-2);stroke-width:1.5px}.spark .crosshair{stroke:var(--orange);stroke-width:1px;opacity:.8}.tip-spark{white-space:nowrap;align-items:baseline;gap:8px;margin-bottom:6px;display:flex;top:auto;bottom:100%}.live-counts{font-size:var(--fs-sm);flex-wrap:wrap;gap:4px 22px;margin:14px 2px 12px;display:flex}.live-count{color:var(--ink-2);align-items:baseline;gap:6px;display:inline-flex}.live-count dd{font-size:var(--fs-md);color:var(--ink-3);font-variant-numeric:tabular-nums;font-weight:600}.live-count.is-hot dd{color:var(--ink)}.live-count.is-warn dd{color:var(--err)}.live-count dt{white-space:nowrap}.live-list{background:var(--bg-2);border:1px solid var(--rule);border-radius:var(--radius);overflow:hidden}.live-table{border-collapse:collapse;width:100%;font-size:var(--fs-sm)}.live-table th{text-align:left;color:var(--ink-3);border-bottom:1px solid var(--rule);white-space:nowrap;padding:8px 10px;font-weight:500}.live-table th.num-col{text-align:right}.live-table td{border-bottom:1px solid var(--rule);vertical-align:top;padding:9px 10px;line-height:1.35}.live-table td.num-col{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.live-table tr:last-child td{border-bottom:0}.live-table th:first-child,.live-table td:first-child{padding-left:16px}.live-table th:last-child,.live-table td:last-child{padding-right:16px}.live-row.is-decode td:first-child{box-shadow:inset 3px 0 0 var(--orange)}.live-row.is-done,.live-card.is-done{color:var(--ink-2)}.live-row.is-done .live-id,.live-card.is-done .live-id{opacity:.8}.live-id{font-family:var(--font-mono);font-size:var(--fs-xs)}.live-meta{color:var(--ink-3);font-size:var(--fs-xs)}.live-now-num{color:var(--ink)}.live-row.is-decode .live-now-num{color:var(--orange-hi)}.phase{white-space:nowrap;align-items:center;gap:6px;font-weight:500;display:inline-flex}.phase-glyph{font-size:11px;line-height:1}.live-cards{display:none}.live-card{border-bottom:1px solid var(--rule);padding:12px 14px}.live-card:last-child{border-bottom:0}.live-card.is-decode{box-shadow:inset 3px 0 0 var(--orange)}.live-card-head{font-size:var(--fs-sm);justify-content:space-between;align-items:center;gap:8px;display:flex}.live-card-id{font-size:var(--fs-xs);overflow-wrap:anywhere;margin:4px 0 8px}.live-card-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 12px;display:grid}.live-card-grid dt{color:var(--ink-3);font-size:var(--fs-xs)}.live-card-grid dd{font-size:var(--fs-sm);font-variant-numeric:tabular-nums}.live-metrics{margin-top:16px}.live-metrics .stats{grid-template-columns:repeat(3,minmax(0,1fr))}.live-metrics-sub{color:var(--ink-3);font-size:var(--fs-xs);margin:6px 2px 0}@media (max-width:1280px){.live-table .c-client{display:none}}@media (max-width:1100px){.live-table{display:none}.live-cards{display:block}}@media (max-width:768px){.live-now{grid-template-columns:minmax(0,1fr);gap:10px}.live-fig{padding:12px 14px 8px}.live-fig-num{font-size:34px}.live-metrics .stats{grid-template-columns:repeat(3,minmax(0,1fr))}.live-metrics .stats .stat{padding:10px 10px 8px}.live-metrics .stats .stat:nth-child(n+3){border-top:0}.live-metrics .stats .stat:nth-child(odd){border-left:1px solid var(--rule)}.live-metrics .stats .stat:first-child{border-left:0}.live-metrics .stat-value{font-size:var(--fs-lg)}}@media (max-width:480px){.live-card-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.live-metrics .stats{grid-template-columns:minmax(0,1fr)}.live-metrics .stats .stat{border-left:0!important}.live-metrics .stats .stat+.stat{border-top:1px solid var(--rule)}}.tone-idle,.tone-queued{--tone:var(--ink-3)}.tone-prefill{--tone:var(--cobalt-hi);--tone-fill:var(--cobalt);--tone-ink:var(--tl-ink-on-light)}.tone-replay{--tone:var(--series-aqua);--tone-fill:var(--series-aqua);--tone-ink:var(--tl-ink-on-dark)}.tone-think{--tone:var(--think);--tone-fill:var(--think);--tone-ink:var(--tl-ink-on-light)}.tone-write{--tone:var(--orange-hi);--tone-fill:var(--orange);--tone-ink:var(--tl-ink-on-light)}.tone-tool{--tone:var(--orange-hi);--tone-fill:var(--orange-hi);--tone-ink:var(--tl-ink-on-light)}.tone-finish{--tone:var(--ink-2);--tone-fill:var(--ink-3);--tone-ink:var(--tl-ink-on-dark)}.tone-wait{--tone:var(--warn-ink)}.tone-ok{--tone:var(--ok)}.tone-bad{--tone:var(--err)}.tone-warn{--tone:var(--warn-ink)}.tone-queued{--tone-fill:var(--series-muted);--tone-ink:var(--tl-ink-on-dark)}:root[data-theme=light] .tone-think,:root[data-theme=light] .tone-tool{--tone-ink:var(--tl-ink-on-dark)}:root[data-theme=light] .tone-queued{--tone-ink:var(--tl-ink-on-light)}:root[data-theme=light] .tone-write{--tone-fill:var(--orange-hi);--tone-ink:var(--tl-ink-on-dark)}:root[data-theme=light] .tone-prefill{--tone-ink:var(--tl-ink-on-dark)}.phase.act,.stop{color:var(--tone)}.live-state.tone-warn{color:var(--warn-ink)}.live-state.tone-bad{color:var(--err)}.dot-stale{background:var(--warn);animation:1s ease-in-out infinite pulse}.live.is-stale .now,.live.is-stale .live-now,.live.is-stale .live-counts,.live.is-stale .live-list,.live.is-stale .recent{opacity:.55}.now{background:var(--bg-2);border:1px solid var(--rule);border-radius:var(--radius);box-shadow:inset 3px 0 0 var(--tone);color:var(--ink);grid-template-columns:auto minmax(0,1fr) auto;grid-template-areas:\"glyph main side\";align-items:start;gap:6px 14px;margin-bottom:14px;padding:14px 18px 14px 16px;display:grid}.now-glyph{text-align:center;width:28px;color:var(--tone);grid-area:glyph;font-size:24px;line-height:1.15}.now.is-moving .now-glyph{animation:1.2s ease-in-out infinite pulse}.now-main{grid-area:main;min-width:0}.now-line{flex-wrap:wrap;align-items:baseline;gap:2px 14px;display:flex}.now-headline{letter-spacing:-.015em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;font-size:22px;font-weight:600;line-height:1.25}.now-numbers{font-size:var(--fs-md);color:var(--ink-2);font-variant-numeric:tabular-nums;flex-wrap:wrap;align-items:baseline;gap:2px 8px;display:inline-flex}.now-warning{color:var(--err);font-size:var(--fs-sm);align-items:center;gap:6px;margin-top:4px;font-weight:500;display:flex}.now-bar{background:var(--rule-strong);border-radius:2px;height:4px;margin-top:10px;overflow:hidden}.now-bar-fill{background:var(--tone);border-radius:2px;height:100%;transition:width .25s linear}.now-bar-est{background:repeating-linear-gradient(-45deg, var(--tone) 0 3px, transparent 3px 6px);opacity:.55;transition:width .25s linear;position:absolute;top:0;bottom:0}.now-side{white-space:nowrap;flex-direction:column;grid-area:side;align-items:flex-end;gap:1px;display:flex}.now-since{font-size:var(--fs-lg);letter-spacing:-.01em;font-weight:600;line-height:1.25}.now-client{font-size:var(--fs-sm);color:var(--ink-2)}.live-fig-rounds{font-size:var(--fs-xs);color:var(--ink-3);font-variant-numeric:tabular-nums}.act .act-detail{color:var(--ink-2);font-weight:400;font-size:var(--fs-xs)}.act.is-moving .phase-glyph{animation:1s ease-in-out infinite pulse}.live-flags{font-size:var(--fs-xs);flex-wrap:wrap;gap:3px 10px;margin-top:4px;display:flex}.flag{align-items:center;gap:4px;display:inline-flex}.flag-glyph{font-size:11px;line-height:1}.flag-bad{color:var(--err);font-weight:600}.flag-continues{color:var(--ink-2)}.tag{border:1px solid var(--rule-strong);color:var(--ink-2);border-radius:3px;padding:0 5px;font-size:10.5px;line-height:16px;display:inline-block}.live-split{font-size:var(--fs-xs);font-weight:400}.live-card-split{margin-top:6px}.live-mem{font-size:var(--fs-xs);color:var(--ink-2);margin:6px 0 0;padding:0;list-style:none}.live-mem li{line-height:16px;display:block}.tl{border-radius:3px;gap:1px;min-width:120px;height:14px;display:flex;overflow:hidden}.tl.is-bad{outline:1px solid var(--err);outline-offset:1px}.tl-seg{background:var(--tone-fill,var(--series-muted));flex:1 1 0;justify-content:center;align-items:center;min-width:3px;display:flex;overflow:hidden}.tl-word{letter-spacing:.01em;white-space:nowrap;color:var(--tone-ink,var(--tl-ink-on-dark));padding:0 4px;font-size:10px;font-weight:600;line-height:1}.live-table .tl-col{vertical-align:middle;width:190px;min-width:150px}.live-table td.tl-col .tl{margin-top:2px}.tl-list{font-size:var(--fs-xs);color:var(--ink-2);grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 12px;margin:8px 0 0;padding:0;list-style:none;display:grid}.tl-list .num{color:var(--ink-3);min-width:52px;display:inline-block}.recent{margin-top:16px}.recent-title{font-size:var(--fs-md);align-items:baseline;gap:8px;margin:0 2px 8px;font-weight:600;display:flex}.recent-title .muted{font-weight:400;font-size:var(--fs-sm)}.recent-list{background:var(--bg-2);border:1px solid var(--rule);border-radius:var(--radius);overflow:hidden}.recent-table{border-collapse:collapse;width:100%;font-size:var(--fs-sm)}.recent-table th{text-align:left;color:var(--ink-3);border-bottom:1px solid var(--rule);white-space:nowrap;padding:8px 10px;font-weight:500}.recent-table th.num-col{text-align:right}.recent-table td{border-bottom:1px solid var(--rule);vertical-align:middle;padding:8px 10px;line-height:1.35}.recent-table td.num-col{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.recent-table td.tl-col{width:120px}.recent-table td.tl-col .tl{min-width:100px;height:8px}.recent-table tr:last-child td{border-bottom:0}.recent-table th:first-child,.recent-table td:first-child{padding-left:16px}.recent-table th:last-child,.recent-table td:last-child{padding-right:16px}.recent-row{cursor:pointer}.recent-row:hover td{background:var(--bg-3)}.recent-row.tone-bad td:first-child{box-shadow:inset 3px 0 0 var(--err)}.recent-row.tone-warn td:first-child{box-shadow:inset 3px 0 0 var(--warn)}.recent-row td:first-child{color:var(--ink-2)}.stop{white-space:nowrap;align-items:center;gap:5px;font-weight:600;display:inline-flex}.tools{font-family:var(--font-mono);font-size:var(--fs-xs)}.recent-open{font:inherit;color:var(--ink);text-align:left;cursor:pointer;background:0 0;border:0;margin:0;padding:0;line-height:1.35}.recent-open:hover{text-underline-offset:2px;text-decoration:underline}.recent-open:focus-visible{box-shadow:var(--focus);border-radius:3px;outline:none}.recent-empty{font-size:var(--fs-sm);margin:0 2px}.rc-unit{display:none}.live-debug{right:12px;bottom:calc(var(--tabbar-h) + 12px);z-index:50;background:var(--bg-glass);border:1px solid var(--rule-strong);border-radius:var(--radius);max-width:280px;font:11px var(--font-mono);color:var(--ink-2);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);padding:8px 10px;position:fixed}.live-debug-gaps{flex-wrap:wrap;gap:4px;margin-top:4px;display:flex}.live-debug-gaps span{background:var(--bg-3);border-radius:3px;padding:0 4px}.live-debug-gaps .is-warn{color:var(--warn-ink)}.live-debug-gaps .is-bad{color:var(--err)}@media (max-width:768px){.now{grid-template-columns:auto minmax(0,1fr);grid-template-areas:\"glyph main\"\"glyph side\";gap:4px 12px;padding:12px 14px 12px 12px}.now-glyph{width:24px;font-size:22px}.now-line{flex-direction:column;gap:2px}.now-headline{font-size:19px}.now-numbers{font-size:var(--fs-base)}.now-side{flex-direction:row;align-items:baseline;gap:10px;margin-top:2px}.now-since,.live-card-head .phase.act{font-size:var(--fs-md)}.live-card .live-flags{margin:0 0 8px}.recent-table thead{display:none}.recent-table,.recent-table tbody{display:block}.recent-row{border-bottom:1px solid var(--rule);flex-wrap:wrap;align-items:baseline;gap:2px 10px;padding:8px 14px 10px;display:flex}.recent-row:last-child{border-bottom:0}.recent-row td{font-size:var(--fs-xs);color:var(--ink-3);white-space:nowrap;border:0;padding:0;display:inline}.recent-row td.rc-stop{white-space:normal;width:100%;font-size:var(--fs-sm);color:var(--ink);order:-1;display:block}.recent-row td.rc-path{width:100%;margin-top:4px;display:block}.recent-row td.rc-path .tl{height:6px}.recent-row .rc-unit{display:inline}.recent-row .recent-open{align-items:flex-start;gap:8px;width:100%;min-height:44px;padding:4px 0;display:flex}.recent-row .recent-sentence{flex:auto;min-width:0}.recent-row.tone-bad td:first-child,.recent-row.tone-warn td:first-child{box-shadow:none}.recent-row.tone-bad{box-shadow:inset 3px 0 0 var(--err)}.recent-row.tone-warn{box-shadow:inset 3px 0 0 var(--warn)}.live-debug{bottom:calc(var(--tabbar-h) + 8px);right:8px}}@media (max-width:480px){.tl-list{grid-template-columns:minmax(0,1fr)}}@media (prefers-reduced-motion:reduce){.now.is-moving .now-glyph,.act.is-moving .phase-glyph,.dot-stale{animation:none}.now-bar-fill,.now-bar-est{transition:none}}.clip{white-space:nowrap;text-overflow:ellipsis;min-width:0;max-width:100%;display:block;overflow:hidden}.live-head{flex-wrap:nowrap;min-width:0;min-height:30px}.live-state{white-space:nowrap;flex:none}.live-head .panel-sub{white-space:nowrap;text-overflow:ellipsis;flex:1 1 0;min-width:0;overflow:hidden}.now{align-items:center}.now-line{flex-wrap:nowrap;min-width:0;height:28px;overflow:hidden}.now-headline{white-space:nowrap;text-overflow:ellipsis;overflow-wrap:normal;flex:0 auto;min-width:0;overflow:hidden}.now-numbers{white-space:nowrap;text-overflow:ellipsis;flex:0 100 auto;min-width:0;display:block;overflow:hidden}.now-sub{height:22px;position:relative}.now-warning{white-space:nowrap;min-width:0;height:18px;margin-top:0;overflow:hidden}.now-bar{margin-top:0;position:absolute;bottom:0;left:0;right:0}.now-side{min-width:6.5rem}.now-since,.now-client{text-align:right;text-overflow:ellipsis;max-width:12rem;display:block;overflow:hidden}.live-fig-num,.live-fig-foot .num,.now-since{font-variant-numeric:tabular-nums}.live-fig-sub{white-space:nowrap;height:18px;min-height:0;overflow:hidden}.live-fig-rounds{white-space:nowrap;text-overflow:ellipsis;height:16px;line-height:16px;overflow:hidden}.live-fig qse-spark,.live-fig .spark{height:44px}.live-counts{flex-wrap:wrap;gap:4px 12px;display:flex}.live-count{flex:1 1 0;min-width:max-content}.live-table,.recent-table{table-layout:fixed;border-collapse:separate;border-spacing:0}.live-table th,.recent-table th{text-overflow:ellipsis;overflow:hidden}.live-table th,.live-table td{padding-left:8px;padding-right:8px}.live-table td{line-height:18px}.live-table td>.clip,.live-table td .live-meta{height:18px}.live-table td .live-flags{height:36px}.live-table .c-act{width:12%}.live-table .c-client,.live-table .c-prompt{width:7.5%}.live-table .c-tokens{width:12.5%}.live-table .c-ttft{width:6%}.live-table .c-prefill{width:7%}.live-table .c-decode{width:9%}.live-table .c-tpb,.live-table .c-elapsed{width:5.5%}.live-table .tl-col{width:11%;min-width:0}.live-table:not(.is-v11) .c-act{width:10%}.live-table .phase.act,.live-table .phase{min-width:0;max-width:100%;display:flex}.phase.act>.clip{flex:0 auto;display:inline-block}.live-table .live-id{display:inline}.live-table b.clip{font-weight:600}.live-sub{font-size:var(--fs-xs)}.live-table .live-split{height:36px}.clip2{-webkit-line-clamp:2;line-clamp:2;white-space:normal;overflow-wrap:anywhere;-webkit-box-orient:vertical;min-width:0;line-height:18px;display:-webkit-box;overflow:hidden}.live-flags .flag{align-items:flex-start}.live-flags .flag-glyph{line-height:18px}.live-table td.tl-col .tl{min-width:0;margin-top:0}.live-flags{flex-wrap:nowrap;align-items:flex-start;min-width:0;height:36px;margin-top:0;overflow:hidden}.live-flags .flag{flex:0 auto;min-width:0}.live-flags .flag-bad,.live-flags .tag{flex:none}.live-card-head{flex-wrap:nowrap;min-width:0}.live-card-head .phase.act{flex:auto;min-width:0}.live-card-client{white-space:nowrap;flex:none}.live-card-id{white-space:nowrap;overflow-wrap:normal;align-items:baseline;gap:6px;min-width:0;display:flex;overflow:hidden}.live-card-id .live-id{flex:none}.live-card-id .live-meta{flex:auto}.live-card .live-flags{height:36px}.live-card-grid dd{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}.live-card-split{white-space:nowrap;text-overflow:ellipsis;height:16px;line-height:16px;overflow:hidden}.tl-list{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:16px;min-height:52px;line-height:16px}.tl-list li{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}@media (min-width:769px) and (max-width:1100px){.live-card-grid{grid-template-columns:repeat(6,minmax(0,1fr))}}@media (max-width:480px){.tl-list{grid-template-columns:repeat(2,minmax(0,1fr))}}.recent-table .rc-when{width:7.5%}.recent-table .rc-client{width:8%}.recent-table .rc-path{width:9%}.recent-table .rc-tokens,.recent-table .rc-ttft,.recent-table .rc-decode{width:6.5%}.recent-table .rc-tools{width:13%}.recent-table .rc-cache{width:12%}.cache-tag{font-size:var(--fs-xs);color:var(--ink-2);align-items:center;gap:6px;display:inline-flex}.cache-tag:before{content:\"\";background:var(--tier,var(--series-muted));border-radius:50%;flex:none;width:8px;height:8px}.tier-end{--tier:var(--series-aqua)}.tier-resident{--tier:var(--series-cobalt)}.tier-store{--tier:var(--series-violet)}.tier-disk{--tier:var(--series-yellow)}.tier-cold{--tier:var(--series-orange)}.tier-response{--tier:var(--series-muted)}.tier-backend{--tier:var(--series-red)}.recent-table td.rc-cache .cache-split{font-size:var(--fs-xs);display:block}.cache-sum{border-collapse:collapse;width:100%;font-size:var(--fs-sm)}.cache-sum th,.cache-sum td{border-bottom:1px solid var(--rule);text-align:left;padding:6px 8px}.cache-sum th{color:var(--ink-3);font-weight:500;font-size:var(--fs-xs)}.cache-sum td.num,.cache-sum th.num{text-align:right;font-variant-numeric:tabular-nums}.cache-sum-bar{background:var(--rule);border-radius:4px;height:8px;margin:4px 0 10px;display:flex;overflow:hidden}.cache-sum-bar span{background:var(--tier)}@media (max-width:768px){.recent-row td.rc-cache .cache-split{margin-left:6px;display:inline}.cache-sum th.opt,.cache-sum td.opt{display:none}}.recent-table td.tl-col .tl{min-width:0}@media (min-width:769px){.recent-table td{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}.recent-open{white-space:nowrap;text-overflow:ellipsis;width:100%;display:block;overflow:hidden}}.live-metrics .stat-value{font-variant-numeric:tabular-nums}@media (max-width:768px){.now-line{height:auto}.now-headline,.now-numbers{max-width:100%;height:24px;line-height:24px;display:block}.now-numbers{height:20px;line-height:20px}.now-side{min-width:0}.now-since,.now-client{text-align:left}}.live-fig .spark svg{clip-path:inset(-8px -6px -4px)}.live-count dd,.live-card-grid dd{margin:0}.tl-list li,.live-card-grid dd{align-items:baseline;gap:.35em;min-width:0;display:flex}.tl-list li>.muted,.live-card-grid dd>.muted{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}.tl-list li>.num{flex:none}.pill-monitor{color:var(--ink-2);text-decoration:none}.pill-monitor.is-on{color:var(--orange-hi);border-color:var(--orange)}.pill-monitor.is-shadow{color:var(--series-violet);border-color:var(--series-violet)}.pill-monitor.is-off:before{background:0 0;box-shadow:inset 0 0 0 1px}.now-sup{min-width:0;height:18px;font-size:var(--fs-sm);color:var(--orange-hi);white-space:nowrap;align-items:baseline;gap:6px;display:flex;overflow:hidden}.now-voice{min-width:0;height:18px;font-size:var(--fs-sm);color:var(--ink-2);white-space:nowrap;align-items:baseline;gap:6px;font-style:italic;display:flex}.now-voice .clip{text-overflow:ellipsis;min-width:0;overflow:hidden}.now-voice-glyph{color:var(--orange-hi);flex:none;font-style:normal}.live-voice{font-style:italic;display:block}.now-sup.is-shadow{color:var(--series-violet)}.now-sup .clip{text-overflow:ellipsis;min-width:0;overflow:hidden}.now-sup-glyph{flex:none}.sup-badge{min-height:18px;font:600 var(--fs-xs) / 16px var(--font-mono);cursor:pointer;border:1px solid var(--orange);background:var(--orange);color:var(--ink-inverse);border-radius:999px;flex:none;align-items:center;gap:3px;padding:0 7px;display:inline-flex}.sup-badge.is-shadow{border-style:dashed;border-color:var(--series-violet);color:var(--series-violet);background:0 0}.sup-badge:focus-visible{outline:2px solid var(--cobalt-hi);outline-offset:1px}.sup-badge[aria-expanded=true]{box-shadow:0 0 0 2px var(--orange-wash)}.live-drawer td{background:var(--bg-2,transparent);padding-top:0}.live-card-drawer,.req-sup{border-top:1px solid var(--rule);margin-top:8px;padding-top:8px}.req-sup-title{font-size:var(--fs-sm);margin:0 0 6px}.sup-events{gap:4px;margin:0;padding:0;list-style:none;display:grid}.sup-event{font-size:var(--fs-sm);grid-template-columns:5.5em 6em auto minmax(0,1fr) 6.5em 5em minmax(0,9em);align-items:baseline;gap:8px;min-width:0;display:grid}.sup-event>span{overflow-wrap:anywhere;min-width:0}.sup-event.is-shadow .sup-ev-action{font-style:italic}@media (max-width:768px){.sup-event{border-bottom:1px solid var(--rule);grid-template-columns:auto auto minmax(0,1fr);row-gap:2px;padding-bottom:6px}.sup-ev-action{grid-column:1/-1}}.sup-ev-mode{justify-self:start}#card-residency{margin-top:16px}.split-bar{background:var(--rule);border-radius:4px;gap:1px;height:18px;display:flex;overflow:hidden}.split-seg{background:var(--seg,var(--ink-3));flex-basis:0;min-width:2px}.split-legend{margin-top:10px}.split-dot{background:var(--seg,var(--ink-3));border-radius:2px;width:8px;height:8px;margin-right:6px;display:inline-block}.residency-stats{margin:12px 0}[data-residency-roles] tr.is-warn td:first-child{box-shadow:inset 2px 0 0 var(--warn)}.split-legend dt,.split-legend dd{overflow-wrap:anywhere;white-space:normal;min-width:0}[data-residency-roles] td{white-space:normal}.split-wrap{margin-bottom:28px;position:relative}.split-rest{background:0 0;flex-basis:0}.split-mark{background:var(--ink-2);width:2px;height:26px;margin-left:-1px;position:absolute;top:-4px}.split-mark.is-peak{background:var(--orange)}.split-mark-label{font-size:var(--fs-xs);color:var(--ink-2);white-space:nowrap;position:absolute;top:27px;left:50%;transform:translate(-50%)}.split-mark.is-peak .split-mark-label{color:var(--orange)}.limits{grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px;margin:10px 0;display:grid}.limit{border:1px solid var(--rule);border-radius:var(--radius-sm);min-width:0;padding:8px 10px}.limit.is-warn{box-shadow:inset 2px 0 0 var(--warn)}.limit-head{flex-wrap:wrap;align-items:center;gap:6px;display:flex}.limit-key{overflow-wrap:anywhere;font-weight:600}.limit-what{margin:2px 0 6px}.limit-value{flex-wrap:wrap;align-items:center;gap:6px;display:flex}.limit-value input{width:7em}.limit-use{align-items:center;gap:8px;margin-top:6px;display:flex}.limit-meter{flex:auto;margin-top:0}.shed-log{font-size:var(--fs-sm);margin:6px 0 0;padding-left:18px}@media (max-width:480px){.limits{grid-template-columns:1fr}}.lane-tag{border:1px solid var(--cobalt-dim);background:var(--cobalt-wash);color:var(--ink-2);font-size:var(--fs-xs);white-space:nowrap;border-radius:999px;padding:0 6px;display:inline-block}.lane-tag[data-lane=pending]{border-style:dashed}.scatter-replays{font-size:var(--fs-xs);color:var(--ink-2);margin:8px 0 0;padding:0;list-style:none}.scatter-replays li{border-top:1px solid var(--rule);flex-wrap:wrap;gap:4px 10px;padding:4px 0;display:flex}.scatter-replays .num{font-variant-numeric:tabular-nums}.scatter-replays .link-btn{color:var(--cobalt-hi);font:inherit;cursor:pointer;text-underline-offset:2px;background:0 0;border:0;padding:0;text-decoration:underline}.scatter-replays .link-btn:focus-visible{box-shadow:var(--focus);border-radius:2px}.act-dialog{border:1px solid var(--rule-strong);border-radius:var(--radius-lg);background:var(--bg-2);width:min(560px,100vw - 32px);max-height:calc(100dvh - 48px);color:var(--ink);box-shadow:var(--shadow-pop);padding:0}.act-dialog.is-danger{border-color:var(--err);border-top-width:4px}.act-dialog[open]{animation:act-in var(--dur-2) var(--ease-out)}.act-dialog::backdrop{background:#080c108c}.act-body{flex-direction:column;gap:12px;padding:16px 18px;display:flex}.act-head{justify-content:space-between;align-items:center;gap:12px;display:flex}.act-head h2{font:700 var(--fs-lg) / 1.2 var(--font-disp)}.act-sec ul{font-size:var(--fs-sm);flex-direction:column;gap:4px;margin:4px 0 0;padding-left:18px;line-height:1.45;display:flex}.act-sec.is-removes li::marker{color:var(--err)}.act-sec.is-keeps li::marker{color:var(--ok)}.act-sec.is-removes h3{color:var(--err)}.act-blocked{border-radius:var(--radius);background:var(--warn-wash);font-size:var(--fs-sm);padding:10px 12px}.act-done{font-weight:600}.act-type input,.act-engine select{width:100%}.act-foot{justify-content:flex-end;gap:8px;padding-top:4px;display:flex}@keyframes act-in{0%{opacity:0;transform:translateY(6px)}}@media (max-width:640px){.act-foot .btn{flex:1;justify-content:center}.act-dialog{border-radius:var(--radius-lg) var(--radius-lg) 0 0;width:100vw;max-width:100vw;max-height:88dvh;margin:auto 0 0}}@media (prefers-reduced-motion:reduce){.act-dialog[open]{animation:none}}",
			".view-weights{flex-direction:column;gap:16px;display:flex}.lw-head{flex-wrap:wrap;align-items:center;gap:12px;display:flex}.lw-head-title{align-items:center;gap:10px;display:flex}.lw-head-title h2{letter-spacing:-.015em;margin:0;font-size:1.25rem;font-weight:650}.lw-head-right{flex-wrap:wrap;align-items:center;gap:8px;margin-left:auto;display:flex}.lw-badge{font-size:var(--fs-xs);font-family:var(--font-mono);border:1px solid var(--border);background:var(--surface-2,var(--bg));color:var(--muted);border-radius:999px;align-items:center;gap:5px;padding:2px 8px;font-weight:600;display:inline-flex}.lw-badge.exl3{border-color:var(--cobalt);background:var(--cobalt-wash);color:var(--cobalt)}.lw-badge.exact{border-color:color-mix(in srgb, #10b981 55%, var(--border));color:#10b981;background:#10b9811f}.lw-badge.requant{border-color:color-mix(in srgb, #f59e0b 55%, var(--border));color:#f59e0b;background:#f59e0b1f}.lw-badge.mod{border-color:color-mix(in srgb, #f59e0b 65%, var(--border));color:#f59e0b;background:#f59e0b29}.lw-badge.changed{border-color:color-mix(in srgb, #ef4444 55%, var(--border));color:#ef4444;background:#ef44441f}.lw-stats{grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:10px;display:grid}.lw-stat{border-radius:var(--radius,10px);border:1px solid var(--border);background:var(--surface);flex-direction:column;gap:4px;padding:12px 14px;display:flex}.lw-stat.warn{border-color:color-mix(in srgb, #f59e0b 60%, var(--border));background:color-mix(in srgb, #f59e0b 6%, var(--surface))}.lw-stat-k{font-size:var(--fs-xs);color:var(--muted);text-transform:uppercase;letter-spacing:.05em}.lw-stat-v{font-size:1.25rem;font-weight:650;font-family:var(--font-mono);line-height:1.2}.lw-stat-sub{font-size:var(--fs-xs);color:var(--muted);font-family:var(--font-mono)}.lw-tabs{border-bottom:1px solid var(--border);flex-wrap:wrap;gap:6px;padding-bottom:8px;display:flex}.lw-tab{color:var(--muted);font-size:var(--fs-sm);cursor:pointer;background:0 0;border:1px solid #0000;border-radius:8px;align-items:center;gap:6px;padding:6px 12px;font-weight:550;transition:background .12s,color .12s,border-color .12s;display:inline-flex}.lw-tab:hover{color:var(--ink);background:var(--surface)}.lw-tab.on{color:var(--cobalt);background:var(--cobalt-wash);border-color:color-mix(in srgb, var(--cobalt) 40%, var(--border))}.lw-tab-count{font-size:11px;font-family:var(--font-mono);color:#f59e0b;background:#f59e0b33;border-radius:999px;padding:0 6px}.lw-split{grid-template-columns:minmax(290px,360px) minmax(0,1fr);align-items:start;gap:14px;display:grid}@media (max-width:980px){.lw-split{grid-template-columns:1fr}}.lw-browser{border-radius:var(--radius,10px);border:1px solid var(--border);background:var(--surface);flex-direction:column;gap:10px;padding:12px;display:flex}.lw-filter-row{grid-template-columns:1fr 1fr;gap:6px;display:grid}.lw-input,.lw-select,.lw-textarea{box-sizing:border-box;border:1px solid var(--border);background:var(--bg);width:100%;color:var(--ink);font-size:var(--fs-sm);border-radius:8px;padding:7px 10px;font-family:inherit}.lw-input.mono,.lw-textarea.mono{font-family:var(--font-mono);font-size:var(--fs-xs)}.lw-textarea{resize:vertical;min-height:76px}.lw-tensor-list{flex-direction:column;gap:4px;max-height:620px;padding-right:2px;display:flex;overflow-y:auto}.lw-tensor-item{text-align:left;cursor:pointer;color:var(--ink);background:0 0;border:1px solid #0000;border-radius:8px;flex-direction:column;gap:3px;padding:8px 10px;transition:background .1s,border-color .1s;display:flex}.lw-tensor-item:hover{background:var(--bg);border-color:var(--border)}.lw-tensor-item.on{background:var(--cobalt-wash);border-color:var(--cobalt)}.lw-tensor-name{font-family:var(--font-mono);word-break:break-all;align-items:center;gap:6px;font-size:12px;font-weight:600;display:flex}.lw-dot-mod{background:#f59e0b;border-radius:50%;flex-shrink:0;width:7px;height:7px;box-shadow:0 0 6px #f59e0b}.lw-tensor-meta{color:var(--muted);font-size:11px;font-family:var(--font-mono);flex-wrap:wrap;align-items:center;gap:6px;display:flex}.lw-inspector{flex-direction:column;gap:14px;display:flex}.lw-card{border-radius:var(--radius,10px);border:1px solid var(--border);background:var(--surface);flex-direction:column;gap:12px;padding:14px 16px;display:flex}.lw-card-head{flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;display:flex}.lw-card-title{font-weight:650;font-size:var(--fs-sm);align-items:center;gap:8px;display:flex}.lw-viz-grid{grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:12px;display:grid}@media (max-width:760px){.lw-viz-grid{grid-template-columns:1fr}}.lw-viz-box{border:1px solid var(--border);background:var(--bg);border-radius:8px;flex-direction:column;gap:8px;padding:10px;display:flex}.lw-viz-label{color:var(--muted);font-size:11px;font-family:var(--font-mono);justify-content:space-between;display:flex}.lw-heatmap-svg,.lw-hist-svg{border-radius:6px;width:100%;height:auto;display:block}.lw-mini-stats{grid-template-columns:repeat(auto-fit,minmax(105px,1fr));gap:8px;display:grid}.lw-mini{background:var(--bg);border:1px solid var(--border);border-radius:6px;padding:6px 8px}.lw-mini-k{color:var(--muted);text-transform:uppercase;letter-spacing:.04em;font-size:10px}.lw-mini-v{font-family:var(--font-mono);font-size:12px;font-weight:600}.lw-edit-grid{grid-template-columns:repeat(auto-fit,minmax(145px,1fr));align-items:end;gap:10px;display:grid}.lw-field{flex-direction:column;gap:4px;display:flex}.lw-field label{color:var(--muted);font-size:11px;font-weight:550}.lw-presets{flex-wrap:wrap;align-items:center;gap:6px;display:flex}.lw-preset{border:1px solid var(--border);background:var(--bg);color:var(--ink);font-size:11px;font-family:var(--font-mono);cursor:pointer;border-radius:6px;padding:4px 9px}.lw-preset:hover{border-color:var(--cobalt);color:var(--cobalt)}.lw-banner{font-size:var(--fs-xs);font-family:var(--font-mono);border:1px solid var(--border);background:var(--bg);border-radius:8px;padding:9px 12px}.lw-banner.ok{border-color:color-mix(in srgb, #10b981 55%, var(--border));background:color-mix(in srgb, #10b981 10%, var(--bg))}.lw-banner.err{border-color:color-mix(in srgb, #ef4444 55%, var(--border));background:color-mix(in srgb, #ef4444 10%, var(--bg));color:#ef4444}.lw-banner.readonly{border-color:var(--border);background:color-mix(in srgb, var(--cobalt) 8%, var(--bg));color:var(--muted)}.lw-banner.readonly code{color:var(--cobalt)}.lw-slice-grid{grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:4px;max-height:210px;display:grid;overflow-y:auto}.lw-cell{border:1px solid var(--border);background:var(--bg);font-family:var(--font-mono);border-radius:5px;flex-direction:column;gap:1px;padding:4px 6px;font-size:11px;display:flex}.lw-cell.delta{border-color:color-mix(in srgb, #f59e0b 55%, var(--border))}.lw-cell-idx{color:var(--muted);font-size:9px}.lw-cell-d{color:#f59e0b;font-size:9px}@media (max-width:820px){.lw-compare-grid{grid-template-columns:1fr}}.lw-out-box{border:1px solid var(--border);background:var(--bg);border-radius:8px;flex-direction:column;gap:8px;padding:12px;display:flex}.lw-out-box.edited{border-color:color-mix(in srgb, var(--cobalt) 55%, var(--border))}.lw-out-text{white-space:pre-wrap;word-break:break-word;font-family:var(--font-mono);margin:0;font-size:12px;line-height:1.5}.lw-sweep-grid{grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;display:grid}.lw-layer-row{border:1px solid var(--border);background:var(--bg);font-family:var(--font-mono);border-radius:8px;grid-template-columns:76px 76px minmax(140px,1fr) 90px 90px auto;align-items:center;gap:10px;padding:7px 10px;font-size:12px;display:grid}.lw-bar-track{background:var(--surface);border:1px solid var(--border);border-radius:999px;height:10px;overflow:hidden}.lw-bar-fill{background:var(--cobalt);border-radius:999px;height:100%}.lw-bar-fill.mod{background:#f59e0b}.lw-table-wrap{width:100%;overflow-x:auto}.lw-table{border-collapse:collapse;width:100%;font-size:12px;font-family:var(--font-mono)}.lw-table th,.lw-table td{text-align:left;border-bottom:1px solid var(--border);padding:8px 10px}.lw-table th{color:var(--muted);text-transform:uppercase;letter-spacing:.04em;font-family:inherit;font-size:11px}.lw-table tr:hover td{background:color-mix(in srgb, var(--cobalt) 5%, transparent)}.lw-row-actions{flex-wrap:wrap;align-items:center;gap:6px;display:flex}.lw-sr-wrap{flex-direction:column;gap:14px;display:flex}.lw-sr-hero{border-left:3px solid var(--cobalt);flex-direction:column;gap:10px;display:flex}.lw-sr-title{font-size:16px;font-weight:600}.lw-sr-pills{flex-wrap:wrap;gap:6px;display:flex}.lw-sr-workload{flex-direction:column;gap:10px;display:flex}.lw-sr-add-sample{grid-template-columns:2fr 1.2fr 1fr auto;align-items:center;gap:8px;display:grid}.lw-sr-grid{grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;display:grid}.lw-sr-card{cursor:pointer;flex-direction:column;justify-content:space-between;transition:border-color .15s,background .15s;display:flex}.lw-sr-card:hover{border-color:color-mix(in srgb, var(--cobalt) 50%, var(--border))}.lw-sr-card-active{border-color:var(--cobalt);background:color-mix(in srgb, var(--cobalt) 6%, var(--surface))}.lw-sr-summary{color:var(--muted);margin:8px 0;font-size:12.5px;line-height:1.45}.lw-sr-card-meta{color:var(--muted);flex-wrap:wrap;gap:10px;font-size:11.5px;display:flex}.lw-sr-editor{border-color:color-mix(in srgb, var(--cobalt) 60%, var(--border))}.lw-sr-form-grid{grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-top:10px;display:grid}.lw-sr-form-grid label,.lw-sr-full{color:var(--muted);flex-direction:column;gap:4px;font-size:12px;display:flex}.lw-sr-full{margin-top:8px}.lw-sr-json{width:100%;font-family:var(--font-mono);border:1px solid var(--border);background:var(--bg);color:var(--fg);border-radius:8px;margin-top:10px;padding:10px;font-size:12px}.lw-sr-bars{flex-direction:column;gap:6px;margin-top:6px;display:flex}.lw-sr-bar-row{grid-template-columns:42px 1fr 72px;align-items:center;gap:8px;font-size:12px;display:grid}.lw-sr-bar-track{background:var(--bg);border:1px solid var(--border);border-radius:999px;height:8px;overflow:hidden}.lw-sr-bar-fill{background:var(--cobalt);border-radius:999px;height:100%}.lw-sr-pairs{flex-direction:column;gap:10px;margin-top:6px;display:flex}.lw-sr-pair{border:1px solid var(--border);background:var(--bg);border-radius:8px;padding:10px}.lw-sr-pair-prompt{margin-bottom:8px;font-size:12.5px}.lw-compare-grid{grid-template-columns:1fr 1fr;gap:10px;display:grid}.lw-compare-box pre{white-space:pre-wrap;word-break:break-word;font-family:var(--font-mono);margin:4px 0 0;font-size:11.5px;line-height:1.45}.lw-sr-trace{font-family:var(--font-mono);color:var(--muted);margin:6px 0 0;padding-left:18px;font-size:11.5px;line-height:1.5}.lw-sr-history{flex-wrap:wrap;gap:6px;margin-top:6px;display:flex}.lw-row{flex-wrap:wrap;align-items:center;gap:8px;display:flex}.lw-row-between{flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;display:flex}.lw-subhead{text-transform:uppercase;letter-spacing:.04em;color:var(--muted);font-size:12px;font-weight:600}@media (max-width:760px){.lw-sr-add-sample,.lw-compare-grid{grid-template-columns:1fr}}"
		].map((e) => {
			let t = new CSSStyleSheet();
			return t.replaceSync(e), t;
		});
		let t = document.createElement("qse-live-weights");
		t.params = Ue().params, Ge((e) => {
			t.params = e;
		}), e.append(t);
	}
};
customElements.get("lab-live-weights") || customElements.define("lab-live-weights", it);
