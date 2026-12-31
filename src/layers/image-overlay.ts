import type { LatLngBounds, MapController, Unsubscribe } from "../types.js";
import { assertBounds } from "../validate.js";

const IMAGE_URL = /^(https?:\/\/|data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]|\/|\.{1,2}\/)/i;

export interface ImageOverlayOptions {
  /** The image: an http(s) URL, a relative URL or a data:image URL. */
  url: string;
  /** [south, west, north, east] the image is stretched over */
  bounds: LatLngBounds;
  /** 0..1 (default 1) */
  opacity?: number;
  /** Stacking order among layers. */
  zIndex?: number;
}

export interface ImageOverlay {
  setOpacity(opacity: number): void;
  setBounds(bounds: LatLngBounds): void;
  setUrl(url: string): void;
  setVisible(visible: boolean): void;
  destroy(): void;
}

/** A picture pinned to the map between two corners (a floor plan, a scanned map, a radar image), like Google Maps' GroundOverlay */
export function createImageOverlay(map: MapController, options: ImageOverlayOptions): ImageOverlay {
  const surface = map.surface;
  if (!surface) throw new Error("the image overlay needs an engine with a surface (the default TuiMapEngine has one)");
  assertBounds(options.bounds);
  if (!IMAGE_URL.test(options.url)) throw new Error("image overlay url must be http(s), a relative path or a data:image URL");
  let bounds = options.bounds, dead = false, raf = 0;
  const img = document.createElement("img");
  img.className = "tuimap-image-overlay"; img.alt = ""; img.draggable = false; img.src = options.url;
  img.style.cssText = `position:absolute;max-width:none;pointer-events:none;opacity:${options.opacity ?? 1}`;
  const remove = surface.addOverlay(img, options.zIndex ?? 1);
  const place = () => {
    raf = 0;
    if (dead || map.destroyed) return;
    const nw = surface.latLngToPoint([bounds[2], bounds[1]]), se = surface.latLngToPoint([bounds[0], bounds[3]]);
    img.style.left = `${nw.x}px`; img.style.top = `${nw.y}px`;
    img.style.width = `${se.x - nw.x}px`; img.style.height = `${se.y - nw.y}px`;
  };
  const schedule = () => { if (!raf && !dead) raf = requestAnimationFrame(place); };
  const offs: Unsubscribe[] = [surface.onViewChange(schedule), map.events.on("map:destroy", () => overlay.destroy())];
  place();
  const overlay: ImageOverlay = {
    setOpacity(o) { img.style.opacity = String(Math.max(0, Math.min(1, o))); },
    setBounds(b) { assertBounds(b); bounds = b; place(); },
    setUrl(url) { if (!IMAGE_URL.test(url)) throw new Error("image overlay url must be http(s), a relative path or a data:image URL"); img.src = url; },
    setVisible(v) { img.style.display = v ? "" : "none"; if (v) place(); },
    destroy() { if (dead) return; dead = true; cancelAnimationFrame(raf); offs.forEach((f) => f()); remove(); },
  };
  return overlay;
}
