from geopy.distance import geodesic

# Example start and end points (latitude, longitude)
start = (19.389168, 72.824590)  # Vasai Shelter
end = (19.2183, 72.9781)    # Navi Mumbai

# Function to generate N points along the route
def generate_route_points(start, end, n_points=10):
    lat_diff = (end[0] - start[0]) / (n_points - 1)
    lon_diff = (end[1] - start[1]) / (n_points - 1)
    return [(start[0] + i*lat_diff, start[1] + i*lon_diff) for i in range(n_points)]

route_points = generate_route_points(start, end, n_points=10)
print("Route Points:")
for point in route_points:
    print(point)