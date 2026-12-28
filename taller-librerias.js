// Python libraries shown in taller.html, with an example of each one that uses the files of data/taller/. Every example was run in the browser (tools/taller_prueba.mjs).
self.TALLER_LIBRERIAS = {
  first:"pandas",
  no:"Most libraries written only in Python can be added. Those with parts written for a computer can't, unless somebody has prepared them for browsers. PyTorch and TensorFlow, for example, don't work here. Some can be added and still fail when you use them, because they need another program on the computer.",
  files:[["rain-montezuma.csv", "Rain of each day of November 2026, Montezuma station, Ibagué (columns date, mm)"], ["rain-tolima.csv", "Average rain of Tolima, each day since 1981 (date, mm)"], ["temp-tolima.csv", "Average temperature of Tolima, each day since 1981 (date, temp)"],
    ["rain-grid.nc", "Rain of each month of 2026 in squares of 5.5 km (month, lat, lon)"], ["municipios.geojson", "The 47 municipios with their rain of November 2026 (name, rain_nov)"],
    ["tree-cover.nc", "Tree cover of Tolima in % of each square of 280 m: in 2000, and the same without what was lost by 2025 (cover_2000, cover_left, lat, lon)"], ["rivers-tolima.geojson", "Streams that drain 2 km² or more (name, basin, km2)"]],
  groups:[
    ["The three basic ones", [
      {n:"pandas", t:"tables", d:"Like Excel, but written. It reads files, filters, groups and adds up. Almost every graph starts here.", code:`import pandas as pd

rain = pd.read_csv("rain-tolima.csv", parse_dates=["date"])

# the ten wettest days since 1981
print(rain.nlargest(10, "mm").to_string(index=False))`},
      {n:"numpy", t:"arithmetic on many numbers at once", d:"It holds long lists of numbers and works on all of them in one go. The others use it inside.", code:`import numpy as np

mm = np.array([4.5, 16, 12.5, 0, 1.5, 33.5, 66, 14])
print("Average:", mm.mean())
print("Days over 10 mm:", (mm > 10).sum())
print("Adding day by day:", mm.cumsum())`},
      {n:"matplotlib", t:"drawing", d:"It draws any graph and lets you control every line. It takes more code than others, and in exchange nothing is out of reach.", code:`import pandas as pd
import matplotlib.pyplot as plt

temp = pd.read_csv("temp-tolima.csv", parse_dates=["date"])
last = temp[temp["date"].dt.year == 2026]

fig, ax = plt.subplots(figsize=(8, 4.5))
ax.plot(last["date"], last["temp"], color="#c9a9a4", linewidth=1)
ax.plot(last["date"], last["temp"].rolling(30).mean(),
        color="#a3182f", linewidth=2.5)
ax.set_title("Average temperature of Tolima, 2026 (°C)\\n"
             "Thick line: average of the last 30 days", loc="left")
ax.spines[["top", "right"]].set_visible(False)`}]],
    ["More ways to draw", [
      {n:"seaborn", t:"good-looking graphs with little code", d:"It sits on top of matplotlib. It is very good at showing how values are spread out.", code:`import pandas as pd
import seaborn as sns
import matplotlib.pyplot as plt

temp = pd.read_csv("temp-tolima.csv", parse_dates=["date"])
temp["month"] = temp["date"].dt.month

fig, ax = plt.subplots(figsize=(8, 5))
sns.boxplot(temp, x="month", y="temp", color="#8fb8e8", fliersize=2, ax=ax)
ax.set_title("Daily average temperature of Tolima by month, "
             "1981-2026 (°C)", loc="left")
sns.despine()`},
      {n:"plotly", t:"graphs you can touch", d:"The graph reacts: touch a bar to read its value, or zoom in. It is made for web pages, not for print.", code:`import pandas as pd
import plotly.express as px

rain = pd.read_csv("rain-tolima.csv", parse_dates=["date"])
by_year = rain.groupby(rain["date"].dt.year)["mm"].sum().loc[:2025]

px.bar(x=by_year.index, y=by_year.values, height=430,
       labels={"x": "", "y": "Rain in the year (mm)"},
       title="Rain in Tolima by year")`},
      {n:"altair", t:"describing a graph instead of drawing it", d:"You say «year on the x axis, rain on the y axis» and it decides the rest. Good for learning to think about design.", code:`import pandas as pd
import altair as alt

rain = pd.read_csv("rain-montezuma.csv")
alt.Chart(rain, title="Rain at Montezuma, November 2026",
          width=300, height=300).mark_bar().encode(
    x=alt.X("date:T", title=""), y=alt.Y("mm:Q", title="mm"),
    tooltip=["date:T", "mm:Q"])`}]],
    ["Maps and weather", [
      {n:"xarray", t:"satellite and model data", d:"A table has rows and columns. Rain from a satellite also has latitude, longitude and time. xarray handles those blocks of data, and the site already uses it.", code:`import xarray as xr
import matplotlib.pyplot as plt

data = xr.open_dataset("rain-grid.nc")
print(data)

fig, ax = plt.subplots(figsize=(6, 7))
data["rain"].sel(month=10).plot(ax=ax, cmap="YlGnBu", vmin=0)
ax.set_title("Rain in October 2026, CHIRPS v3")
ax.set_aspect("equal")`},
      {n:"geopandas", t:"tables with shapes", d:"A pandas table where each row also has a shape on the map. Here each row is a municipio.", code:`import geopandas as gpd
import matplotlib.pyplot as plt

towns = gpd.read_file("municipios.geojson")

fig, ax = plt.subplots(figsize=(6, 7))
towns.plot("rain_nov", cmap="YlGnBu", vmin=0, edgecolor="white",
           legend=True, legend_kwds={"label": "mm"}, ax=ax)
ax.set_title("Rain in November 2026 by municipio, CHIRPS v3")
ax.set_axis_off()`},
      {n:"cartopy", t:"projections", d:"The Earth is round and the screen is flat. cartopy changes how one becomes the other. It is common in scientific weather maps.", code:`import cartopy.crs as ccrs
import geopandas as gpd
import matplotlib.pyplot as plt

towns = gpd.read_file("municipios.geojson")
flat = ccrs.PlateCarree()
globe = ccrs.Orthographic(-75, 4)

fig = plt.figure(figsize=(7, 7))
ax = fig.add_subplot(projection=globe)
ax.set_global()
ax.gridlines(color="#b8c2d0")
ax.add_geometries(towns.geometry, crs=flat, facecolor="#c8102e")
ax.text(-68, 6, "Tolima", transform=flat, color="#c8102e", size=14)
ax.set_title("Where Tolima is, seen from space")`},
      {n:"metpy", t:"weather calculations", d:"Dew point, wind chill, heat index and other weather formulas, with their units checked for you.", code:`from metpy.calc import dewpoint_from_relative_humidity, heat_index
from metpy.units import units

temperature = units.Quantity(34, "degC")
humidity = 60 * units.percent

print("Dew point:",
      dewpoint_from_relative_humidity(temperature, humidity).round(1))
print("Feels like:", heat_index(temperature, humidity).to("degC").round(1))`},
      {n:"folium", t:"interactive maps", d:"It writes a Leaflet map for you, the same map tool that the tablero uses.", code:`import folium

m = folium.Map([4.0, -75.2], zoom_start=8, height=440)
folium.GeoJson("municipios.geojson",
               tooltip=folium.GeoJsonTooltip(["name", "rain_nov"])).add_to(m)
m`}]],
    ["Statistics", [
      {n:"scipy", t:"scientific formulas", d:"Trends, probabilities, smoothing. It answers questions like «is this change real, or could it be chance?».", code:`import pandas as pd
from scipy.stats import linregress

temp = pd.read_csv("temp-tolima.csv", parse_dates=["date"])
yearly = temp.groupby(temp["date"].dt.year)["temp"].mean().loc[:2025]

trend = linregress(yearly.index, yearly.values)
print("Change every 10 years:", round(trend.slope * 10, 2), "°C")
print("Chance of such a slope if nothing had changed:",
      f"{trend.pvalue:.4f}")`},
      {n:"scikit-learn", t:"machine learning", d:"It finds patterns and groups without being told the rule. Here it groups the years that look alike by their rain.", code:`import pandas as pd
from sklearn.cluster import KMeans

rain = pd.read_csv("rain-tolima.csv", parse_dates=["date"])
rain["year"], rain["month"] = rain["date"].dt.year, rain["date"].dt.month
monthly = rain.pivot_table(index="year", columns="month",
                           values="mm", aggfunc="sum").dropna()

groups = KMeans(3, n_init=10, random_state=0).fit_predict(monthly)
for g in range(3):
    years = monthly.index[groups == g]
    print(f"Group {g + 1}: {monthly.loc[years].sum(axis=1).mean():.0f} mm a year")
    print("  ", *years)`}]]]};
