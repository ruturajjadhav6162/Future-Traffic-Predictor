'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../components/AuthContext';
import AuthGate from '../components/AuthGate';

const TrafficMap = dynamic(() => import('../components/TrafficMap'), { ssr: false });

export default function HomePage() {
  const { user, logout } = useAuth();
  const [apiKey, setApiKey] = useState(process.env.NEXT_PUBLIC_TOMTOM_API_KEY || '');
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const [routeRequestId, setRouteRequestId] = useState(0);
  const [vehicleType, setVehicleType] = useState('car');
  const [fuelType, setFuelType] = useState('petrol');
  const [efficiencyKmPerL, setEfficiencyKmPerL] = useState(15);
  const [fuelPricePerL, setFuelPricePerL] = useState(100);
  const [fromSuggestions, setFromSuggestions] = useState([]);
  const [toSuggestions, setToSuggestions] = useState([]);
  const [showFromSug, setShowFromSug] = useState(false);
  const [showToSug, setShowToSug] = useState(false);
  const [fromPos, setFromPos] = useState(null); // [lat, lon]
  const [toPos, setToPos] = useState(null); // [lat, lon]
  const fromTimer = useRef(null);
  const toTimer = useRef(null);

  // wire up autocomplete effects
  useAutocompleteEffects({
    apiKey,
    fromText,
    toText,
    setFromSuggestions,
    setToSuggestions,
    fromTimer,
    toTimer,
  });

  return (
    <AuthGate>
    <main className="flex flex-col h-screen">
      <header className="p-4 border-b border-gray-800 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold">TomTom Traffic Map</h1>
          <span className="text-xs text-gray-400">Signed in as {user?.email}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <input
              type="text"
              placeholder="From"
              className="px-3 py-2 rounded bg-gray-900 border border-gray-700 text-sm w-56"
              value={fromText}
              onChange={(e) => {
                setFromText(e.target.value);
                setFromPos(null);
                setShowFromSug(true);
              }}
              onFocus={() => setShowFromSug(true)}
              onBlur={() => setTimeout(() => setShowFromSug(false), 150)}
            />
            {showFromSug && fromSuggestions.length > 0 && (
              <ul className="absolute z-[1100] mt-1 w-full max-h-64 overflow-auto bg-gray-900 border border-gray-700 rounded shadow">
                {fromSuggestions.map((s) => (
                  <li
                    key={s.id}
                    className="px-3 py-2 text-sm hover:bg-gray-800 cursor-pointer"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setFromText(s.label);
                      setFromPos([s.position.lat, s.position.lon]);
                      setShowFromSug(false);
                    }}
                  >
                    {s.label}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="relative">
            <input
              type="text"
              placeholder="To"
              className="px-3 py-2 rounded bg-gray-900 border border-gray-700 text-sm w-56"
              value={toText}
              onChange={(e) => {
                setToText(e.target.value);
                setToPos(null);
                setShowToSug(true);
              }}
              onFocus={() => setShowToSug(true)}
              onBlur={() => setTimeout(() => setShowToSug(false), 150)}
            />
            {showToSug && toSuggestions.length > 0 && (
              <ul className="absolute z-[1100] mt-1 w-full max-h-64 overflow-auto bg-gray-900 border border-gray-700 rounded shadow">
                {toSuggestions.map((s) => (
                  <li
                    key={s.id}
                    className="px-3 py-2 text-sm hover:bg-gray-800 cursor-pointer"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setToText(s.label);
                      setToPos([s.position.lat, s.position.lon]);
                      setShowToSug(false);
                    }}
                  >
                    {s.label}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button
            className="px-3 py-2 rounded bg-blue-600 hover:bg-blue-500 border border-blue-400 text-sm disabled:opacity-50"
            disabled={!fromText || !toText || !apiKey}
            title={!apiKey ? 'Enter a valid TomTom API key' : 'Build route'}
            onClick={() => setRouteRequestId((id) => id + 1)}
          >
            Show Route
          </button>
          <select
            className="px-2 py-2 rounded bg-gray-900 border border-gray-700 text-sm"
            value={vehicleType}
            onChange={(e) => setVehicleType(e.target.value)}
            title="Vehicle type"
          >
            <option value="car">Car</option>
            <option value="motorcycle">Motorcycle</option>
            <option value="truck">Truck</option>
            <option value="bus">Bus</option>
            <option value="van">Van</option>
          </select>
          <select
            className="px-2 py-2 rounded bg-gray-900 border border-gray-700 text-sm"
            value={fuelType}
            onChange={(e) => setFuelType(e.target.value)}
            title="Fuel type"
          >
            <option value="petrol">Petrol</option>
            <option value="diesel">Diesel</option>
            <option value="cng">CNG</option>
            <option value="ev">EV</option>
          </select>
          <input
            type="number"
            step="0.1"
            min="1"
            placeholder="km/L"
            className="px-3 py-2 rounded bg-gray-900 border border-gray-700 text-sm w-24"
            value={efficiencyKmPerL}
            onChange={(e) => setEfficiencyKmPerL(Number(e.target.value))}
            title="Efficiency (km/L)"
          />
          <input
            type="number"
            step="0.1"
            min="0"
            placeholder="₹/L"
            className="px-3 py-2 rounded bg-gray-900 border border-gray-700 text-sm w-24"
            value={fuelPricePerL}
            onChange={(e) => setFuelPricePerL(Number(e.target.value))}
            title="Fuel price (per L)"
          />
          <input
            type="password"
            placeholder="Enter TomTom API Key"
            className="px-3 py-2 rounded bg-gray-900 border border-gray-700 text-sm w-80"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
          <button className="px-3 py-2 rounded bg-gray-800 hover:bg-gray-700 border border-gray-600 text-sm" onClick={logout}>Logout</button>
        </div>
      </header>
      <section className="flex-1">
        <TrafficMap
          apiKey={apiKey}
          routeRequest={{ id: routeRequestId, fromText, toText, fromPos, toPos }}
          vehicle={{ type: vehicleType, fuelType, efficiencyKmPerL, fuelPricePerL }}
        />
      </section>
    </main>
    </AuthGate>
  );
}

// Fetch suggestions when text changes (debounced)
function useAutocompleteEffects({ apiKey, fromText, toText, setFromSuggestions, setToSuggestions, fromTimer, toTimer }) {
  useEffect(() => {
    if (!apiKey) return;
    if (fromTimer.current) clearTimeout(fromTimer.current);
    if (!fromText || fromText.length < 1) {
      setFromSuggestions([]);
      return;
    }
    fromTimer.current = setTimeout(async () => {
      try {
        const url = `https://api.tomtom.com/search/2/search/${encodeURIComponent(fromText)}.json?key=${apiKey}&limit=5&countrySet=IN&typeahead=true&idxSet=Geo`;
        const r = await fetch(url);
        if (!r.ok) return;
        const j = await r.json();
        const list = (j.results || []).map((res, idx) => ({
          id: res.id || `${res.position?.lat},${res.position?.lon}-${idx}`,
          label: formatLabel(res),
          position: res.position,
        }));
        setFromSuggestions(list);
      } catch {
        setFromSuggestions([]);
      }
    }, 250);
    // cleanup
    return () => {
      if (fromTimer.current) clearTimeout(fromTimer.current);
    };
  }, [apiKey, fromText, setFromSuggestions]);

  useEffect(() => {
    if (!apiKey) return;
    if (toTimer.current) clearTimeout(toTimer.current);
    if (!toText || toText.length < 1) {
      setToSuggestions([]);
      return;
    }
    toTimer.current = setTimeout(async () => {
      try {
        const url = `https://api.tomtom.com/search/2/search/${encodeURIComponent(toText)}.json?key=${apiKey}&limit=5&countrySet=IN&typeahead=true&idxSet=Geo`;
        const r = await fetch(url);
        if (!r.ok) return;
        const j = await r.json();
        const list = (j.results || []).map((res, idx) => ({
          id: res.id || `${res.position?.lat},${res.position?.lon}-${idx}`,
          label: formatLabel(res),
          position: res.position,
        }));
        setToSuggestions(list);
      } catch {
        setToSuggestions([]);
      }
    }, 250);
    return () => {
      if (toTimer.current) clearTimeout(toTimer.current);
    };
  }, [apiKey, toText, setToSuggestions]);
}

function formatLabel(res) {
  const parts = [];
  if (res.address?.municipality) parts.push(res.address.municipality);
  if (res.address?.countrySubdivisionName || res.address?.countrySubdivision) parts.push(res.address.countrySubdivisionName || res.address.countrySubdivision);
  if (res.address?.country) parts.push(res.address.country);
  const label = parts.join(', ');
  return label || res.address?.freeformAddress || res.entityType || 'Place';
}

// Invoke the hooks at module usage
// This adaptor allows us to keep page component clean
useAutocompleteEffects;


