# import requests

# # Replace with your Breezometer API key
# API_KEY = 'AIzaSyAMYJm-BkTvrCE8naDmIG8ZNIVZxfmPxaE'

# # Define the location (Latitude and Longitude for New York City)
# LAT = 19.3891,   # New York Latitude
# LON = -72.8245  # New York Longitude

# # Breezometer API endpoint
# url = f'https://api.breezometer.com/air-quality/v2/current-conditions?lat={LAT}&lon={LON}&key={API_KEY}'

# def get_air_quality():
#     try:
#         # Make the API request
#         response = requests.get(url)
        
#         if response.status_code == 200:
#             data = response.json()
#             air_quality = data['data']['current']['pollution']
            
#             # Print the air quality data
#             print(f"Air Quality Index (AQI): {air_quality['aqi']}")
#             print(f"Main Pollutant: {air_quality['main_pollutant']}")
#             print(f"PM2.5: {air_quality['concentration']['pm25']} µg/m³")
#             print(f"PM10: {air_quality['concentration']['pm10']} µg/m³")
#             print(f"NO2: {air_quality['concentration']['no2']} ppm")
#             print(f"CO: {air_quality['concentration']['co']} ppm")
#             print(f"O3: {air_quality['concentration']['o3']} ppm")
#             print(f"SO2: {air_quality['concentration']['so2']} ppm")
        
#         else:
#             print(f"Error fetching data. Status code: {response.status_code}")
    
#     except Exception as e:
#         print(f"An error occurred: {e}")

# # Make the request and print data once
# get_air_quality()



''' Updated every 10 minutes of Request'''

import requests

# Replace with your OpenWeatherMap API Key
API_KEY = '85e6b1d62f600f61e9c87c5fddad89e0'  # Your OpenWeatherMap API Key

# Latitude and Longitude for New York
LAT = 19.389168  
LON = 72.824590 

# OpenWeatherMap Air Pollution API URL
url = f'http://api.openweathermap.org/data/2.5/air_pollution?lat={LAT}&lon={LON}&appid={API_KEY}'

response = requests.get(url)

# Check if the request was successful
if response.status_code == 200:
    data = response.json()

    # Air Quality Index (AQI)
    aqi = data['list'][0]['main']['aqi']
    print("Air Quality Index (AQI):", aqi)

    # Pollutant concentrations
    pollutants = data['list'][0]['components']

    print("\nPollutant Concentrations (µg/m³):")
    print(f"PM2.5: {pollutants.get('pm2_5', 'N/A')} µg/m³")
    print(f"PM10: {pollutants.get('pm10', 'N/A')} µg/m³")
    print(f"NO2: {pollutants.get('no2', 'N/A')} µg/m³")
    print(f"CO: {pollutants.get('co', 'N/A')} µg/m³")
    print(f"SO2: {pollutants.get('so2', 'N/A')} µg/m³")
    print(f"O3: {pollutants.get('o3', 'N/A')} µg/m³")

else:
    print(f"Error fetching data. Status code: {response.status_code}")

