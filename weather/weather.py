import requests

from geopy.distance import geodesic

API_KEY = "85e6b1d62f600f61e9c87c5fddad89e0"

def get_weather(lat, lon):
    url = f"http://api.openweathermap.org/data/2.5/weather?lat={lat}&lon={lon}&appid={API_KEY}&units=metric"
    response = requests.get(url)
    data = response.json()
    if response.status_code == 200:
        return {
            "temperature": data['main']['temp'],
            "humidity": data['main']['humidity'],
            "weather": data['weather'][0]['main'],
            "description": data['weather'][0]['description']
        }
    else:
        print("Error fetching weather:", data)
        return None

# Fetch weather for all route points
route_weather = []


# Example start and end points (latitude, longitude)
start = (19.389168, 72.824590)  # Vasai Shelter
end = (19.2183, 72.9781)    # Navi Mumbai

# Function to generate N points along the route
def generate_route_points(start, end, n_points=10):
    lat_diff = (end[0] - start[0]) / (n_points - 1)
    lon_diff = (end[1] - start[1]) / (n_points - 1)
    return [(start[0] + i*lat_diff, start[1] + i*lon_diff) for i in range(n_points)]

route_points = generate_route_points(start, end, n_points=10)

for point in route_points:
    route_weather.append(get_weather(point[0], point[1]))
    print(f"Point: {point}, Weather: {route_weather[-1]}")
import folium

# Initialize map
route_map = folium.Map(location=start, zoom_start=12)

# Add points with weather info
for idx, point in enumerate(route_points):
    weather = route_weather[idx]
    popup_text = f"Temp: {weather['temperature']}°C\nWeather: {weather['description']}\nHumidity: {weather['humidity']}%"
    folium.Marker(point, popup=popup_text, icon=folium.Icon(color="blue")).add_to(route_map)

# Draw route line
folium.PolyLine(route_points, color="green", weight=3, opacity=0.7).add_to(route_map)

# Save map
route_map.save("route_weather.html")

def get_color(weather):
    if weather.lower() in ['rain', 'thunderstorm', 'snow']:
        return 'red'
    elif weather.lower() in ['clouds']:
        return 'orange'
    else:
        return 'green'

for idx, point in enumerate(route_points):
    weather = route_weather[idx]
    color = get_color(weather['weather'])
    popup_text = f"Temp: {weather['temperature']}°C\nWeather: {weather['description']}\nHumidity: {weather['humidity']}%"
    folium.Marker(point, popup=popup_text, icon=folium.Icon(color=color)).add_to(route_map)
