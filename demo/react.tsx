import "@tantuui/maps/maps.css";
import "./shared.css";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { TuiMapView, TuiMarker, TuiPopup, TuiTileLayer, useTuiMap } from "@tantuui/maps/react";
import { mountAddons } from "./addons";
import { HUBS, PROVIDERS } from "./data";
import type { LatLng } from "@tantuui/maps/core";

/** Drawing, point layer and tracking, mounted through the map controller that useTuiMap() returns */
function Addons() {
  const map = useTuiMap();
  useEffect(() => mountAddons(map), [map]);
  return null;
}

function App() {
  const [provider, setProvider] = useState<string>("osm");
  const [center, setCenter] = useState<LatLng>(HUBS[0]!.position);
  const [delhi, setDelhi] = useState<LatLng>(HUBS[0]!.position);
  const [showMumbai, setShowMumbai] = useState(true);
  const [log, setLog] = useState<string[]>([]);
  const say = (m: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${m}`, ...l].slice(0, 30));
  return (
    <>
      <aside>
        <select value={provider} onChange={(e) => setProvider(e.target.value)}>{PROVIDERS.map((p) => <option key={p}>{p}</option>)}</select>
        <button onClick={() => setCenter(HUBS[1]!.position)}>Fly to Mumbai</button>
        <button onClick={() => setDelhi([28.7 + Math.random() / 5, 77.1 + Math.random() / 5])}>Move Delhi marker</button>
        <button onClick={() => setShowMumbai((s) => !s)}>{showMumbai ? "Remove" : "Add"} Mumbai marker</button>
        <pre className="log">{log.join("\n")}</pre>
      </aside>
      <div className="map">
        <TuiMapView center={center} zoom={5} onClick={(e) => say(`click ${e.latlng.map((n) => n.toFixed(2))}`)}>
          <TuiTileLayer provider={provider} />
          <Addons />
          <TuiMarker id="delhi" position={delhi} onClick={() => say("marker delhi")}><TuiPopup><b>Delhi Hub</b> (React popup)</TuiPopup></TuiMarker>
          {showMumbai && <TuiMarker id="mumbai" position={HUBS[1]!.position}><TuiPopup>Mumbai Hub</TuiPopup></TuiMarker>}
          <TuiMarker id="bengaluru" position={HUBS[2]!.position}><TuiPopup>Bengaluru Hub</TuiPopup></TuiMarker>
        </TuiMapView>
      </div>
    </>
  );
}
const root = document.getElementById("app")!;
// The page already has <aside> and the map container; render React into a fragment host that spans both
const main = root.parentElement!;
main.replaceChildren();
createRoot(main).render(<StrictMode><App /></StrictMode>);
