// Small DOM helpers and icons shared by the demo pages. Text always goes through textContent, never innerHTML.
// ================================================================ helpers
export type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  const { class: cls, ...rest } = props as Record<string, unknown>;
  if (cls) el.className = cls as string;
  // aria-* and data-* are attributes, not properties
  for (const [k, v] of Object.entries(rest)) { if (/^(aria|data)-/.test(k)) el.setAttribute(k, String(v)); else (el as unknown as Record<string, unknown>)[k] = v; }
  for (const k of kids) if (k) el.append(k);
  return el;
}
const SVG = "http://www.w3.org/2000/svg";
const ICONS: Record<string, string[]> = {
  draw: ["M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"], fleet: ["M10 17h4V5H2v12h3", "M20 17h2v-3.3a4 4 0 0 0-1.2-2.8L19 9h-5", "M5 17.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0", "M15 17.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0"],
  data: ["M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z", "M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6", "M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"], checks: ["M22 11.1V12a10 10 0 1 1-5.9-9.1", "M22 4 12 14l-3-3"],
  search: ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "m21 21-4.3-4.3"], sun: ["M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z", "M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"],
  moon: ["M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"], help: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3", "M12 17h.01"], left: ["m15 18-6-6 6-6"],
  trash: ["M3 6h18", "M8 6V4h8v2", "M19 6l-1 14H6L5 6"], download: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "M7 10l5 5 5-5", "M12 15V3"], upload: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "M17 8l-5-5-5 5", "M12 3v12"],
  locate: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M22 12h-4M6 12H2M12 6V2M12 22v-4"], shield: ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"], wifi: ["M5 12.5a11 11 0 0 1 14 0", "M1.4 9a16 16 0 0 1 21.2 0", "M8.5 16.4a6 6 0 0 1 7 0", "M12 20h.01"],
  play: ["M6 4l14 8-14 8z"], pause: ["M6 4h4v16H6zM14 4h4v16h-4z"], layers: ["M12 2 2 7l10 5 10-5z", "M2 17l10 5 10-5", "M2 12l10 5 10-5"], check: ["M20 6 9 17l-5-5"], x: ["M18 6 6 18M6 6l12 12"],
  alert: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 8v4M12 16h.01"], pin: ["M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11z", "M12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"],
  copy: ["M9 9h11v11H9z", "M5 15V5h10"], compass: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "m16 8-2.5 5.5L8 16l2.5-5.5z"], route: ["M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M8 17h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6"], map: ["M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z", "M9 4v14M15 6v14"], flame: ["M12 2s5 4.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"], image: ["M3 5h18v14H3z", "M3 16l5-5 4 4 3-3 6 6", "M9 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"], swap: ["M7 4v14", "M3 14l4 4 4-4", "M17 20V6", "M13 10l4-4 4 4"], city: ["M3 21h18", "M5 21V8l7-4 7 4v13", "M9 12h2M13 12h2M9 16h2M13 16h2"], truck: ["M5 17h14", "M3 17V8h11v9", "M14 11h4l3 3v3"],
};
export function icon(name: string): SVGSVGElement {
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true");
  for (const d of ICONS[name] ?? []) { const p = document.createElementNS(SVG, "path"); p.setAttribute("d", d); s.append(p); }
  return s;
}
export const btn = (label: string, onClick: () => void, o: { cls?: string; icon?: string; title?: string } = {}) =>
  h("button", { class: `btn ${o.cls ?? ""}`.trim(), type: "button", onclick: onClick, title: o.title ?? "" }, o.icon ? icon(o.icon) : null, label ? h("span", { textContent: label }) : null);
export const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
export const note = (t: string) => h("p", { class: "note", textContent: t });
export const card = (title: string | null, ...kids: Child[]) => h("div", { class: "card" }, title ? h("h3", { textContent: title }) : null, ...kids);
export const row = (...kids: Child[]) => h("div", { class: "row" }, ...kids);
export const stat = (label: string, b: HTMLElement) => h("div", { class: "stat" }, b, h("span", { textContent: label }));
export const sw = (label: string, input: HTMLInputElement) => h("label", { class: "switch" }, input, label);
export const seg = (opts: [string, string][], value: string, on: (v: string) => void) => {
  const root = h("div", { class: "seg", role: "group" });
  const sync = (v: string) => root.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
  for (const [v, label] of opts) { root.append(h("button", { type: "button", textContent: label, onclick: () => { sync(v); on(v); } }, null)); (root.lastElementChild as HTMLElement).dataset.v = v; }
  sync(value);
  return Object.assign(root, { set: sync });
};
export function toast(msg: string, kind: "ok" | "bad" | "" = "") {
  const t = h("div", { class: `toast ${kind}` }, icon(kind === "bad" ? "alert" : "check"), h("span", { textContent: msg }));
  $("#toasts").append(t);
  setTimeout(() => t.remove(), 3200);
}
export const timeNow = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

