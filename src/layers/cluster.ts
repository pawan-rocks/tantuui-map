export interface Cluster {
  /** Centroid in world pixels at zoom 0 */
  x: number;
  y: number;
  count: number;
  /** Index into the source data when count is 1, otherwise -1 */
  index: number;
  minX: number; minY: number; maxX: number; maxY: number;
}

export interface ClusterOptions {
  /** Cluster radius in screen pixels (default 60) */
  radius?: number;
  /** Highest zoom level that still clusters; above it every point is shown (default 16) */
  maxZoom?: number;
}

/**
 * Grid clustering. Points that fall in the same `radius`-pixel cell at an integer zoom merge into one
 * cluster at their centroid. Each zoom level is computed once, on demand, in a single O(n) pass.
 */
export class ClusterIndex {
  readonly radius: number;
  readonly maxZoom: number;
  private cache = new Map<number, Cluster[]>();

  constructor(private xs: Float64Array, private ys: Float64Array, options: ClusterOptions = {}) {
    this.radius = options.radius ?? 60;
    this.maxZoom = options.maxZoom ?? 16;
  }

  /** True when points are shown individually at this zoom */
  isRaw(zoom: number): boolean { return Math.floor(zoom) > this.maxZoom; }

  clustersAt(zoom: number): Cluster[] {
    const z = Math.max(0, Math.min(Math.floor(zoom), this.maxZoom + 1));
    const hit = this.cache.get(z);
    if (hit) return hit;
    const scale = 2 ** z / this.radius;
    const cells = new Map<number, Cluster & { sx: number; sy: number }>();
    for (let i = 0; i < this.xs.length; i++) {
      const x = this.xs[i]!, y = this.ys[i]!;
      const key = Math.floor(x * scale) * 1_048_576 + Math.floor(y * scale);
      const c = cells.get(key);
      if (!c) cells.set(key, { x, y, sx: x, sy: y, count: 1, index: i, minX: x, minY: y, maxX: x, maxY: y });
      else {
        c.count++; c.sx += x; c.sy += y; c.index = -1;
        if (x < c.minX) c.minX = x; if (x > c.maxX) c.maxX = x;
        if (y < c.minY) c.minY = y; if (y > c.maxY) c.maxY = y;
      }
    }
    const out: Cluster[] = [];
    for (const c of cells.values()) {
      if (c.count > 1) { c.x = c.sx / c.count; c.y = c.sy / c.count; }
      out.push(c);
    }
    // Keep the cache small: only the few zooms near the current one are likely to be reused
    if (this.cache.size > 6) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(z, out);
    return out;
  }
}
