'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap, LayersControl, Polyline, Tooltip } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
// Marker cluster wrapper
import MarkerClusterGroup from 'react-leaflet-cluster';

const DEFAULT_CENTER = [19.076, 72.8777]; // Mumbai
const DEFAULT_ZOOM = 11;

/* small helper to compute haversine distance (meters) */
const toRad = (d) => d * Math.PI / 180;
const haversine = (a, b) => {
  const [lat1, lon1] = a; const [lat2, lon2] = b;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const R = 6371000;
  const A = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2;
  return 2 * R * Math.atan2(Math.sqrt(A), Math.sqrt(1-A));
};

function RecenterOnSearch({ center }) {
  const map = useMap();
  useEffect(() => {
    if (center) {
      map.setView(center, DEFAULT_ZOOM);
    }
  }, [center, map]);
  return null;
}

export default function TrafficMap({ apiKey /* TomTom */, owmKey /* OpenWeatherMap */, routeRequest, vehicle }) {
  // --- existing state (kept unchanged) ---
  const [incidents, setIncidents] = useState([]);
  const [center, setCenter] = useState(DEFAULT_CENTER);
  const [loadingIncidents, setLoadingIncidents] = useState(false);
  const mapRef = useRef(null);
  const [routeCoords, setRouteCoords] = useState(null);
  const [routeMarkers, setRouteMarkers] = useState(null);
  const [routeSummary, setRouteSummary] = useState(null);
  const [routeError, setRouteError] = useState('');
  const [tollSegments, setTollSegments] = useState([]);
  const [altRoute, setAltRoute] = useState(null); // { coords, summary, tollSegments }
  const [bestRouteColor, setBestRouteColor] = useState('#34d399');
  const [trafficSegments, setTrafficSegments] = useState(null); // [{ coords:[[lat,lon]...], color }]
  // congestedPoints removed per request (no traffic markers)
  const [owmStatus, setOwmStatus] = useState('idle'); // idle | missing | loading | ready
  const [owmError, setOwmError] = useState('');

  // --- new states for weather/AQI ---
  const [weatherPoints, setWeatherPoints] = useState([]); // {lat,lon,weather,aqi,trafficLevel,source}
  const weatherCacheRef = useRef(new Map()); // cache keyed by 'lat:lon' (rounded)

  const flowTileUrl = useMemo(() => {
    if (!apiKey) return null;
    // TomTom Traffic Flow raster tiles
    return `https://api.tomtom.com/traffic/map/4/tile/flow/relative/{z}/{x}/{y}.png?key=${apiKey}`;
  }, [apiKey]);

  // ----------------------------- existing routing effect (unchanged) -----------------------------
  useEffect(() => {
    const run = async () => {
      if (!apiKey) return;
      if (!routeRequest?.id) return;
      const fromQ = routeRequest.fromText?.trim();
      const toQ = routeRequest.toText?.trim();
      if (!fromQ || !toQ) return;

      const search = async (q, forcedPos = null) => {
        if (forcedPos && Array.isArray(forcedPos) && forcedPos.length === 2) {
          return forcedPos; // [lat, lon] from suggestion
        }
        // Direct TomTom request (browser)
        const url = `https://api.tomtom.com/search/2/search/${encodeURIComponent(q)}.json?key=${apiKey}&limit=1&countrySet=IN&typeahead=true&idxSet=Geo`;
        const r = await fetch(url);
        if (!r.ok) {
          let details = '';
          try { details = await r.text(); } catch {}
          if (r.status === 401 || r.status === 403) throw new Error('TomTom Search unauthorized. Check API key and allowed domains.');
          if (r.status === 429) throw new Error('TomTom Search rate limited (429). Try again shortly.');
          throw new Error(`Search failed (${r.status}). ${details?.slice(0, 160)}`);
        }
        const j = await r.json();
        let p = j.results?.[0]?.position;
        // Fallback to geocode if no result
        if (!p) {
          const gUrl = `https://api.tomtom.com/search/2/geocode/${encodeURIComponent(q)}.json?key=${apiKey}&limit=1&countrySet=IN&idxSet=Geo`;
          const gr = await fetch(gUrl);
          if (!gr.ok) {
            let details = '';
            try { details = await gr.text(); } catch {}
            if (gr.status === 401 || gr.status === 403) throw new Error('TomTom Geocode unauthorized. Check API key and allowed domains.');
            if (gr.status === 429) throw new Error('TomTom Geocode rate limited (429). Try again shortly.');
            throw new Error(`Geocode failed (${gr.status}). ${details?.slice(0, 160)}`);
          }
          const gj = await gr.json();
          p = gj.results?.[0]?.position;
        }
        if (!p) throw new Error('No result for ' + q);
        return [p.lat, p.lon];
      };

      try {
        setRouteError('');
        const [fromLatLng, toLatLng] = await Promise.all([
          search(fromQ, routeRequest?.fromPos),
          search(toQ, routeRequest?.toPos),
        ]);

        // TomTom Routing expects lat,lon order in the URL path
        const fromLatLon = `${fromLatLng[0]},${fromLatLng[1]}`;
        const toLatLon = `${toLatLng[0]},${toLatLng[1]}`;
        // travelMode mapping
        const travelMode = vehicle?.type === 'motorcycle' ? 'motorcycle' : vehicle?.type === 'truck' ? 'truck' : 'car';
        const params = new URLSearchParams();
        params.set('key', apiKey);
        params.set('traffic', 'true');
        params.set('travelMode', travelMode);
        params.append('sectionType', 'traffic');
        params.append('sectionType', 'tollRoad');
        const buildParams = (avoidTolls) => {
          const p = new URLSearchParams(params.toString());
          // remove avoid/minimize if present
          p.delete('avoid');
          p.delete('minimize');
          if (avoidTolls) p.append('avoid', 'tollRoads');
          return p.toString();
        };
        const bestUrl = `https://api.tomtom.com/routing/1/calculateRoute/${fromLatLon}:${toLatLon}/json?${buildParams(false)}`;
        const noTollUrl = `https://api.tomtom.com/routing/1/calculateRoute/${fromLatLon}:${toLatLon}/json?${buildParams(true)}`;

        const [rr, rrAlt] = await Promise.all([fetch(bestUrl), fetch(noTollUrl)]);
        if (!rr.ok) {
          let detail = '';
          try {
            const body = await rr.text();
            detail = body?.slice(0, 200) || '';
          } catch {}
          throw new Error(`Route failed (${rr.status}). ${detail}`);
        }
        const [routeJson, routeJsonAlt] = await Promise.all([rr.json(), rrAlt.ok ? rrAlt.json() : Promise.resolve(null)]);
        const route = routeJson.routes?.[0];
        const points = route?.legs?.[0]?.points || [];
        const latLngs = points.map((p) => [p.latitude, p.longitude]);
        setRouteCoords(latLngs);
        setRouteMarkers({ from: fromLatLng, to: toLatLng });
        const summary = route?.summary;
        setRouteSummary(summary || null);
        // Choose color based on traffic delay ratio
        if (summary) {
          const noTraffic = summary.noTrafficTravelTimeInSeconds || 0;
          const withTraffic = summary.travelTimeInSeconds || 0;
          const delay = Math.max(withTraffic - noTraffic, summary.trafficDelayInSeconds || 0);
          const ratio = noTraffic > 0 ? delay / noTraffic : 0;
          let color = '#10b981'; // green
          if (ratio > 0.2) color = '#ef4444'; // red
          else if (ratio > 0.05) color = '#f59e0b'; // amber
          setBestRouteColor(color);
        } else {
          setBestRouteColor('#34d399');
        }
        // Extract toll sections
        const sections = route?.sections || [];
        const tollSections = sections.filter((s) => s.sectionType === 'tollRoad');
        setTollSegments(tollSections || []);

        // Alternative route (no tolls)
        if (routeJsonAlt?.routes?.[0]) {
          const alt = routeJsonAlt.routes[0];
          const aPoints = alt.legs?.[0]?.points || [];
          const aCoords = aPoints.map((p) => [p.latitude, p.longitude]);
          const aSections = alt.sections || [];
          const aToll = aSections.filter((s) => s.sectionType === 'tollRoad');
          setAltRoute({ coords: aCoords, summary: alt.summary, tollSegments: aToll });
        } else {
          setAltRoute(null);
        }

        // Fit bounds
        if (mapRef.current && latLngs.length) {
          const b = L.latLngBounds(latLngs);
          mapRef.current.fitBounds(b, { padding: [40, 40] });
        }

        // Colorize best route by live traffic
        try {
          const segs = await buildTrafficColoredSegments(latLngs, apiKey);
          setTrafficSegments(segs);
        } catch (e) {
          console.warn('Traffic coloring failed', e);
          setTrafficSegments(null);
        }
      } catch (e) {
        console.error(e);
        setRouteCoords(null);
        setRouteMarkers(null);
        setRouteSummary(null);
        setRouteError(e?.message || 'Failed to build route');
        setTrafficSegments(null);
      }
    };
    run();
  }, [routeRequest, apiKey, vehicle]);

  // ----------------------------- existing incidents fetching (unchanged) -----------------------------
  useEffect(() => {
    if (!apiKey) return;

    const fetchIncidents = async () => {
      if (!mapRef.current) return;
      const map = mapRef.current;
      const bounds = map.getBounds();
      const topLeft = bounds.getNorthWest();
      const btmRight = bounds.getSouthEast();
      const bbox = `${topLeft.lat},${topLeft.lng},${btmRight.lat},${btmRight.lng}`;

      setLoadingIncidents(true);
      try {
        // TomTom Traffic Incidents API: bounding box mode
        const url = `https://api.tomtom.com/traffic/services/5/incidentDetails?bbox=${bbox}&fields={incidents:{type,geometry,properties}}&key=${apiKey}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error('Failed to fetch incidents');
        const data = await res.json();
        const features = data?.incidents || [];
        const points = features
          .map((f) => {
            const coords = f?.geometry?.coordinates;
            if (Array.isArray(coords) && coords.length) {
              // Point or first point if LineString
              const first = Array.isArray(coords[0]) ? coords[0] : coords;
              const [lon, lat] = first;
              return {
                id: f?.properties?.id || `${lat},${lon}`,
                lat,
                lon,
                type: f?.properties?.iconCategory || f?.type,
                desc: f?.properties?.description || 'Incident',
                delay: f?.properties?.delay || null,
              };
            }
            return null;
          })
          .filter(Boolean);
        setIncidents(points);
      } catch (e) {
        console.error(e);
        setIncidents([]);
      } finally {
        setLoadingIncidents(false);
      }
    };

    // first load and also on map moveend
    const map = mapRef.current;
    if (map) {
      fetchIncidents();
      map.on('moveend', fetchIncidents);
      return () => map.off('moveend', fetchIncidents);
    }
  }, [apiKey]);

  // Leaflet default icon fix for Next bundling (unchanged)
  useEffect(() => {
    delete L.Icon.Default.prototype._getIconUrl;
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    });
  }, []);

  // ----------------------------- NEW: compute sample points and congested midpoints, fetch weather & AQI -----------------------------
  useEffect(() => {
    const effectiveOwmKey = owmKey || process.env.NEXT_PUBLIC_OWM_API_KEY || '';
    setOwmError('');
    // runs whenever routeCoords or trafficSegments change
    if (!routeCoords || routeCoords.length < 2) {
      setWeatherPoints([]);
      if (!effectiveOwmKey) setOwmStatus('missing');
      return;
    }
    // gather candidate points:
    // 1) every ~25 km along route, 2) midpoints of red/orange segments from trafficSegments
    (async () => {
      const candidates = [];

      // --- 1) sampling every ~25 km (~25000 m)
      const targetMeters = 25000;
      let acc = 0;
      candidates.push(routeCoords[0]);
      for (let i = 1; i < routeCoords.length; i++) {
        const d = haversine(routeCoords[i-1], routeCoords[i]);
        acc += d;
        if (acc >= targetMeters) {
          candidates.push(routeCoords[i]);
          acc = 0;
        }
      }
      // ensure end included
      const last = routeCoords[routeCoords.length-1];
      const first = candidates[0];
      if (last && (last[0] !== first[0] || last[1] !== first[1])) candidates.push(last);

      // --- 2) congested segments midpoints (red / orange / yellow)
      if (trafficSegments && Array.isArray(trafficSegments)) {
        trafficSegments.forEach((seg) => {
          if (!seg || !seg.color || !seg.coords || seg.coords.length < 2) return;
          const col = seg.color.toLowerCase();
          // treat red/orange/yellow as congested (colors used by buildTrafficColoredSegments)
          if (
            col.includes('ef4444') || // red
            col.includes('f97316') || // orange
            col.includes('f59e0b') || // amber
            col.includes('facc15') || // yellow
            col.includes('red') || col.includes('orange') || col.includes('yellow')
          ) {
            // compute midpoint index
            const midIdx = Math.floor(seg.coords.length / 2);
            const midpoint = seg.coords[midIdx];
            if (midpoint) candidates.push(midpoint);
          }
        });
      }

      // deduplicate close points
      const uniq = [];
      const seen = new Set();
      const roundKey = (pt) => `${pt[0].toFixed(4)}:${pt[1].toFixed(4)}`; // ~11m precision
      for (const c of candidates) {
        const k = roundKey(c);
        if (!seen.has(k)) {
          seen.add(k);
          uniq.push(c);
        }
      }

      // trim if too many (keep UI responsive)
      const maxPoints = 18;
      const selected = uniq.length > maxPoints ? uniq.slice(0, maxPoints) : uniq;

      // helper with timeout
      const fetchWithTimeout = async (url, ms = 6000) => {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort('timeout'), ms);
        try {
          const res = await fetch(url, { signal: ctrl.signal });
          return res;
        } finally {
          clearTimeout(t);
        }
      };

      // Proceed even if OWM key is missing (we can still fetch Satellite Cloud)
      if (!effectiveOwmKey) setOwmStatus('missing'); else setOwmStatus('loading');
      // fetch weather + AQI with limited concurrency
      const results = new Array(selected.length);
      const concurrency = 5;
      let idx = 0;
      const satBase = process.env.NEXT_PUBLIC_SAT_CLOUD_URL || '';
      const hasSat = !!satBase;
      const worker = async () => {
        while (idx < selected.length) {
          const myIdx = idx++;
          const [lat, lon] = selected[myIdx];
          const cacheKey = `${lat.toFixed(3)}:${lon.toFixed(3)}`;
          if (weatherCacheRef.current.has(cacheKey)) {
            results[myIdx] = weatherCacheRef.current.get(cacheKey);
            continue;
          }
          try {
            let weather = null;
            let aqi = null;
            let satCloud = null;
            if (effectiveOwmKey) {
              const wUrl = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${effectiveOwmKey}&units=metric`;
              const aUrl = `https://api.openweathermap.org/data/2.5/air_pollution?lat=${lat}&lon=${lon}&appid=${effectiveOwmKey}`;
              const [wr, ar] = await Promise.all([
                fetchWithTimeout(wUrl),
                fetchWithTimeout(aUrl)
              ]);
              if (wr.ok) weather = await wr.json();
              if (ar.ok) aqi = await ar.json();
            }
            // optional satellite cloud fetch from user-provided service
            if (hasSat) {
              try {
                const sUrl = `${satBase}${satBase.includes('?') ? '&' : '?'}lat=${lat}&lon=${lon}`;
                const sr = await fetchWithTimeout(sUrl, 8000);
                if (sr.ok) {
                  const sj = await sr.json();
                  // support {cloud: 30.5} or {cloud_fraction: 0.305}
                  if (typeof sj.cloud === 'number') satCloud = sj.cloud;
                  else if (typeof sj.cloud_fraction === 'number') satCloud = Number((sj.cloud_fraction * 100).toFixed(1));
                  else satCloud = 0;
                } else {
                  satCloud = 0;
                }
              } catch {
                satCloud = 0;
              }
            }
            const entry = { lat, lon, weather, aqi, satCloud, source: effectiveOwmKey ? 'openweathermap' : 'none' };
            weatherCacheRef.current.set(cacheKey, entry);
            results[myIdx] = entry;
          } catch (e) {
            results[myIdx] = { lat, lon, weather: null, aqi: null, satCloud: null, source: 'error' };
            if (effectiveOwmKey) setOwmError('Failed to fetch from OpenWeather (check key or rate limit)');
          }
        }
      };
      await Promise.all(new Array(concurrency).fill(0).map(() => worker()));

      // attach trafficLevel info if point close to a congested seg
      const attachTraffic = results.map(r => {
        let trafficLevel = 'normal';
        if (trafficSegments) {
          for (const seg of trafficSegments) {
            // compute min distance from point to seg coordinates
            let minD = Infinity;
            for (const c of seg.coords) {
              const d = haversine([r.lat, r.lon], c);
              if (d < minD) minD = d;
            }
            if (minD <= 300) { // within 300m => likely on that segment
              const col = (seg.color || '').toLowerCase();
              if (col.includes('ef4444') || col.includes('f59e0b') || col.includes('f97316') || col.includes('red') || col.includes('orange')) {
                trafficLevel = 'heavy';
                break;
              } else if (col.includes('facc15') || col.includes('yellow')) {
                trafficLevel = 'moderate';
              }
            }
          }
        }
        return { ...r, trafficLevel };
      });

      setWeatherPoints(attachTraffic);
      setOwmStatus('ready');
    })();

  }, [routeCoords, trafficSegments, owmKey]);

  // congested points computation removed

  // ----------------------------- Render -----------------------------
  return (
    <div className="w-full h-full">
      {!apiKey && (
        <div className="absolute z-[1000] top-16 left-1/2 -translate-x-1/2 bg-yellow-500/10 border border-yellow-500 text-yellow-200 px-3 py-2 rounded text-sm">
          Enter your TomTom API key to load traffic layers
        </div>
      )}
      <MapContainer
        center={center}
        zoom={DEFAULT_ZOOM}
        scrollWheelZoom
        className="w-full h-full"
        whenCreated={(map) => (mapRef.current = map)}
      >
        {owmStatus === 'missing' && (
          <div className="absolute z-[1000] top-16 right-4 bg-yellow-500/10 border border-yellow-500 text-yellow-200 px-3 py-2 rounded text-sm">
            Set NEXT_PUBLIC_OWM_API_KEY to show weather/AQI markers
          </div>
        )}
        {owmError && (
          <div className="absolute z-[1000] top-28 right-4 bg-red-500/10 border border-red-500 text-red-200 px-3 py-2 rounded text-sm">
            {owmError}
          </div>
        )}
        {/* Show route errors visibly */}
        {routeError && (
          <div className="absolute z-[1000] top-4 left-1/2 -translate-x-1/2 bg-red-500/10 border border-red-500 text-red-200 px-3 py-2 rounded text-sm">
            {routeError}
          </div>
        )}
        {/* Base map: TomTom raster tiles (vector requires TomTom SDK) */}
        <TileLayer
          attribution='&copy; <a href="https://www.tomtom.com/">TomTom</a> contributors'
          url={apiKey ? `https://api.tomtom.com/map/1/tile/basic/main/{z}/{x}/{y}.png?key=${apiKey}` : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'}
        />

        {/* Only show traffic flow if no active route; for route focus, hide other traffic */}
        {!routeCoords && (
          <LayersControl position="topright">
            <LayersControl.Overlay checked name="Traffic flow">
              {flowTileUrl ? (
                <TileLayer
                  url={flowTileUrl}
                  opacity={0.8}
                  attribution='Traffic Flow © TomTom'
                />
              ) : null}
            </LayersControl.Overlay>
          </LayersControl>
        )}

        {/* Traffic incident markers removed per request */}

        {/* Route rendering (existing) */}
        {routeCoords && routeCoords.length > 0 && (
          <>
            {trafficSegments && trafficSegments.length > 0 ? (
              trafficSegments.map((seg, i) => (
                <Polyline key={`traf-${i}`} positions={seg.coords} pathOptions={{ color: seg.color, weight: 7, opacity: 0.95 }} />
              ))
            ) : (
              <Polyline positions={routeCoords} pathOptions={{ color: bestRouteColor, weight: 6, opacity: 0.95 }}>
              {routeSummary && (
                <Tooltip sticky direction="top">
                  <div className="space-y-0.5">
                    <div className="font-semibold">Best route</div>
                    <div>{(routeSummary.lengthInMeters/1000).toFixed(1)} km · {Math.round(routeSummary.travelTimeInSeconds/60)} min</div>
                    {routeSummary.noTrafficTravelTimeInSeconds ? (
                      <div className="opacity-80 text-xs">
                        Traffic delay: {Math.max(routeSummary.travelTimeInSeconds - routeSummary.noTrafficTravelTimeInSeconds, routeSummary.trafficDelayInSeconds || 0)}s
                      </div>
                    ) : null}
                  </div>
                </Tooltip>
              )}
              </Polyline>
            )}
            {/* tolls and markers (unchanged) */}
            {tollSegments && tollSegments.map((s, i) => {
              const indices = s?.pointsRange;
              if (!indices || indices.length !== 2) return null;
              const [fromIdx, toIdx] = indices;
              const seg = routeCoords.slice(fromIdx, toIdx + 1);
              if (seg.length < 2) return null;
              return <Polyline key={`toll-${i}`} positions={seg} pathOptions={{ color: '#fbbf24', weight: 6, opacity: 0.9 }} />;
            })}
            {routeMarkers?.from && (
              <Marker position={routeMarkers.from}>
                <Popup>Start</Popup>
              </Marker>
            )}
            {routeMarkers?.to && (
              <Marker position={routeMarkers.to}>
                <Popup>Destination</Popup>
              </Marker>
            )}
          </>
        )}

        {/* altRoute (unchanged) */}
        {altRoute && altRoute.coords && altRoute.coords.length > 0 && (
          <>
            <Polyline positions={altRoute.coords} pathOptions={{ color: '#60a5fa', dashArray: '8 8', weight: 5, opacity: 0.85 }}>
              {altRoute.summary && (
                <Tooltip sticky direction="top">
                  <div className="space-y-0.5">
                    <div className="font-semibold">No tolls</div>
                    <div>{(altRoute.summary.lengthInMeters/1000).toFixed(1)} km · {Math.round(altRoute.summary.travelTimeInSeconds/60)} min</div>
                  </div>
                </Tooltip>
              )}
            </Polyline>
            {altRoute.tollSegments && altRoute.tollSegments.map((s, i) => {
              const indices = s?.pointsRange;
              if (!indices || indices.length !== 2) return null;
              const [fromIdx, toIdx] = indices;
              const seg = altRoute.coords.slice(fromIdx, toIdx + 1);
              if (seg.length < 2) return null;
              return <Polyline key={`alt-toll-${i}`} positions={seg} pathOptions={{ color: '#f59e0b', weight: 6, opacity: 0.9 }} />;
            })}
          </>
        )}

        {/* Weather & AQI Markers - show all points even when zoomed out (no clustering) */}
        {weatherPoints && weatherPoints.length > 0 && (
          <>
            {weatherPoints.map((wp, idx) => {
              // derive display values
              const w = wp.weather;
              const a = wp.aqi;
              const temp = w?.main?.temp ?? null;
              const humidity = w?.main?.humidity ?? null;
              const wind = w?.wind?.speed ?? null;
              const desc = w?.weather?.[0]?.description ?? 'N/A';
              const rainMm = (w?.rain?.['1h'] ?? w?.rain?.['3h'] ?? 0) || 0;
              const isRaining = rainMm > 0 || (w?.weather?.[0]?.main || '').toLowerCase().includes('rain');
              const satCloud = wp.satCloud != null ? wp.satCloud : 0;
              // OWM AQI is at aqi.list[0].main.aqi (1..5)
              const aqiVal = a?.list?.[0]?.main?.aqi ?? null;
              const components = a?.list?.[0]?.components ?? {};

              // choose marker color based on trafficLevel and AQI
              let fillColor = '#16a34a';
              if (wp.trafficLevel === 'heavy') fillColor = '#ef4444';
              else if (wp.trafficLevel === 'moderate') fillColor = '#f59e0b';

              // AQI influence
              if (aqiVal >= 4) fillColor = '#7f1d1d';
              else if (aqiVal === 3) fillColor = '#f97316';

              // always use a simple colored point (no cloud image)
              const markerIcon = L.divIcon({
                html: `<div style="
                  width:16px;height:16px;border-radius:10px;
                  background:${fillColor};border:2px solid white;box-shadow:0 0 0 1px rgba(0,0,0,0.25)">
                  </div>`,
                className: '',
                iconSize: [16,16],
              });

              // build popup HTML
              const popupHtml = `
                <div style="font-size:13px;line-height:1.25">
                  <div style="font-weight:600">${wp.trafficLevel === 'heavy' ? '🚨 Heavy Traffic' : (wp.trafficLevel === 'moderate' ? '⚠️ Moderate Traffic' : 'Traffic') }</div>
                  <div style="margin-top:6px"><b>Weather:</b> ${desc}</div>
                  <div>🌡️ Temp: ${temp !== null ? temp.toFixed(1)+'°C' : 'N/A'}</div>
                  <div>💧 Humidity: ${humidity ?? 'N/A'}%</div>
                  <div>💨 Wind: ${wind ?? 'N/A'} m/s</div>
                  <div>☁️ Clouds (API): ${w?.clouds?.all ?? 'N/A'}%</div>
                  <div>🛰️ Satellite Cloud: ${satCloud}%</div>
                  <div>🌧️ Rain: ${rainMm ? rainMm.toFixed(1) : '0'} mm</div>
                  <div>☂️ Currently Raining: ${isRaining ? 'Yes' : 'No'}</div>
                  <div style="margin-top:6px"><b>AQI:</b> ${aqiVal ?? 'N/A'} ${aqiVal ? '(' + (aqiVal === 1 ? 'Good' : aqiVal === 2 ? 'Fair' : aqiVal === 3 ? 'Moderate' : aqiVal === 4 ? 'Poor' : 'Very Poor') + ')' : ''}</div>
                  <div style="margin-top:4px">
                    <div><b>Air Pollution Components (µg/m³):</b></div>
                    <div>PM2.5: ${components.pm2_5 ?? 'N/A'}</div>
                    <div>PM10: ${components.pm10 ?? 'N/A'}</div>
                    <div>NO₂: ${components.no2 ?? 'N/A'}</div>
                    <div>CO: ${components.co ?? 'N/A'}</div>
                    <div>SO₂: ${components.so2 ?? 'N/A'}</div>
                    <div>O₃: ${components.o3 ?? 'N/A'}</div>
                  </div>
                  
                </div>
              `;

              return (
                <Marker key={`wp-${idx}`} position={[wp.lat, wp.lon]} icon={markerIcon}>
                  <Popup>
                    <div dangerouslySetInnerHTML={{ __html: popupHtml }} />
                  </Popup>
                </Marker>
              );
            })}
          </>
        )}

        {/* Congested midpoint markers removed per request */}

        <RecenterOnSearch center={center} />
      </MapContainer>

      <div className="absolute bottom-4 left-4 z-[1000] bg-gray-900/80 text-gray-100 px-3 py-2 rounded shadow border border-gray-700 space-y-1 max-w-md">
        <div className="text-xs">Incidents: {loadingIncidents ? 'Loading…' : incidents.length}</div>
        {routeSummary && (
          <div className="text-xs">
            <div>Distance: {(routeSummary.lengthInMeters / 1000).toFixed(1)} km</div>
            <div>Duration: {Math.round(routeSummary.travelTimeInSeconds / 60)} min</div>
            {tollSegments && tollSegments.length > 0 && (
              <div>Toll segments: {tollSegments.length}</div>
            )}
            {vehicle?.fuelType !== 'ev' && vehicle?.efficiencyKmPerL > 0 && vehicle?.fuelPricePerL >= 0 && (
              (() => {
                const km = routeSummary.lengthInMeters / 1000;
                const liters = km / vehicle.efficiencyKmPerL;
                const cost = liters * vehicle.fuelPricePerL;
                return <div>Fuel cost: ₹{cost.toFixed(2)}</div>;
              })()
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Build traffic-colored segments for a route using TomTom Flow Segment Data API
async function buildTrafficColoredSegments(latLngs, apiKey) {
  if (!apiKey || !latLngs || latLngs.length < 2) return null;
  // sample approximately every 2 km to reduce requests
  const samples = [];
  const toRad = (d) => d * Math.PI / 180;
  const R = 6371000;
  const distBetween = (a, b) => {
    const [lat1, lon1] = a; const [lat2, lon2] = b;
    const dLat = toRad(lat2-lat1), dLon = toRad(lon2-lon1);
    const A = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2;
    return 2 * R * Math.atan2(Math.sqrt(A), Math.sqrt(1-A));
  };
  let acc = 0;
  samples.push(latLngs[0]);
  for (let i = 1; i < latLngs.length; i++) {
    const d = distBetween(latLngs[i-1], latLngs[i]);
    acc += d;
    if (acc >= 2000) { // ~2km
      samples.push(latLngs[i]);
      acc = 0;
    }
  }
  samples.push(latLngs[latLngs.length-1]);

  // Use all samples to ensure full path coverage on large routes
  const capped = samples;

  // query flow for each sample point
  const colorFor = (frc, currentSpeed, freeFlowSpeed) => {
    // ratio of current to free flow
    const ratio = freeFlowSpeed > 0 ? currentSpeed / freeFlowSpeed : 1;
    if (ratio >= 0.9) return '#16a34a'; // Green
    if (ratio >= 0.7) return '#facc15'; // Yellow
    if (ratio >= 0.5) return '#f97316'; // Orange
    if (ratio >= 0.25) return '#ef4444'; // Red
    return '#7f1d1d'; // Dark Red
  };

  const fetchWithTimeout = async (url, ms = 6000) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort('timeout'), ms);
    try {
      return await fetch(url, { signal: ctrl.signal });
    } finally {
      clearTimeout(t);
    }
  };

  const responses = new Array(capped.length);
  const concurrency = 6;
  let idx = 0;
  const worker = async () => {
    while (idx < capped.length) {
      const myIdx = idx++;
      const [lat, lon] = capped[myIdx];
      const url = `https://api.tomtom.com/traffic/services/4/flowSegmentData/relative0/10/json?key=${apiKey}&point=${lat},${lon}`;
      try {
        const r = await fetchWithTimeout(url);
        if (r.ok) {
          const j = await r.json();
          responses[myIdx] = j;
        } else {
          responses[myIdx] = null;
        }
      } catch {
        responses[myIdx] = null;
      }
    }
  };
  await Promise.all(new Array(concurrency).fill(0).map(() => worker()));

  const segs = [];
  let lastColor = null;
  for (let i = 0; i < capped.length; i++) {
    const j = responses[i];
    let c = '#16a34a';
    if (j?.flowSegmentData) {
      c = colorFor(j.flowSegmentData.frc, j.flowSegmentData.currentSpeed, j.flowSegmentData.freeFlowSpeed);
    }
    if (i > 0) {
      const segCoords = latLngsSegmentBetween(latLngs, capped[i-1], capped[i]);
      if (lastColor === c && segs.length > 0) {
        segs[segs.length-1].coords = segs[segs.length-1].coords.concat(segCoords.slice(1));
      } else {
        segs.push({ coords: segCoords, color: c });
      }
      lastColor = c;
    }
  }
  return segs;
}

function latLngsSegmentBetween(latLngs, start, end) {
  // extract the subarray between nearest indices of start and end
  let si = 0, ei = latLngs.length - 1;
  const idxOf = (pt) => {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < latLngs.length; i++) {
      const d = Math.abs(latLngs[i][0]-pt[0]) + Math.abs(latLngs[i][1]-pt[1]);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };
  si = idxOf(start);
  ei = idxOf(end);
  if (si > ei) [si, ei] = [ei, si];
  return latLngs.slice(si, ei+1);
}
