# fused_route_weather.py
import ee
import requests
import folium
import datetime
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from typing import Optional

# -----------------------------
# Step 1: Initialize GEE
# -----------------------------
ee.Initialize(project="weather-472809")  # authenticate before running

# -----------------------------
# Step 2: Define Route
# -----------------------------
start = (19.389168, 72.824590)  # Vasai Shelter
# end = (36.7783, 119.4179)        # Navi Mumbai
end = (19.3429, 72.8235)

def generate_route_points(start, end, n_points=15):
    lat_diff = (end[0] - start[0]) / (n_points - 1)
    lon_diff = (end[1] - start[1]) / (n_points - 1)
    return [(start[0] + i*lat_diff, start[1] + i*lon_diff) for i in range(n_points)]

# NOTE: avoid heavy computations at import when serving API; compute under __main__
route_points = []

API_KEY = "85e6b1d62f600f61e9c87c5fddad89e0"  
def get_api_weather(lat, lon):
    url = f"http://api.openweathermap.org/data/2.5/weather?lat={lat}&lon={lon}&appid={API_KEY}&units=metric"
    response = requests.get(url)
    if response.status_code == 200:
        data = response.json()
        return {
            "temp": data['main']['temp'],
            "humidity": data['main']['humidity'],
            "weather": data['weather'][0]['main'],
            "description": data['weather'][0]['description'],
            "cloud_api": data['clouds']['all'],  # % from API
            "rain_prob": data.get('rain', {}).get('1h', 0),  # mm in last hour
            "currently_raining": data.get('rain', {}).get('1h', 0) > 0
        }
    else:
        return None

api_weather = []

def get_cloud_coverage(lat, lon):
    aoi = ee.Geometry.Point([lon, lat])
    today = datetime.date.today()
    yesterday = today - datetime.timedelta(days=1)

    collection = (ee.ImageCollection("COPERNICUS/S5P/NRTI/L3_CLOUD")
                  .filterBounds(aoi)
                  .filterDate(str(yesterday), str(today)))

    latest = collection.sort("system:time_start", False).first()
    if latest:
        cloud = latest.select('cloud_fraction')
        stats = cloud.reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=aoi.buffer(5000),  # 5 km buffer
            scale=1000,
            maxPixels=1e9
        ).getInfo()
        if stats and "cloud_fraction" in stats and stats["cloud_fraction"] is not None:
            return round(stats["cloud_fraction"] * 100, 1)
    return 0  # return 0% if no data

satellite_clouds = []

# -----------------------------
# FastAPI app for satellite cloud service
# -----------------------------
app = FastAPI(title="Satellite Cloud API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/cloud")
def cloud(lat: float = Query(...), lon: float = Query(...)):
    try:
        value = get_cloud_coverage(lat, lon)
        print(value)
        return {"cloud": value}
    except Exception as e:
        print(str(e))
        return {"error": str(e)}

# -----------------------------
# Step 5: Fuse API + Satellite
# -----------------------------
def fuse_weather(api_w, cloud_val, cloud_threshold=40):
    if not api_w:
        return None

    # Satellite clouds > threshold overrides weather to "Cloudy (Satellite)"
    if cloud_val is not None and cloud_val > cloud_threshold:
        condition = "Cloudy (Satellite)"
    else:
        condition = api_w['weather']

    return {
        "temp": api_w['temp'],
        "humidity": api_w['humidity'],
        "description": condition,
        "rain_prob": api_w.get('rain_prob', 0),
        "currently_raining": api_w.get('currently_raining', False),
        "cloud_api": api_w['cloud_api'],
        "cloud_sat": f"{cloud_val}%"  # % from satellite
    }

fused_weather = []

# -----------------------------
# Step 6: Visualize Route Weather
# -----------------------------
route_map = None

def get_color(desc):
    desc = desc.lower()
    if "rain" in desc or "storm" in desc:
        return "red"
    elif "cloud" in desc:
        return "orange"
    else:
        return "green"

if __name__ == "__main__":
    # Demo generation only when executed directly (not when imported as API)
    route_points = generate_route_points(start, end, n_points=15)
    api_weather = [get_api_weather(lat, lon) for lat, lon in route_points]
    satellite_clouds = [get_cloud_coverage(lat, lon) for lat, lon in route_points]
    fused_weather = [fuse_weather(api, cloud) for api, cloud in zip(api_weather, satellite_clouds)]
    route_map = folium.Map(location=start, zoom_start=11)
    for idx, point in enumerate(route_points):
        w = fused_weather[idx]
        if not w:
            continue
        color = get_color(w['description'])
        popup = (
            f"Temp: {w['temp']}°C<br>"
            f"Humidity: {w['humidity']}%<br>"
            f"Weather: {w['description']}<br>"
            f"API Cloud: {w['cloud_api']}%<br>"
            f"Satellite Cloud: {w['cloud_sat']}<br>"
            f"Rain Prob: {w['rain_prob']} mm<br>"
            f"Currently Raining: {'Yes' if w['currently_raining'] else 'No'}"
        )
        folium.Marker(point, popup=popup, icon=folium.Icon(color=color)).add_to(route_map)

    folium.PolyLine(route_points, color="blue", weight=3, opacity=0.7).add_to(route_map)

# -----------------------------
# Step 7: Save Map
# -----------------------------
    route_map.save("fused_route_weather.html")
    print("✅ Map saved as fused_route_weather.html. Open in browser to view route weather.")
