import "@tantuui/maps/maps.css";
import "./shared.css";
import { createApp, defineComponent, h, ref, watch } from "vue";
import { TuiMapView, TuiMarker, TuiPopup, TuiTileLayer, useTuiMap } from "@tantuui/maps/vue";
import { mountAddons } from "./addons";
import { HUBS, PROVIDERS } from "./data";
import type { LatLng } from "@tantuui/maps/core";

/** Drawing, point layer and tracking, mounted when the map is ready and removed when it goes away */
const Addons = defineComponent(() => {
  const map = useTuiMap();
  watch(map, (m, _old, onCleanup) => { if (m) onCleanup(mountAddons(m)); }, { immediate: true });
  return () => null;
});

const App = defineComponent(() => {
  const provider = ref<string>("osm");
  const center = ref<LatLng>(HUBS[0]!.position);
  const delhi = ref<LatLng>(HUBS[0]!.position);
  const showMumbai = ref(true);
  const log = ref<string[]>([]);
  const say = (m: string) => { log.value = [`${new Date().toLocaleTimeString()} ${m}`, ...log.value].slice(0, 30); };
  return () => [
    h("aside", [
      h("select", { value: provider.value, onChange: (e: Event) => (provider.value = (e.target as HTMLSelectElement).value) }, PROVIDERS.map((p) => h("option", p))),
      h("button", { onClick: () => (center.value = HUBS[1]!.position) }, "Fly to Mumbai"),
      h("button", { onClick: () => (delhi.value = [28.7 + Math.random() / 5, 77.1 + Math.random() / 5]) }, "Move Delhi marker"),
      h("button", { onClick: () => (showMumbai.value = !showMumbai.value) }, `${showMumbai.value ? "Remove" : "Add"} Mumbai marker`),
      h("pre", { class: "log" }, log.value.join("\n")),
    ]),
    h("div", { class: "map" }, [
      h(TuiMapView, { center: center.value, zoom: 5, onClick: (e: any) => say(`click ${e.latlng.map((n: number) => n.toFixed(2))}`) }, { default: () => [
        h(TuiTileLayer, { provider: provider.value }),
        h(Addons),
        h(TuiMarker, { id: "delhi", position: delhi.value, onClick: () => say("marker delhi") }, { default: () => h(TuiPopup, null, { default: () => "Delhi Hub (Vue popup)" }) }),
        showMumbai.value ? h(TuiMarker, { id: "mumbai", position: HUBS[1]!.position }, { default: () => h(TuiPopup, null, { default: () => "Mumbai Hub" }) }) : null,
        h(TuiMarker, { id: "bengaluru", position: HUBS[2]!.position }, { default: () => h(TuiPopup, null, { default: () => "Bengaluru Hub" }) }),
      ] }),
    ]),
  ];
});
const main = document.getElementById("app")!.parentElement!;
main.replaceChildren();
createApp(App).mount(main);
