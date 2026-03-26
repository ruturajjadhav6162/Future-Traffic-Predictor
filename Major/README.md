# TomTom Traffic Map (Next.js + Leaflet + Tailwind)

This app shows TomTom traffic flow tiles and incidents on a Leaflet map using Next.js and Tailwind CSS.

## Getting Started

Install deps:

```bash
npm install
```

Create `.env.local` with:

```bash
NEXT_PUBLIC_TOMTOM_API_KEY=
```

Run:

```bash
npm run dev
```

Open http://localhost:3000.

You can also paste your key into the top input at runtime.

## APIs Used

- Traffic Flow Tiles: `https://api.tomtom.com/traffic/map/4/tile/flow/relative/{z}/{x}/{y}.png?key=...`
- Incidents: `https://api.tomtom.com/traffic/services/5/incidentDetails?bbox=...&fields={incidents:{type,geometry,properties}}&key=...`
- Base Tiles: `https://api.tomtom.com/map/1/tile/basic/main/{z}/{x}/{y}.png?key=...`





