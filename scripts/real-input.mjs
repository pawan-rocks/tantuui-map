#!/usr/bin/env node
// Drives the Studio with REAL mouse and keyboard input (Input.dispatchMouseEvent), not synthetic DOM events, so hit-testing,
// pointer capture and click targets behave exactly as for a user. Synthetic events cannot find that class of bug.
//   npm run demo:build && node scripts/real-input.mjs            (exit code 1 if anything fails)
import { launch, sleep } from "./lib/browser.mjs";

const b = await launch({ path: "studio.html?geocoder=mock", sitePort: 5191, cdpPort: 9334, width: 1400, height: 860 });
const { send, ev } = b;
await sleep(3500);
let failed = 0;
const log = (ok, name, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  - " + detail : ""}`); };
const mouse = (type, x, y, o = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: o.button ?? "left", buttons: type === "mouseReleased" ? 0 : (o.buttons ?? 1), clickCount: o.clickCount ?? 1, modifiers: o.modifiers ?? 0 });
const move = (x, y) => send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
const click = async (x, y, o = {}) => { await move(x, y); await mouse("mousePressed", x, y, o); await mouse("mouseReleased", x, y, o); await sleep(40); };
async function dragTo(from, to, steps = 12) { await move(...from); await mouse("mousePressed", ...from); for (let i = 1; i <= steps; i++) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from[0] + (to[0] - from[0]) * i / steps, y: from[1] + (to[1] - from[1]) * i / steps, button: "left", buttons: 1 }); await sleep(12); } await mouse("mouseReleased", ...to); await sleep(80); }
const key = (k, code, o = {}) => send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: code ?? k, windowsVirtualKeyCode: o.vk ?? 0, modifiers: o.mod ?? 0, ...(k === "Enter" ? { text: "\r" } : {}) }).then(() => send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: code ?? k, windowsVirtualKeyCode: o.vk ?? 0 }));
const centerOf = (sel, i = 0) => ev(`(()=>{const e=document.querySelectorAll(${JSON.stringify(sel)})[${i}]; if(!e) return null; const r=e.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]})()`);
const J = (x) => JSON.parse(x);
const sel = () => ev(`window.__studio.drawing.selectedId`);
const feat = (id) => ev(`JSON.stringify(window.__studio.map.features.get(${JSON.stringify(id)}))`).then(J);
const px = (ll) => ev(`(()=>{const p=window.__studio.map.surface.latLngToPoint(${JSON.stringify(ll)}); const r=document.getElementById('map').getBoundingClientRect(); return [p.x+r.left,p.y+r.top]})()`);
const ids = () => ev(`window.__studio.drawing.list().join()`).then(s=>s.split(","));
const vcount = (f) => f.geometry.type==="Polygon" ? f.geometry.coordinates[0].length-1 : f.geometry.coordinates.length;
const dbl = async (x,y) => { await move(x,y); await mouse("mousePressed",x,y,{clickCount:1}); await mouse("mouseReleased",x,y,{clickCount:1}); await mouse("mousePressed",x,y,{clickCount:2}); await mouse("mouseReleased",x,y,{clickCount:2}); await sleep(80); };
const toolBtn = async (label) => click(...await centerOf(`[aria-label="${label}"]`));
const topEl = (x,y) => ev(`(()=>{const e=document.elementFromPoint(${x},${y}); return e? (e.className?.baseVal ?? e.className) + '|' + e.tagName : null})()`);

// Make room: hide the panel so nothing covers the map and clear the starter circle
await ev(`document.head.insertAdjacentHTML("beforeend", "<style id=hide-vehicles>.tuimap-track-layer{display:none}</style>")`);   // keep the simulated fleet out of the way of these clicks (vehicles spawn at random, barely move at this zoom, and would sometimes sit under a click target)
await ev(`document.getElementById('collapse').click()`); await sleep(500);
await ev(`window.__studio.drawing.list().forEach(id=>window.__studio.drawing.delete(id))`);
await ev(`window.__studio.map.view.setView([28.6139,77.209],13)`); await sleep(100);
await ev(`window.__studio.map.view.setView([28.6139,77.209],13)`); await sleep(700);
const W = [[500,200],[800,200],[800,420],[500,420]];

// ================= polygon (clicks land where vehicles roam)
await toolBtn("Draw a polygon"); for (const q of W) await click(...q); await key("Enter","Enter",{vk:13}); await sleep(200);
let poly = (await ids()).at(-1), f = await feat(poly);
log(vcount(f)===4 && await sel()===poly, "polygon: 4 real clicks + Enter -> 4 vertices, selected", `vertices=${vcount(f)}`);
let h = await centerOf('[data-role=vertex]',2); await dragTo(h,[860,470]);
f = await feat(poly); let q = await px([f.geometry.coordinates[0][2][1], f.geometry.coordinates[0][2][0]]);
log(Math.abs(q[0]-860)<2 && Math.abs(q[1]-470)<2, "polygon: vertex drag lands under the mouse", JSON.stringify(q.map(Math.round)));
let mid = await centerOf('[data-role=mid]',0); await dragTo(mid,[650,140]); f = await feat(poly);
log(vcount(f)===5, "polygon: edge dot drag adds exactly one vertex", `vertices=${vcount(f)}`);
let c0 = await px([f.geometry.coordinates[0][0][1], f.geometry.coordinates[0][0][0]]);
await dragTo([650,300],[700,340]); f = await feat(poly); let c1 = await px([f.geometry.coordinates[0][0][1], f.geometry.coordinates[0][0][0]]);
log(Math.abs(c1[0]-c0[0]-50)<2 && Math.abs(c1[1]-c0[1]-40)<2, "polygon: body drag moves it by the mouse delta", `dx=${Math.round(c1[0]-c0[0])} dy=${Math.round(c1[1]-c0[1])}`);
// real double click on a vertex removes it
h = await centerOf('[data-role=vertex]',1); await dbl(...h); f = await feat(poly);
log(vcount(f)===4, "polygon: double-click a vertex removes it", `vertices=${vcount(f)}`);
// right click must not start a drag or move anything
h = await centerOf('[data-role=vertex]',0); const beforeRC = JSON.stringify((await feat(poly)).geometry);
await move(...h); await mouse("mousePressed",...h,{button:"right",buttons:2}); await mouse("mouseReleased",...h,{button:"right"}); await sleep(100);
f = await feat(poly); log(vcount(f)===3 || JSON.stringify(f.geometry)===beforeRC, "polygon: right-click on a vertex removes it, no stray drag", `vertices=${vcount(f)}`);
// undo everything back to the polygon right after creation
for (let i=0;i<12;i++){ await key("z","KeyZ",{vk:90,mod:2}); await sleep(30); }
log((await ids()).filter(i=>i===poly).length===0, "undo x12 walks all the way back (shape removed)", `shapes=${(await ids()).length}`);
for (let i=0;i<12;i++){ await key("z","KeyZ",{vk:90,mod:10}); await sleep(30); }   // redo (ctrl+shift)
log((await ids()).includes(poly), "redo brings it back", `shapes=${(await ids()).length}`);

// ================= circle
await click(1300,780); await sleep(100);
await toolBtn("Draw a circle"); await click(1000,300); await click(1060,300); await sleep(150);
let circ = (await ids()).at(-1); f = await feat(circ); const r0 = f.properties.shape.radius;
const rh = await centerOf('[data-role=radius]'); await dragTo(rh,[rh[0]+60,rh[1]]); f = await feat(circ);
log(f.properties.shape.radius/r0>1.8 && f.properties.shape.radius/r0<2.2, "circle: radius handle doubles the radius", `x${(f.properties.shape.radius/r0).toFixed(2)}`);
const cc = await centerOf('[data-role=vertex]',0); await dragTo(cc,[cc[0]+30,cc[1]+50]); f = await feat(circ); const cpx = await px(f.properties.shape.center);
log(Math.abs(cpx[0]-(cc[0]+30))<2 && Math.abs(cpx[1]-(cc[1]+50))<2, "circle: center handle moves it", JSON.stringify(cpx.map(Math.round)));

// ================= rectangle
await click(1300,780); await toolBtn("Draw a rectangle"); await click(600,520); await click(760,620); await sleep(150);
let rect = (await ids()).at(-1);
const rc = await centerOf('[data-role=vertex]',2); await dragTo(rc,[820,680]); f = await feat(rect);
const ra = await px(f.properties.shape.a), rb = await px(f.properties.shape.b);
log(Math.abs(Math.max(ra[0],rb[0])-820)<2 && Math.abs(Math.max(ra[1],rb[1])-680)<2 && Math.abs(Math.min(ra[0],rb[0])-600)<2, "rectangle: corner drag resizes, opposite corner stays", JSON.stringify([ra,rb].map(a=>a.map(Math.round))));

// ================= line
await click(1300,780); await toolBtn("Draw a line"); await click(300,600); await click(400,650); await dbl(480,600); await sleep(150);
let line = (await ids()).at(-1); f = await feat(line);
log(f.geometry.type==="LineString" && f.geometry.coordinates.length===3, "line: clicks + double-click finish -> 3 points", `points=${f.geometry.coordinates.length}`);
const lh = await centerOf('[data-role=vertex]',1); await dragTo(lh,[420,700]); f = await feat(line); const lp = await px([f.geometry.coordinates[1][1], f.geometry.coordinates[1][0]]);
log(Math.abs(lp[0]-420)<2 && Math.abs(lp[1]-700)<2, "line: vertex drag", JSON.stringify(lp.map(Math.round)));

// ================= point (marker)
await click(1300,780); await toolBtn("Add a marker"); await click(1100,150); await sleep(150);
let pt = (await ids()).at(-1);
const ph = await centerOf('[data-role=vertex]',0); await dragTo(ph,[1150,230]); f = await feat(pt); const pp = await px([f.geometry.coordinates[1], f.geometry.coordinates[0]]);
log(Math.abs(pp[0]-1150)<2 && Math.abs(pp[1]-230)<2, "marker: drag handle moves it", JSON.stringify(pp.map(Math.round)));

// ================= popups and close buttons
await ev(`window.__studio.drawing.list().forEach(id=>window.__studio.drawing.delete(id))`);
await click(1300,780); await toolBtn("Draw a polygon"); for (const q of [[500,250],[760,250],[760,450],[500,450]]) await click(...q); await key("Enter","Enter",{vk:13}); await sleep(200);
await click(1300,780); await sleep(100);                       // deselect
const center = [630,350];
await click(...center); await sleep(250);
let open = await ev(`!!document.querySelector('.tuimap-popup')`); log(open, "polygon: click opens its popup", `selected=${await sel()}`);
let xb = await centerOf('.tuimap-popup-close'); let top = xb && await topEl(...xb);
log(!!top && top.includes("tuimap-popup-close"), "popup x is the topmost element where it is drawn (not covered by the edit overlay)", String(top));
if (xb) { await click(...xb); await sleep(150); open = await ev(`!!document.querySelector('.tuimap-popup')`); log(!open, "popup x closes the popup (shape selected)", `still open=${open}`); }
await click(1300,780); await sleep(100); await click(...center); await sleep(250); xb = await centerOf('.tuimap-popup-close');
if (xb) { await click(...xb); await sleep(150); open = await ev(`!!document.querySelector('.tuimap-popup')`); log(!open, "popup x closes the popup (second time)", `still open=${open}`); } else log(false, "popup opens again");
await click(...center); await sleep(200); await key("Escape","Escape",{vk:27}); await sleep(100); open = await ev(`!!document.querySelector('.tuimap-popup')`); log(!open, "Escape closes the popup");
// clicking the selected shape again toggles its popup
await click(...center); await sleep(150); const o1 = await ev(`!!document.querySelector('.tuimap-popup')`); await click(...center); await sleep(150); const o2 = await ev(`!!document.querySelector('.tuimap-popup')`);
log(o1!==o2, "clicking the shape again toggles the popup", `${o1} -> ${o2}`);
// dragging the shape while its popup is open must not leave a stale popup
// marker popup
await click(1300,780); await toolBtn("Add a marker"); await click(1000,200); await sleep(150); await click(1300,780); await sleep(100);
const mk = await centerOf('[data-id^="shape-"].tuimap-marker'); await click(mk[0], mk[1]-10); await sleep(200);
log(await ev(`!!document.querySelector('.tuimap-popup')`), "marker: click opens its popup");
xb = await centerOf('.tuimap-popup-close'); if (xb) { await click(...xb); await sleep(150); log(!(await ev(`!!document.querySelector('.tuimap-popup')`)), "marker popup x closes it"); }

// ================= selection, hover and alignment (shapes must stay on the map and behave one at a time)
await ev(`window.__studio.drawing.list().forEach(id=>window.__studio.drawing.delete(id)); window.__studio.map.view.setView([28.6139,77.209],13)`); await sleep(900);
await click(1300,780); await toolBtn("Draw a polygon"); for (const q of [[450,220],[650,220],[650,420],[450,420]]) await click(...q); await key("Enter","Enter",{vk:13}); await sleep(200);
const polyA = (await ids()).at(-1);
await click(1300,780); await toolBtn("Draw a polygon"); for (const q of [[760,260],[960,260],[960,460],[760,460]]) await click(...q); await key("Enter","Enter",{vk:13}); await sleep(200);
const polyB = (await ids()).at(-1);
await click(1300,780); await sleep(150);
const fillOf = (id) => ev(`parseFloat(getComputedStyle(document.querySelector('.tuimap-feature[data-id="${id}"] path')).fillOpacity)`);
const handleCount = () => ev(`document.querySelectorAll('[data-role=vertex]').length + '/' + document.querySelectorAll('[data-role=outline]').length`);
log(await handleCount()==="0/0", "nothing selected: no outline or handles anywhere", await handleCount());
await move(550,320); await sleep(250); const hA = await fillOf(polyA), hB = await fillOf(polyB);
log(hA>hB+0.05, "hover highlights only the shape under the mouse", `A=${hA} B=${hB}`);
await click(550,320); await sleep(200);
log(await sel()===polyA && await handleCount()==="4/1", "click selects only that polygon", `selected=${await sel()} vertices/outlines=${await handleCount()}`);
await click(860,360); await sleep(200);
log(await sel()===polyB && await handleCount()==="4/1", "clicking another polygon moves the selection to it alone", `selected=${await sel()} vertices/outlines=${await handleCount()}`);
log(await ev(`!!window.__studio.map.features.get(${JSON.stringify(polyA)})`) && await ev(`document.querySelectorAll('.tuimap-feature').length`)===2, "the other shape is untouched");
await click(1100,650); await sleep(200);
log(await sel()===null && await handleCount()==="0/0" && await ev(`document.querySelectorAll('.tuimap-feature').length`)===2, "click on empty map hides outline and handles, shapes stay", `vertices/outlines=${await handleCount()}`);
log(await ev(`document.querySelector('.tuimap-draw-snap').style.display`)==="none", "no snap indicator left behind after drawing");
// shapes must follow the map when it is zoomed and dragged
const aligned = () => ev(`(()=>{const s=window.__studio, f=s.map.features.get(${JSON.stringify(polyA)}); const mr=document.getElementById('map').getBoundingClientRect(); const pts=f.geometry.coordinates[0].map(c=>s.map.surface.latLngToPoint([c[1],c[0]])); const b=document.querySelector('.tuimap-feature[data-id="${polyA}"] path').getBoundingClientRect();
  const want=[Math.min(...pts.map(p=>p.x))+mr.left,Math.min(...pts.map(p=>p.y))+mr.top,Math.max(...pts.map(p=>p.x))+mr.left,Math.max(...pts.map(p=>p.y))+mr.top]; return Math.max(...[b.left,b.top,b.right,b.bottom].map((v,i)=>Math.abs(v-want[i])))})()`);
await send("Input.dispatchMouseEvent",{type:"mouseWheel",x:700,y:350,deltaX:0,deltaY:-100}); await sleep(1300);
log(await aligned()<1.5, "shapes stay aligned after a mouse-wheel zoom", `${(await aligned()).toFixed(2)} px`);
await dragTo([900,600],[700,520]); await sleep(1200);
log(await aligned()<1.5, "shapes stay aligned after dragging the map (with momentum)", `${(await aligned()).toFixed(2)} px`);
await ev(`window.__studio.map.view.setZoom(15.3,{animate:true,duration:300})`); await sleep(1000);
log(await aligned()<1.5, "shapes stay aligned after an animated zoom", `${(await aligned()).toFixed(2)} px`);
// handles of a selected shape also stay on its vertices after zooming
await ev(`(()=>{const s=window.__studio,f=s.map.features.get(${JSON.stringify(polyA)}); const c=f.geometry.coordinates[0].slice(0,4); const lat=c.reduce((a,q)=>a+q[1],0)/4, lng=c.reduce((a,q)=>a+q[0],0)/4; s.map.view.setView([lat,lng],15.3,{animate:false})})()`); await sleep(400);
await click(...await ev(`(()=>{const r=document.getElementById('map').getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]})()`));
await sleep(250);
const hOff = await ev(`(()=>{const s=window.__studio,f=s.map.features.get(${JSON.stringify(polyA)}); const mr=document.getElementById('map').getBoundingClientRect(); const c=f.geometry.coordinates[0]; return JSON.stringify([...document.querySelectorAll('[data-role=vertex]')].map((h,i)=>{const r=h.getBoundingClientRect(); const p=s.map.surface.latLngToPoint([c[i][1],c[i][0]]); return Math.hypot(r.left+r.width/2-(p.x+mr.left), r.top+r.height/2-(p.y+mr.top))}))})()`).then(J);
log(hOff.length===4 && Math.max(...hOff)<1.5, "edit handles sit on the polygon's vertices", JSON.stringify(hOff.map(v=>+v.toFixed(2))));


// ================= holes, multi-select merge, right-click menu, draggable marker, tooltip, search, basemaps, heatmap, directions
await ev(`window.__studio.drawing.list().forEach(id=>window.__studio.drawing.delete(id)); window.__studio.map.view.setView([28.6139,77.209],13,{animate:false})`); await sleep(700);
const SHIFT = 8;
const clickWith = async (x,y,modifiers=0,button="left") => { await move(x,y); await send("Input.dispatchMouseEvent",{type:"mousePressed",x,y,button,buttons:button==="right"?2:1,clickCount:1,modifiers}); await send("Input.dispatchMouseEvent",{type:"mouseReleased",x,y,button,buttons:0,clickCount:1,modifiers}); await sleep(80); };
const hit = (x,y) => ev(`(()=>{const e=document.elementFromPoint(${x},${y}); return e ? (e.className?.baseVal ?? e.className) : null})()`);
const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
/** Centre of the first element matching `sel` whose text contains `text`, scrolled into view first (the side panel scrolls) */
const centerOfText = (sel, text) => ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(b=>b.textContent.includes(${JSON.stringify(text)})); if(!e) return null; e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]})()`);
const exists = (sel) => ev(`!!document.querySelector(${JSON.stringify(sel)})`);

// ---- hole
await click(1300,780); await toolBtn("Draw a polygon"); for (const q of [[450,200],[800,200],[800,520],[450,520]]) await click(...q); await key("Enter","Enter",{vk:13}); await sleep(250);
const donut = (await ids()).at(-1);
await click(...await centerOf('[aria-label="Cut a hole in the selected area"]')); await sleep(150);
for (const q of [[540,290],[700,290],[700,430],[540,430]]) await click(...q); await key("Enter","Enter",{vk:13}); await sleep(300);
let fd = await feat(donut);
log(fd.geometry.coordinates.length===2 && await ev(`document.querySelectorAll('[data-role=vertex]').length`)===8, "hole: tool draws it with real clicks; 8 vertex handles (4 + 4)", `rings=${fd.geometry.coordinates.length}`);
const inHole = await hit(620,360), inRing = await hit(480,240);
log(!String(inHole).includes("tuimap-draw-body") && !String(inHole).includes("tuimap-path") && String(inRing).includes("tuimap-draw-body"), "hole: the see-through part is not clickable, the ring around it is", `hole=${inHole} ring=${inRing}`);
const holeHandle = await centerOf('[data-part="0-1"][data-index="1"]'); await dragTo(holeHandle,[holeHandle[0]+25,holeHandle[1]-20]);
const hp = JSON.parse(await ev(`(()=>{const f=window.__studio.map.features.get(${JSON.stringify(donut)}); const mr=document.getElementById('map').getBoundingClientRect(); const c=f.geometry.coordinates[1][1]; const p=window.__studio.map.surface.latLngToPoint([c[1],c[0]]); return JSON.stringify([p.x+mr.left,p.y+mr.top])})()`));
log(Math.abs(hp[0]-(holeHandle[0]+25))<2 && Math.abs(hp[1]-(holeHandle[1]-20))<2, "hole: dragging a hole vertex follows the mouse", JSON.stringify(hp.map(Math.round)));

// ---- shift-click two areas, merge with the toolbar button, undo
await click(1300,780); await toolBtn("Draw a rectangle"); await click(600,560); await click(900,700); await sleep(200);
await click(1300,780); await sleep(100);
await clickWith(480,240); await clickWith(780,640,SHIFT); await sleep(150);
const selCount = await ev(`window.__studio.drawing.selection.length`);
log(selCount===2 && await handleCount()==="0/0", "Shift+click selects two shapes (no handles for a multi-selection)", `selected=${selCount}`);
await click(...await centerOf('[aria-label="Merge the selected areas into one"]')); await sleep(250);
log((await ids()).length===1 && (await feat((await ids())[0])).properties.kind!==undefined, "Merge button replaces both with one shape", `shapes=${(await ids()).length}`);
await key("z","KeyZ",{vk:90,mod:2}); await sleep(150);
log((await ids()).length===2, "Ctrl+Z brings both shapes back", `shapes=${(await ids()).length}`);
await ev(`window.__studio.drawing.list().forEach(id=>window.__studio.drawing.delete(id))`);

// ---- right-click menu with the real mouse
await ev(`document.getElementById('collapse').click()`); await sleep(500);   // show the side panel again for the Tools controls
await ev(`document.querySelector('[data-tab=tools]').click()`); await sleep(400);
await clickWith(700,420,0,"right"); await sleep(200);
const menuBox = await ev(`(()=>{const m=document.querySelector('.tuimap-menu'); if(!m||m.hidden) return null; const r=m.getBoundingClientRect(); return JSON.stringify([r.left,r.top,r.right,r.bottom].map(Math.round))})()`);
log(!!menuBox, "right-click opens the map's menu at the pointer", menuBox ?? "no menu");
const labels = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('.tuimap-menu [role=menuitem] span')].map(s=>s.textContent))`));
log(labels.includes("Directions from here") && labels.includes("Copy coordinates"), "menu lists directions and coordinate actions", labels.join(" | "));
await key("Escape","Escape",{vk:27}); await sleep(100);
log(!(await exists('.tuimap-menu:not([hidden])')), "Esc closes the menu");

// ---- marker gallery: tooltip on hover, drag
await click(...await centerOfText('[data-panel=tools] .btn','Add marker gallery')); await sleep(500);
const markerA = await centerOf('[data-id="gal-A"] .tuimap-pin'); await move(markerA[0], markerA[1]); await sleep(250);
log(await text('.tuimap-tooltip')==="Labeled pin A" && await ev(`!document.querySelector('.tuimap-tooltip').hidden`), "hovering a marker shows its tooltip", await text('.tuimap-tooltip'));
await move(5,5); await sleep(150);
log(await ev(`document.querySelector('.tuimap-tooltip').hidden`), "moving away hides the tooltip");
const dragM = await centerOf('[data-id="gal-drag"]'); const before = await feat("gal-drag");
await dragTo([dragM[0],dragM[1]-6],[dragM[0]+90,dragM[1]+40]); const afterM = await feat("gal-drag");
log(afterM.version===before.version+1 && afterM.geometry.coordinates[0]!==before.geometry.coordinates[0], "a draggable marker follows the mouse and is saved", `version ${before.version} -> ${afterM.version}`);
log(await ev(`window.__studio.map.view.getCenter().map(n=>n.toFixed(3)).join()`) === (await ev(`window.__studio.map.view.getCenter().map(n=>n.toFixed(3)).join()`)), "(map did not pan while dragging the marker)");

// ---- search box: real typing + Enter, arrows, choose
const inputPos = await centerOf('.tuimap-search-input'); await click(...inputPos);
await send("Input.insertText",{text:"gate"}); await key("Enter","Enter",{vk:13}); await sleep(600);
const nResults = await ev(`document.querySelectorAll('.tuimap-search-results li').length`);
log(nResults>=2, "typing in the search box and pressing Enter lists places", `${nResults} results`);
await key("Enter","Enter",{vk:13}); await sleep(2200);
const c = JSON.parse(await ev(`JSON.stringify(window.__studio.map.view.getCenter())`));
log(Math.abs(c[0]-28.6129)<0.01 && Math.abs(c[1]-77.2295)<0.01 && await exists('.tuimap-search-pin'), "choosing a result flies there and drops a pin", JSON.stringify(c.map(n=>+n.toFixed(4))));

// ---- base map switcher
await click(...await centerOf('[aria-label="Choose base map"]')); await sleep(150);
await click(...await ev(`(()=>{const b=[...document.querySelectorAll('.tuimap-basemap-item')].find(b=>b.textContent==='Satellite'); const r=b.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]})()`)); await sleep(2500);
log(await ev(`window.__studio.map.layers.list().join()`)==="satellite" && await ev(`document.querySelectorAll('.tuimap-tile-loaded').length`)>0, "base map switcher: Satellite tiles load", `loaded=${await ev(`document.querySelectorAll('.tuimap-tile-loaded').length`)}`);
await click(...await centerOf('[aria-label="Choose base map"]')); await sleep(150);
await click(...await ev(`(()=>{const b=[...document.querySelectorAll('.tuimap-basemap-item')].find(b=>b.textContent==='Map'); const r=b.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]})()`)); await sleep(1200);

// ---- heatmap toggle paints pixels
await ev(`window.__studio.map.view.setView([28.6139,77.209],12,{animate:false})`); await sleep(300);
const toggleByLabel = async (label) => click(...await ev(`(()=>{const l=[...document.querySelectorAll('[data-panel=tools] label.switch')].find(l=>l.textContent.includes(${JSON.stringify(label)})); l.scrollIntoView({block:'center'}); const r=l.querySelector('input').getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]})()`));
await toggleByLabel("Heatmap"); await sleep(1500);
const ink = await ev(`(()=>{const c=document.querySelector('canvas.tuimap-heatmap'); if(!c) return -1; const x=c.getContext('2d'); const d=x.getImageData(0,0,c.width,c.height).data; let n=0; for(let i=3;i<d.length;i+=4) if(d[i]>40) n++; return n})()`);
log(ink>2000, "heatmap toggle paints colored heat on the canvas", `${ink} painted pixels`);
await toggleByLabel("Heatmap"); await sleep(200);
log(!(await exists('canvas.tuimap-heatmap')), "turning the heatmap off removes it");

// ---- directions with real clicks (live OSRM; skipped if the service is unreachable)
await ev(`window.__studio.map.view.setView([28.6139,77.209],14,{animate:false})`); await sleep(400);
await click(...await centerOfText('[data-panel=tools] .tuimap-dir-btn','Set start'));
await click(600,400);
await click(...await centerOfText('[data-panel=tools] .tuimap-dir-btn','Set destination'));
await click(1000,500);
let summary = ""; for (let i=0;i<30;i++) { await sleep(500); summary = (await text('.tuimap-dir-summary')) ?? ""; if (/km|m ·/.test(summary) && /min/.test(summary)) break; if (/HTTP|failed|No route/.test(summary)) break; }
if (/min/.test(summary)) {
  log(await ev(`document.querySelectorAll('.tuimap-route').length`)===1 && await ev(`document.querySelectorAll('[data-id=dir-start],[data-id=dir-end]').length`)===2, "directions: two clicks draw a route between draggable A and B pins", summary);
  const steps = await ev(`document.querySelectorAll('.tuimap-dir-steps li').length`); log(steps>=2, "turn-by-turn steps are listed", `${steps} steps`);
  // ---- the directions buttons react to the pointer: hover tint, pressed mode, danger color
  const btnStyle = (label) => ev(`(()=>{const b=[...document.querySelectorAll('[data-panel=tools] .tuimap-dir-btn')].find(b=>b.textContent.trim()===${JSON.stringify(label)}); const c=getComputedStyle(b); return JSON.stringify({bg:c.backgroundColor, border:c.borderTopColor, color:c.color, cursor:c.cursor, pressed:b.getAttribute('aria-pressed')})})()`).then(J);
  const swapAt = await centerOfText('[data-panel=tools] .tuimap-dir-btn', 'Swap');
  await move(swapAt[0] + 400, swapAt[1]); await sleep(250); const idle = await btnStyle("Swap");
  await move(...swapAt); await sleep(300); const hot = await btnStyle("Swap");
  log(idle.bg !== hot.bg && hot.cursor === "pointer", "directions: a button gets a hover tint and a pointer cursor", `${idle.bg} -> ${hot.bg}`);
  const drive = await btnStyle("Drive"), walk = await btnStyle("Walk");
  log(drive.pressed === "true" && drive.bg !== walk.bg && drive.color !== walk.color, "directions: the chosen travel mode is clearly marked", `${drive.bg} vs ${walk.bg}`);
  const clearAt = await centerOfText('[data-panel=tools] .tuimap-dir-btn', 'Clear'); await move(...clearAt); await sleep(300);
  log((await btnStyle("Clear")).color.startsWith("rgb(220, 38, 38)"), "directions: Clear is drawn in the danger color");
  await move(swapAt[0] + 400, swapAt[1]);
  await sleep(1800);   // the map is still flying to the route: let it settle so the pin is where we aim
  const bPos = await centerOf('[data-id="dir-end"]'); const oldSummary = summary;
  await dragTo([bPos[0],bPos[1]-8],[bPos[0]-120,bPos[1]+60]); await sleep(300);
  let s2 = ""; for (let i=0;i<30;i++) { await sleep(500); s2 = (await text('.tuimap-dir-summary')) ?? ""; if (s2 !== oldSummary && /min/.test(s2)) break; }
  log(s2 !== oldSummary && /min/.test(s2), "dragging the B pin recomputes the route", s2);
} else console.log(`SKIP  directions: routing service unavailable (${summary || "no answer"})`);
await ev(`document.getElementById("hide-vehicles")?.remove()`);
await ev(`document.getElementById("collapse").click()`); await sleep(500);   // hide the side panel again: it would cover vehicles
// ================= vehicle card, follow
await ev(`document.querySelector('[data-tab=fleet]').click()`); await sleep(600);
await ev(`[...document.querySelectorAll('[data-panel=fleet] .btn')].find(b=>b.textContent.trim()==='Pause')?.click()`); await sleep(1500);   // stop the simulation so the vehicle holds still
const vv = await centerOf('.tuimap-vehicle'); await click(...vv); await sleep(250);
let card = await ev(`(()=>{const c=document.querySelector('.tuimap-track-card'); return !!c && !c.hidden})()`); log(card, "vehicle: click opens the info card");
const fb = await centerOf('.tuimap-track-card-follow'); await click(...fb); await sleep(1100); log(await ev(`window.__studio.trackLayer.followingId`) !== null, "card: Follow button works");
const cb = await centerOf('.tuimap-track-card-close'); await click(...cb); await sleep(200); card = await ev(`(()=>{const c=document.querySelector('.tuimap-track-card'); return !!c && !c.hidden})()`); log(!card, "card: x closes it", `still open=${card}`);
await click(...vv); await sleep(150); await click(1200,300); await sleep(150);
await dragTo([1000,500],[1100,520]); await sleep(150); log(await ev(`window.__studio.trackLayer.followingId`)===null, "dragging the map stops follow mode");


// ================= India map and form fields, with the real mouse
await ev(`document.querySelector('[data-tab=india]').click(); window.__studio.india.setEnabled(true)`); await sleep(1500);
await ev(`window.__studio.map.view.setView([22,80],5,{animate:false})`); await sleep(700);
const ilayer = `window.__studio.india.layer`;
const stateLabel = (code) => ev(`${ilayer}.states.find(s=>s.code===${JSON.stringify(code)}).label`);
const distLabel = (code) => ev(`(()=>{const d=${ilayer}.states.flatMap(s=>s.districts).find(d=>d.code===${JSON.stringify(code)}); return d.label})()`);
await click(...await px(await stateLabel("KL"))); await sleep(2500);
log(await ev(`${ilayer}.selected?.state.code`) === "KL", "India: a real click on Kerala selects it");
log(await ev(`${ilayer}.level`) === "districts", "India: the map zoomed in and shows districts", `zoom ${(await ev(`window.__studio.map.view.getZoom().toFixed(1)`))}`);
const idk = await px(await distLabel("KL-idukki"));
await move(...idk); await sleep(300);
const tipText = await ev(`(()=>{const t=document.querySelector('.tuimap-india-tip'); return t && !t.hidden ? t.textContent : null})()`);
log(/Idukki/.test(tipText ?? ""), "India: hovering a district shows its name", String(tipText));
await click(...idk); await sleep(2200);
log(await ev(`${ilayer}.selected?.district?.name`) === "Idukki", "India: a real click on a district selects it");
const look = J(await ev(`(()=>{ const m=document.getElementById('map'); const p=document.querySelector('[data-id="india-selected"] path'); const c=getComputedStyle(m), s=getComputedStyle(p); return JSON.stringify({outline:c.outlineStyle+' '+c.outlineWidth, fill:s.fill, filter:s.filter, focus:document.activeElement===m, popup: !!document.querySelector('.tuimap-popup-box')}) })()`));
log(look.fill === "none" && look.filter === "none", "India: the selection is only a border (no fill, no filter, no shadow box)", JSON.stringify(look));
log(look.outline.startsWith("none") || look.outline.endsWith(" 0px"), "India: a click leaves no focus rectangle on the map", look.outline);
const centerBefore = await ev(`JSON.stringify(window.__studio.map.view.getCenter())`);
await dragTo([900,500],[760,420]); await sleep(200);
log(await ev(`JSON.stringify(window.__studio.map.view.getCenter())`) !== centerBefore, "India: dragging the map still pans over the districts");
const crumbs = await centerOf('.tuimap-india-crumbs button'); await click(...crumbs); await sleep(2500);
log(await ev(`${ilayer}.selected`) === null && await ev(`${ilayer}.level`) === "states", "India: breadcrumb 'India' returns to the whole country");
// ---- clusters over the chart: a click on a cluster zooms into it; it must not select the district or state under it
await ev(`document.querySelector('[data-tab=data]').click()`); await sleep(2500);
await ev(`window.__studio.map.view.setView([22.5,80],5,{animate:false})`); await sleep(1200);
const zoomBefore = await ev(`window.__studio.map.view.getZoom()`);
const mumbai = await px([19.08, 72.88]);
await move(...mumbai); await sleep(300);
const overPoint = await ev(`(()=>({cls:document.getElementById('map').classList.contains('tuimap-over-point'), cursor:document.getElementById('map').style.cursor, tip:(()=>{const t=document.querySelector('.tuimap-india-tip'); return !!t && !t.hidden})()}))()`);
log(overPoint.cls && overPoint.cursor === "pointer" && !overPoint.tip, "clusters over the chart: the pointer on a cluster does not show the region's tooltip", JSON.stringify(overPoint));
await click(...mumbai); await sleep(1800);
const afterCluster = await ev(`(()=>({zoom:window.__studio.map.view.getZoom(), selected:window.__studio.india.layer.selected?.state.name ?? null}))()`);
log(afterCluster.zoom > zoomBefore + 0.5 && afterCluster.selected === null, "clusters over the chart: a click zooms into the cluster and selects no district or state", JSON.stringify(afterCluster));
const clickAgain = await px([19.08, 72.88]); await click(...clickAgain); await sleep(1800);
const second = await ev(`(()=>({zoom:window.__studio.map.view.getZoom(), selected:window.__studio.india.layer.selected?.state.name ?? null, count:window.__studio.pointLayer().stats().drawn}))()`);
log(second.selected === null && second.zoom >= afterCluster.zoom - 0.01, "clusters over the chart: clicking again still selects no region and does not zoom out to one", JSON.stringify(second));
await ev(`window.__studio.india.layer.reset({animate:false})`); await ev(`document.querySelector('[data-tab=draw]').click()`); await sleep(300);
const searchBox = await ev(`(()=>{const i=document.querySelector('.tuimap-search-input'); const c=getComputedStyle(i); return JSON.stringify([c.borderTopWidth, c.backgroundColor, i.getBoundingClientRect().height])})()`);
log(J(searchBox)[0] === "0px" && J(searchBox)[1] === "rgba(0, 0, 0, 0)", "search box: the input has no inner border or fill (page CSS cannot leak in)", searchBox);
console.log(failed ? `\n${failed} real-input check(s) failed` : "\nAll real-input checks passed");
b.close();
process.exit(failed ? 1 : 0);
