import requests
import time

# === CONFIG ===
API_KEY = 'v57w3Y4fXIAdvBAsHmzoAbpZ5ynzpTZA'  # Replace with your real API key
LAT = 19.389168                 # Location latitude (India)
LON = 72.824590                 # Location longitude (India)
POLL_INTERVAL_SECONDS = 60     # Poll every 60 seconds

# === API SETUP ===
BASE_URL = 'https://airapi.airly.eu/v2/measurements/point'
HEADERS = {
    'Accept': 'application/json',
    'apikey': API_KEY
}

# === FUNCTION ===
def fetch_air_quality():
    params = {
        'lat': LAT,
        'lng': LON
    }

    try:
        response = requests.get(BASE_URL, headers=HEADERS, params=params)
        response.raise_for_status()
        data = response.json()

        print("\n🟢 Real-Time Air Quality Data\n")

        # Get AQI
        aqi = next((i for i in data['current']['indexes'] if i['name'] == 'AIRLY_CAQI'), None)
        print(f"Air Quality Index (AQI): {aqi['value'] if aqi else 'N/A'}")

        # Get pollutants
        print("\nPollutant Concentrations (µg/m³):")
        pollutant_map = {
            'PM25': 'PM2.5',
            'PM10': 'PM10',
            'NO2': 'NO₂',
            'CO': 'CO',
            'SO2': 'SO₂',
            'O3': 'O₃'
        }

        for pollutant in data['current']['values']:
            code = pollutant['name']
            if code in pollutant_map:
                print(f"{pollutant_map[code]}: {pollutant['value']} µg/m³")

        print('-' * 40)

    except requests.exceptions.RequestException as e:
        print("❌ Error fetching data:", e)

# === LOOP ===
if __name__ == "__main__":
    while True:
        fetch_air_quality()
        time.sleep(POLL_INTERVAL_SECONDS)
