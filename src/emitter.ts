import type { Unsubscribe } from "./types.js";

/** Small typed event emitter shared by the add-on modules. A throwing listener does not stop the others. */
export class Emitter<M extends object> {
  private map = new Map<keyof M, Set<(e: never) => void>>();
  on<K extends keyof M>(type: K, listener: (event: M[K]) => void): Unsubscribe {
    let set = this.map.get(type);
    if (!set) this.map.set(type, (set = new Set()));
    set.add(listener as (e: never) => void);
    return () => void set.delete(listener as (e: never) => void);
  }
  emit<K extends keyof M>(type: K, event: M[K]): void {
    for (const fn of [...(this.map.get(type) ?? [])]) {
      try { (fn as (e: M[K]) => void)(event); } catch (error) { console.error(`[tantuui-maps] listener for "${String(type)}" threw`, error); }
    }
  }
  clear() { this.map.clear(); }
}
