# fused_route_weather.py
import ee
import requests
import folium
import datetime

# -----------------------------
# Step 1: Initialize GEE
# -----------------------------
ee.Initialize(project="weather-472809")  # authenticate before running

# -----------------------------
# Step 2: Define Route
# -----------------------------
start = (19.389168, 72.824590)  # Vasai Shelter
end = (17.6887, 74.0057)        # Navi Mumbai

def generate_route_points(start, end, n_points=15):
    lat_diff = (end[0] - start[0]) / (n_points - 1)
    lon_diff = (end[1] - start[1]) / (n_points - 1)
    return [(start[0] + i*lat_diff, start[1] + i*lon_diff) for i in range(n_points)]

route_points = generate_route_points(start, end, n_points=15)

# -----------------------------
# Step 3: OpenWeatherMap API Data
# -----------------------------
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
            "rain_prob": data.get('rain', {}).get('1h', 0),
            "currently_raining": data.get('rain', {}).get('1h', 0) > 0
        }
    else:
        return None

api_weather = [get_api_weather(lat, lon) for lat, lon in route_points]

# -----------------------------
# Step 4: Satellite Cloud Fraction (MODIS / INSAT-3D proxy)
# -----------------------------
def get_satellite_cloud(lat, lon):
    aoi = ee.Geometry.Point([lon, lat])
    now = datetime.datetime.utcnow()
    past = now - datetime.timedelta(hours=1)  # last 1 hour

    # MODIS Cloud Mask dataset (global, ~500m resolution)
    collection = (
        ee.ImageCollection("MODIS/006/MOD35_L2")
        .filterBounds(aoi)
        .filterDate(past, now)
        .sort("system:time_start", False)
        .select("Cloud_Mask")
    )

    latest = collection.first()
    if latest is None:
        return 0

    # Cloud fraction: 0 = clear, 1 = overcast
    stats = latest.reduceRegion(
        reducer=ee.Reducer.mean(),
        geometry=aoi.buffer(5000),  # 5km buffer
        scale=500,
        maxPixels=1e9
    ).getInfo()

    if stats and "Cloud_Mask" in stats and stats["Cloud_Mask"] is not None:
        # Convert MODIS mask to percentage (0-1 -> 0-100)
        return round(stats["Cloud_Mask"] * 100, 1)
    return 0

# Apply for all route points
satellite_clouds = [get_satellite_cloud(lat, lon) for lat, lon in route_points]

# -----------------------------
# Step 5: Fuse API + Satellite
# -----------------------------
def fuse_weather(api_w, cloud_val, cloud_threshold=40):
    if not api_w:
        return None
    condition = "Cloudy (Satellite)" if cloud_val > cloud_threshold else api_w['weather']
    return {
        "temp": api_w['temp'],
        "humidity": api_w['humidity'],
        "description": condition,
        "rain_prob": api_w.get('rain_prob', 0),
        "currently_raining": api_w.get('currently_raining', False),
        "cloud_api": api_w['cloud_api'],
        "cloud_sat": f"{cloud_val}%"
    }

fused_weather = [fuse_weather(api, cloud) for api, cloud in zip(api_weather, satellite_clouds)]

# -----------------------------
# Step 6: Visualize Route Weather
# -----------------------------
route_map = folium.Map(location=start, zoom_start=11)

def get_color(desc):
    desc = desc.lower()
    if "rain" in desc or "storm" in desc:
        return "red"
    elif "cloud" in desc:
        return "orange"
    else:
        return "green"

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