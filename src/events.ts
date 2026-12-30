import type { MapEventMap, MapEventType, Unsubscribe } from "./types.js";

type Listener<K extends MapEventType> = (event: MapEventMap[K]) => void;

/** Typed publish/subscribe. A throwing listener does not stop the others. */
export class EventBus {
  private listeners = new Map<MapEventType, Set<Listener<any>>>();

  on<K extends MapEventType>(type: K, listener: Listener<K>): Unsubscribe {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(listener);
    return () => void set.delete(listener);
  }

  emit<K extends MapEventType>(type: K, event: MapEventMap[K]): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener(event);
      } catch (error) {
        console.error(`[tantuui-maps] listener for "${type}" threw`, error);
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
