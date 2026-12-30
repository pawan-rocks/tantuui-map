import type { LatLng } from "@tantuui/maps/core";
export const HUBS: { id: string; name: string; position: LatLng }[] = [
  { id: "delhi", name: "Delhi Hub", position: [28.6139, 77.209] },
  { id: "mumbai", name: "Mumbai Hub", position: [19.076, 72.8777] },
  { id: "bengaluru", name: "Bengaluru Hub", position: [12.9716, 77.5946] },
];
export const PROVIDERS = ["osm"] as const;
