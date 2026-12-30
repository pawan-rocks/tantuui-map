/**
 * Attribution strings are HTML in tile provider configs ("&copy; <a href=...>OpenStreetMap</a>").
 * Keep only text and http(s) links; everything else is dropped.
 */
export function attributionFragment(html: string): DocumentFragment {
  const out = document.createDocumentFragment();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const walk = (from: Node, into: Node) => {
    for (const node of Array.from(from.childNodes)) {
      if (node.nodeType === 3) into.appendChild(document.createTextNode(node.textContent ?? ""));
      else if (node instanceof Element) {
        if (node.tagName === "A" && /^https?:\/\//i.test(node.getAttribute("href") ?? "")) {
          const a = document.createElement("a");
          a.href = node.getAttribute("href")!;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          walk(node, a);
          into.appendChild(a);
        } else walk(node, into);
      }
    }
  };
  walk(doc.body, out);
  return out;
}
