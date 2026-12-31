"""The lessons of «How the graphs are made» (taller.html). tools/taller.py runs them and writes data/taller/lecciones.json.

A step is a few lines of code with the explanation of what they do. "tries" are ready-made changes: "edits" are (text in the code, new text),
and "trap" marks a change that makes the graph mislead. Figures named in a text come from the data in data/taller/: check them if the data changes."""

LECCIONES = [
  {"id": "days", "title": "Rain, day by day", "sub": "The simplest graph: one bar per day.",
   "data": "Rain measured at the IDEAM station Montezuma, in Ibagué, in November 2026. It is not validated by IDEAM.", "steps": [
    {"title": "Bring the tools", "code": """
import pandas as pd
import matplotlib.pyplot as plt
import matplotlib.dates as mdates
""", "text": "Python starts with very little. `import` brings in a library, a box of tools that somebody else wrote.\n\n**pandas** works with tables. **matplotlib** draws. `as pd` is just a nickname, so we can write `pd` instead of `pandas` every time."},
    {"title": "Read the table", "code": """
rain = pd.read_csv("rain-montezuma.csv", parse_dates=["date"])
print(rain.head(8))
""", "text": "`read_csv` opens a file with the data and turns it into a table. We call that table `rain`. The name is our choice.\n\n`parse_dates` tells Python that the column `date` holds real dates and not just text. `head(8)` is the first 8 rows, and `print` shows them.\n\nLook for **NaN**. It means «no number here»: the station sent no valid data that day."},
    {"title": "Ask the table questions", "code": """
wettest = rain.loc[rain["mm"].idxmax()]
print("Total:", round(rain["mm"].sum(), 1), "mm")
print("Wettest day:", wettest["date"].date(), wettest["mm"], "mm")
print("Days without data:", rain["mm"].isna().sum())
""", "text": "`rain[\"mm\"]` is one column of the table. From it we ask for the sum, the row with the highest value (`idxmax`) and how many values are missing (`isna`).\n\nDo this before you draw. You will know what the graph should show, so you will notice if it comes out wrong."},
    {"title": "Open an empty sheet", "code": """
fig, ax = plt.subplots(figsize=(8, 5))
""", "text": "`fig` is the whole sheet of paper. `ax` is the area with the two axes where we draw. The size is in inches: 8 wide and 5 high.\n\nThe axes go from 0 to 1 because they don't know our data yet."},
    {"title": "Draw the bars", "code": """
ax.bar(rain["date"], rain["mm"], color="#2f7de1")
""", "text": "This single line is the graph. The first column says **where** each bar goes, and the second says **how high** it is.\n\nThe axes changed on their own to fit the data. `#2f7de1` is a blue, written as amounts of red, green and blue.\n\nThe dates below pile up and there is no title. A first graph is always rough; the next steps clean it."},
    {"title": "Say what is measured", "code": """
ax.set_ylabel("Rain in the day (mm)")
ax.set_xticks(rain["date"][::4])
ax.xaxis.set_major_formatter(mdates.DateFormatter("%d/%m"))
ax.spines[["top", "right"]].set_visible(False)
""", "text": "A number without a unit says nothing, so we write «mm». `[::4]` takes one date out of every four, so they don't pile up, and `%d/%m` writes them as day/month.\n\nThe last line removes two edges of the frame. They carried no information. Taking things away is a big part of design."},
    {"title": "Mark the days without data", "code": """
for day in rain.loc[rain["mm"].isna(), "date"]:
    ax.axvspan(day - pd.Timedelta(hours=12), day + pd.Timedelta(hours=12),
               color="#e3e7ee", linewidth=0)
""", "text": "`for` repeats the lines below it, once for each day without data. The spaces at the start of a line matter: they tell Python what is inside the `for`.\n\n`axvspan` paints a grey strip. Without it, these days would look like dry days. That would be false: we don't know if it rained."},
    {"title": "Point at what matters", "code": """
ax.annotate(f"{wettest['mm']} mm", (wettest["date"], wettest["mm"]),
            ha="center", va="bottom", weight="bold")
ax.set_title("Rain at Montezuma station, Ibagué, November 2026\\n"
             "Grey: days without data", loc="left")
""", "text": "`annotate` writes a text at a point. The `f` before the quotes lets us put a value inside the text, between `{ }`.\n\nThe title says **what**, **where** and **when**. `\\n` starts a new line. The graph is finished: about 15 lines of code."}],
   "tries": [
    {"label": "Make the bars dark red", "edits": [("#2f7de1", "#a3182f")], "text": "Same data, but now it feels like an alarm. Red says «danger», so keep it for what really is one. Most people read rain more easily in blue."},
    {"label": "Pretend no data means no rain", "trap": True, "edits": [("""print(rain.head(8))""", """rain["mm"] = rain["mm"].fillna(0)
print(rain.head(8))""")], "text": "`fillna(0)` puts a zero where there was nothing. The grey strips disappear and those days now look dry. This is one of the easiest ways to be wrong with rain data, and nobody can see it in the picture."},
    {"label": "Start the axis at 20 mm", "trap": True, "edits": [("""ax.set_ylabel("Rain in the day (mm)")""", """ax.set_ylim(bottom=20)
ax.set_ylabel("Rain in the day (mm)")""")], "text": "All the days under 20 mm vanished, and the others changed their proportions. With bars we compare **heights**, so a bar has to start at zero."},
    {"label": "Use a line instead of bars", "edits": [("""ax.bar(rain["date"], rain["mm"], color="#2f7de1")""", """ax.plot(rain["date"], rain["mm"], color="#2f7de1", marker="o")""")], "text": "A line says «it moved smoothly from here to there». Temperature does that. Daily rain doesn't: each day is a separate amount, so bars are more honest."}],
   "challenge": {"ask": "Paint red only the days with more than 50 mm.", "hint": "`color` also accepts a list with one colour per bar. You can build it with a `for` inside square brackets.",
     "edits": [("""ax.bar(rain["date"], rain["mm"], color="#2f7de1")""", """colours = ["#c8102e" if mm > 50 else "#2f7de1" for mm in rain["mm"]]
ax.bar(rain["date"], rain["mm"], color=colours)""")], "text": "Read the new line aloud: «red if the rain is over 50, otherwise blue, for each rain value». Now the colour carries information."}},

  {"id": "normal", "title": "This year against normal", "sub": "From thousands of days to twelve months.",
   "data": "Average rain in all of Tolima for each day since 1981. It is CHIRPS v3, an estimate that combines satellite and rain gauges, up to 30/11/2026.", "steps": [
    {"title": "Bring the tools", "code": """
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
""", "text": "There is a new one: **numpy**. It does arithmetic on many numbers at once. pandas and matplotlib use it inside."},
    {"title": "Read 46 years of days", "code": """
daily = pd.read_csv("rain-tolima.csv", parse_dates=["date"])
print(len(daily), "days")
print(daily.tail(3))
""", "text": "The same line as in lesson 1, with another file. `len` counts the rows and `tail(3)` shows the last three.\n\nNobody can read this many bars. The first job is to summarise."},
    {"title": "Label each day", "code": """
daily["year"] = daily["date"].dt.year
daily["month"] = daily["date"].dt.month
print(daily.tail(3))
""", "text": "Writing to a column that doesn't exist creates it. Now each day knows its year and its month."},
    {"title": "Add up each month", "code": """
monthly = daily.pivot_table(index="year", columns="month",
                            values="mm", aggfunc="sum")
print(monthly.tail(3).round().to_string())
""", "text": "This is the key line. `pivot_table` makes one row per year and one column per month, and in each cell it puts the **sum** of the days.\n\nRain is added up. Temperature would be averaged (`\"mean\"`). December 2026 is NaN because it isn't in the file yet."},
    {"title": "Work out what is normal", "code": """
normal = monthly.loc[1991:2020].mean()
this_year = monthly.loc[2026]
print("May: normal", round(normal[5]), "mm, 2026", round(this_year[5]), "mm")
""", "text": "`loc[1991:2020]` takes those 30 rows, and `mean` averages them month by month. Thirty years is the usual period for a climate normal.\n\n«Normal» isn't something you measure. It is a decision about which years to compare with, so the graph has to say it."},
    {"title": "Draw two bars per month", "code": """
x = np.arange(12)
fig, ax = plt.subplots(figsize=(8, 5))
ax.bar(x - 0.2, normal, width=0.4, color="#c3ccd9", label="Normal (1991-2020)")
ax.bar(x + 0.2, this_year, width=0.4, color="#2f7de1", label="2026")
""", "text": "`np.arange(12)` is the numbers 0 to 11, one place per month. We move the first group 0.2 to the left and the second 0.2 to the right, so they sit side by side.\n\nNormal is grey because it is the background of the story. The colour is for the year we care about."},
    {"title": "Put names and units", "code": """
ax.set_xticks(x, ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])
ax.set_ylabel("Rain in the month (mm)")
ax.spines[["top", "right"]].set_visible(False)
ax.margins(y=0.15)
ax.legend(frameon=False, ncols=2, loc="upper right")
ax.text(11.2, 5, "no data yet", rotation=90, ha="center", color="#6b7688")
""", "text": "`legend` builds the key from the `label` of each group, and `margins` leaves some air above the bars so the key doesn't cover them.\n\nThe last line writes «no data yet» in December. Otherwise somebody could read it as a month without rain."},
    {"title": "Tell the finding", "code": """
ax.set_title("Rain in all of Tolima, each month of 2026\\n"
             "May brought a third of its normal rain", loc="left")
""", "text": "The first line says what the data is. The second says what you found.\n\nCheck it with the numbers above: 70 divided by 212 is 0.33, a third. A title is a claim, so the data has to support it."}],
   "tries": [
    {"label": "See another year: 2011", "edits": [("monthly.loc[2026]", "monthly.loc[2011]"), ("\"mm, 2026\"", "\"mm, 2011\""), ("label=\"2026\"", "label=\"2011\""), ("""ax.text(11.2, 5, "no data yet", rotation=90, ha="center", color="#6b7688")
""", ""), ("each month of 2026\\n\"\n             \"May brought a third of its normal rain\"", "each month of 2011\"")], "text": "The same code draws any year: we changed the number in `loc` and the texts. This is why people write code instead of drawing by hand."},
    {"label": "Compare with only the last 5 years", "trap": True, "edits": [("monthly.loc[1991:2020]", "monthly.loc[2021:2025]"), ("Normal (1991-2020)", "Average 2021-2025"), ("\"May: normal\"", "\"May: average\""), ("""
             "May brought a third of its normal rain\"""", """
             "Compared with only the last 5 years\"""")], "text": "The blue bars didn't move, but the comparison did. A few wet or dry years are enough to change a short average. When you see «above normal», ask: normal of which years?"},
    {"label": "Put both groups on the same spot", "edits": [("x + 0.2, this_year, width=0.4", "x, this_year, width=0.4"), ("x - 0.2, normal, width=0.4", "x, normal, width=0.8")], "text": "Now 2026 stands in front of a wide grey bar, like water in a glass. It is easy to see how far each month got. But when 2026 is higher, as in January, it covers part of the grey bar."},
    {"label": "Average the days instead of adding", "trap": True, "edits": [("aggfunc=\"sum\"", "aggfunc=\"mean\"")], "text": "The shape hardly changes, but look at the axis: it now goes up to about 8. These are mm **per day**, and the label still says «in the month». Python doesn't notice. The label is your responsibility."}],
   "challenge": {"ask": "Show 2015 instead, the year of a very strong El Niño. Was it dry in all the months?", "hint": "Change the year in `loc`, and don't forget the texts. December 2015 does have data.",
     "edits": [("monthly.loc[2026]", "monthly.loc[2015]"), ("\"mm, 2026\"", "\"mm, 2015\""), ("label=\"2026\"", "label=\"2015\""), ("""ax.text(11.2, 5, "no data yet", rotation=90, ha="center", color="#6b7688")
""", ""), ("each month of 2026\\n\"\n             \"May brought a third of its normal rain\"", "each month of 2015\"")], "text": "Almost. Only January and March passed the normal, and the whole year had 32 % less rain. August had a third of its normal rain and December a fifth."}},

  {"id": "years", "title": "Blue and red years", "sub": "One of the graphs you liked, made in Python.",
   "data": "Average temperature of all of Tolima, day and night together, for each day since 1981. It is ERA5-Land, calculated with observations and a model, up to 19/12/2026.", "steps": [
    {"title": "Bring the tools and the data", "code": """
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt

daily = pd.read_csv("temp-tolima.csv", parse_dates=["date"])
daily["year"] = daily["date"].dt.year
print(daily.tail(3))
""", "text": "You know all of this already: three tools, a table of days, and a new column with the year.\n\nThese are averages of the whole department, mountains included. That is why they are around 20 °C and not as hot as Honda."},
    {"title": "One number per year", "code": """
yearly = daily.groupby("year")["temp"].mean()
yearly = yearly.loc[:2025]
print(yearly.tail(3).round(2))
""", "text": "`groupby(\"year\")` makes a pile of days for each year, and `mean` gives one average per pile. Almost 17,000 numbers become 45.\n\nThe second line leaves 2026 out, because it isn't finished. A year without all its days isn't comparable."},
    {"title": "Subtract the normal", "code": """
normal = yearly.loc[1991:2020].mean()
difference = yearly - normal
print("Normal:", round(normal, 1), "°C")
print(difference.tail(3).round(2))
""", "text": "This subtraction is the heart of the graph. We stop asking «how hot was it?» and ask «was it hotter or colder than normal?». The result is called an **anomaly**.\n\n`yearly - normal` subtracts from the 45 years at once. No `for` is needed."},
    {"title": "Decide the colours", "code": """
colours = np.where(difference > 0, "#d65a4a", "#4389d8")
print(colours[-3:])
""", "text": "`np.where` is a question asked of every year: is the difference above 0? If yes, red. If not, blue.\n\nHere the colour repeats what the direction of the bar already says, so the graph is understood at a glance and also works for people who don't tell the two colours apart."},
    {"title": "Draw on a dark sheet", "code": """
fig, ax = plt.subplots(figsize=(8, 7), facecolor="#0a0f1b")
ax.set_facecolor("#0a0f1b")
ax.bar(difference.index, difference, color=colours, width=0.74)
""", "text": "It is the same `ax.bar` as in lesson 1. When a value is negative, the bar goes down.\n\n`difference.index` is the years. `width=0.74` leaves a gap of about a quarter between bars. The axis numbers are there, but black on almost black."},
    {"title": "Add the zero line and the grid", "code": """
ax.axhline(0, color="white", linewidth=1.5)
ax.grid(axis="y", color="#232c3e")
ax.set_axisbelow(True)
ax.spines[:].set_visible(False)
ax.tick_params(colors="#a3adbf", length=0)
ax.locator_params(axis="y", nbins=5)
ax.yaxis.set_major_formatter("{x:+.1f}°")
""", "text": "The zero line is the normal, so it is the strongest line. The grid only helps to read, so it is almost invisible and goes behind the bars.\n\n`nbins=5` asks for few numbers on the axis. `{x:+.1f}°` writes each number with its sign, one decimal and the degree symbol."},
    {"title": "Name the two extremes", "code": """
for year in [difference.idxmax(), difference.idxmin()]:
    value = difference[year]
    up = value > 0
    ax.text(year, value + (0.03 if up else -0.03), f"{year}  {value:+.1f} °C",
            color="white", weight="bold", ha="center",
            va="bottom" if up else "top")
""", "text": "`idxmax` and `idxmin` find the hottest and the coldest year. The `for` writes both labels, one above its bar and one below.\n\nOnly two labels, not 45. If everything stands out, nothing does."},
    {"title": "Title and source", "code": """
ax.set_title("Average temperature of all of Tolima, 1981 to 2025\\n"
             "Difference from the 1991-2020 average", loc="left",
             color="white", fontsize=13, pad=16)
fig.text(0.12, 0.03, "Source: ERA5-Land (Copernicus, ECMWF)",
         color="#727d92", fontsize=9)
""", "text": "Without «1991-2020» nobody would know what zero means. The source lets others check it.\n\nCompare it with the real one under «How was this made?». The bars are the same, with 2020 at +0.9 °C and 1984 at -0.9 °C."}],
   "tries": [
    {"label": "Compare with the last 10 years", "trap": True, "edits": [("yearly.loc[1991:2020]", "yearly.loc[2016:2025]"), ("1991-2020 average", "2016-2025 average")], "text": "Red years drop from 20 to 8, and before 2015 only 1998 stays red. No temperature changed. We only moved the zero, because the last ten years were warm. Whoever chooses the comparison chooses the story."},
    {"label": "Stretch the axis to ±6 °C", "trap": True, "edits": [("""ax.set_axisbelow(True)""", """ax.set_axisbelow(True)
ax.set_ylim(-6, 6)""")], "text": "The data is the same, but now it looks as if nothing happened. The scale decides if a change seems big or small. For a yearly average, half a degree is a lot, so the scale should let you see it."},
    {"label": "Put the unfinished 2026 back", "trap": True, "edits": [("""yearly = yearly.loc[:2025]
""", ""), ("1981 to 2025", "1981 to 2026")], "text": "2026 appears with +0.2 °C, but the data stops on 19 December. Here it matters little. In June it would compare half a year with whole years. With rain it is worse: rain is added up, so an unfinished year always looks dry."},
    {"label": "Use one colour", "edits": [("""np.where(difference > 0, "#d65a4a", "#4389d8")""", """np.where(difference > 0, "#a3adbf", "#a3adbf")""")], "text": "It is still correct, but slower to read. Compare how long you need to find the warm years. Colour is worth using when it answers the main question of the graph."}],
   "challenge": {"ask": "Make the same graph for rain. Rain is added up, not averaged, and the difference is better in %.", "hint": "The file is `rain-tolima.csv` and its column is `mm`. For the percentage: divide by the normal, subtract 1 and multiply by 100. Change the red and blue too: does more rain look red to you?",
     "edits": [("temp-tolima.csv", "rain-tolima.csv"), ("""["temp"].mean()""", """["mm"].sum()"""), ("difference = yearly - normal", "difference = (yearly / normal - 1) * 100"), ("\"°C\")", "\"mm a year\")"), ("\"#d65a4a\", \"#4389d8\"", "\"#74e0ee\", \"#f0a24a\""), ("{x:+.1f}°", "{x:+.0f} %"), ("(0.03 if up else -0.03)", "(1 if up else -1)"), ("{value:+.1f} °C", "{value:+.0f} %"), ("Average temperature of all", "Rain in all"), ("ERA5-Land (Copernicus, ECMWF)", "CHIRPS v3 (Climate Hazards Center, UCSB)")], "text": "Now 2015 stands out as the driest year (-32 %) and 2022 as the wettest (+39 %). More rain is in blue-green and less in orange, because that is what most people expect. Red for «more rain» would be confusing."}},
  {"id": "forest", "title": "A forest map", "sub": "Like the map of South American forests you sent, for Tolima.",
   "data": "How much of the ground was under trees in the **year 2000**, measured from satellite pictures by Hansen and others (2013), the same source as the map you sent. Trees means plants taller than 5 m, so plantations and shade trees count too. The file has squares of about 280 m. The first Run downloads about 55 MB, because maps need more libraries; reading the steps doesn't.", "steps": [
    {"title": "Bring the tools and the towns", "code": """
import geopandas as gpd
import matplotlib.pyplot as plt
import numpy as np
import shapely
import xarray as xr

towns = gpd.read_file("municipios.geojson")
tolima = towns.union_all()
print(len(towns), "towns joined into one", tolima.geom_type)
""", "text": "Two new tools carry the map. **geopandas** reads shapes, such as the border of a town. **xarray** reads grids, such as a satellite picture.\n\nThis step reads the 47 towns and joins them into one shape, the outline of Tolima. Almost every map is this pair: a grid and a shape."},
    {"title": "Open the grid", "code": """
grid = xr.open_dataset("tree-cover.nc")
cover = grid["cover_2000"]
print(cover.shape)
print(cover.sel(lat=4.44, lon=-75.24, method="nearest").item(), "% in the centre of Ibagué")
""", "text": "A grid is a table where the rows are latitudes and the columns are longitudes. This one has 1,020 rows and 690 columns, about 700,000 numbers from 0 to 100.\n\n`sel` asks for the number at one place. There are no colours yet, only numbers."},
    {"title": "Look at it raw", "code": """
fig, ax = plt.subplots(figsize=(8, 10), facecolor="black")
picture = ax.pcolormesh(cover.lon, cover.lat, cover,
                        cmap="viridis", vmin=0, vmax=100)
""", "text": "`pcolormesh` paints one small square per number. **viridis** is the list of colours of the map you sent: 0 is purple, 100 is yellow.\n\nThat is already most of the map. What is left is deciding what to take away. Notice that the data is a rectangle and doesn't know where Tolima is."},
    {"title": "Cut out the shape of Tolima", "code": """
lon, lat = np.meshgrid(cover.lon, cover.lat)
inside = shapely.contains_xy(tolima, lon, lat)
cover = cover.where(inside)
picture.set_array(cover)
ax.set_facecolor("black")
print("Average inside Tolima:", round(cover.mean().item()), "%")
""", "text": "`contains_xy` asks every square the same question: are you inside Tolima? `where` keeps the yes and empties the no. Empty squares aren't painted, so the black behind them shows.\n\nThis is the trick behind the glowing silhouette. Nobody drew that border: it is where the data stops."},
    {"title": "Take away everything else", "code": """
ax.set_axis_off()
ax.set_aspect("equal")
ax.set_position([0.02, 0.02, 0.96, 0.96])
""", "text": "No axes, no box, no numbers. People recognise Tolima by its shape, so the coordinates add nothing here.\n\n`set_aspect(\"equal\")` gives a degree the same size in both directions, so Tolima isn't stretched. `set_position` lets the map fill the sheet: left, bottom, width and height, from 0 to 1."},
    {"title": "Add a thin colour bar", "code": """
bar = fig.add_axes([0.62, 0.085, 0.32, 0.010])
fig.colorbar(picture, cax=bar, orientation="horizontal",
             ticks=[0, 25, 50, 75, 100], format="{x:.0f}%")
bar.tick_params(colors="white", labelsize=9, length=0)
bar.spines[:].set_visible(False)
""", "text": "A colour means nothing until something says what it is worth. `add_axes` makes a tiny second graph just for the bar, in the empty corner.\n\nThe picture you sent does the same: a thin bar and five numbers. Enough to read it, and small enough not to compete with the map."},
    {"title": "Title and source", "code": """
fig.text(0.62, 0.152, "Tolima Forests", color="white",
         fontsize=22, family="serif")
fig.text(0.62, 0.105, "Percentage of the ground\\nunder trees, year 2000",
         color="white", fontsize=10, family="serif", linespacing=1.4)
fig.text(0.62, 0.025, "Source: Hansen et al. 2013\\n(University of Maryland)",
         color="#9a9a9a", fontsize=8, family="serif", linespacing=1.4)
""", "text": "One big line, one line that says what was measured and when, and a small grey one with the source. Three sizes, so the eye knows the order.\n\nThe year matters: this is the forest of 2000, not of today. Try the map up to 2025 below."}],
   "tries": [
    {"label": "Leave out the cut", "edits": [("cover = cover.where(inside)\n", "")], "text": "The mountains continue into the neighbouring departments and Tolima disappears. The average changes too, because it now counts squares outside. One line of code made the silhouette."},
    {"label": "Change to a rainbow", "trap": True, "edits": [("cmap=\"viridis\"", "cmap=\"jet\"")], "text": "It is brighter, but the rainbow invents borders: the bands of light blue and yellow jump out in the middle of the scale, although nothing special happens there. In viridis more always looks lighter, and it also works in black and white and for most colour-blind people."},
    {"label": "Start the colours at 60 %", "trap": True, "edits": [("vmin=0, vmax=100", "vmin=60, vmax=100"), ("ticks=[0, 25, 50, 75, 100]", "ticks=[60, 80, 100]")], "text": "Everything under 60 % is now the same purple, so half-covered land looks as empty as a rice field. No number changed. Before you believe a map, look at where its colour bar starts and ends."},
    {"label": "Use greens", "edits": [("cmap=\"viridis\"", "cmap=\"Greens_r\""), ], "text": "Green says «forest» without a legend. But `Greens_r` puts the forest in white and the bare land in dark green, which most people read backwards. Remove the `_r` and see if you prefer it on black."},
    {"label": "Use bigger squares", "edits": [("cover = grid[\"cover_2000\"]", "cover = grid[\"cover_2000\"].coarsen(lat=15, lon=15).mean()")], "text": "`coarsen` averages blocks of 15 by 15, so each square is now about 4 km. This is how the rain data looks. The fine detail is what makes the first map beautiful, and it comes from the data, not from the drawing."},
    {"label": "Take away the forest lost up to 2025", "edits": [("grid[\"cover_2000\"]", "grid[\"cover_left\"]"), ("Percentage of the ground\\nunder trees, year 2000", "Percentage under trees in 2000,\\nwithout what was lost by 2025"), ("Hansen et al. 2013\\n(University of Maryland)", "Hansen et al. 2013, v1.13\\n(University of Maryland)")], "text": "The average drops from 50 % to 47 %. Changes of 3 points hardly show on a map of the whole department, so this isn't the best way to show loss. This file also doesn't count forest that grew back, so don't call it «the forest today»."}],
   "challenge": {"ask": "Map only the forest that was lost between 2001 and 2025. Where is it?", "hint": "Subtract one grid from the other: `grid[\"cover_2000\"] - grid[\"cover_left\"]`. Most squares lost little, so lower `vmax` and the ticks. A palette such as `inferno` starts in black, which suits a loss.",
     "edits": [("cover = grid[\"cover_2000\"]", "cover = grid[\"cover_2000\"] - grid[\"cover_left\"]"), ("cmap=\"viridis\", vmin=0, vmax=100", "cmap=\"inferno\", vmin=0, vmax=40"), ("ticks=[0, 25, 50, 75, 100]", "ticks=[0, 10, 20, 30, 40]"), ("Tolima Forests", "Forest lost"), ("Percentage of the ground\\nunder trees, year 2000", "Percentage of the ground\\nthat lost its trees, 2001-2025"), ("Hansen et al. 2013\\n(University of Maryland)", "Hansen et al. 2013, v1.13\\n(University of Maryland)")], "text": "It isn't spread evenly. Palocabildo, Líbano, Fresno and Cunday lost the largest share, 9 to 12 points of their ground. We cut the scale at 40 because only 1 square in 100 lost about that much or more. The satellite sees that trees disappeared, not why: harvested plantations, fires and landslides count too."}},

  {"id": "rivers", "title": "A river map", "sub": "Like the map of South American rivers you sent, for Tolima.",
   "data": "The rivers of Tolima drawn by CORTOLIMA at 1:25,000. For each line, SAT calculated the basin it belongs to and the area that drains into it, in km². Only streams that drain 2 km² or more are here. The first Run downloads about 40 MB, because maps need more libraries; reading the steps doesn't.", "steps": [
    {"title": "Read the lines", "code": """
import geopandas as gpd
import matplotlib.pyplot as plt
from matplotlib.patches import Patch

rivers = gpd.read_file("rivers-tolima.geojson")
print(len(rivers), "lines")
print(rivers[["name", "basin", "km2"]].iloc[[0, 4857, 3557]])
""", "text": "The forest was a grid. This is the other kind of map data: **lines**. Each row of the table is a piece of river, with its shape and what we know about it.\n\nAbout one line in eight has no name in the data, but all of them have a basin and an area. The area is measured where each piece ends, so the same river has a bigger number further down."},
    {"title": "Look at them raw", "code": """
fig, ax = plt.subplots(figsize=(8, 10), facecolor="#f4efe1")
rivers.plot(ax=ax, linewidth=0.5)
""", "text": "`plot` draws every line. You can already see the shape of the country, but a small stream weighs the same as the Magdalena, and you can't tell which water goes where.\n\nThe map you sent solves both: **colour** says where the water goes and **thickness** says how big the river is."},
    {"title": "One colour per basin", "code": """
colours = {"Saldaña": "#c8473d", "Coello": "#2f7f79", "Totaré": "#e08a2e",
           "Prado": "#6b4c9a", "Cabrera": "#3f8f4f", "Sumapaz": "#b8568f",
           "Recio": "#8a6a3b", "Lagunilla": "#4a7fc1", "Gualí": "#a3a02c",
           "Others": "#9a958a", "Magdalena": "#1d3557"}
line_colour = rivers["basin"].map(colours)
print(line_colour.value_counts().head(3))
""", "text": "A **basin** is all the land whose water ends in the same river. Your example uses one colour per ocean. All of Tolima drains to the Magdalena, so here the colours are the rivers that reach it.\n\n`map` looks up each name in the dictionary and returns its colour. The small basins share a quiet grey, because a strong colour for each one would be too many."},
    {"title": "Thickness from the area", "code": """
width = 0.35 + rivers["km2"] ** 0.5 / 28
width = width.clip(upper=3.5)
print(width.describe()[["min", "50%", "max"]].round(2))
""", "text": "`** 0.5` is the square root. The areas go from 2 to more than 37,000 km², far too much for a line. The root shrinks the big numbers more than the small ones, so everything fits.\n\n`clip` sets a maximum for the Magdalena. Its real area is larger, because part of its water comes from outside this data."},
    {"title": "Draw it for real", "code": """
ax.clear()
rivers.plot(ax=ax, color=line_colour, linewidth=width, capstyle="round")
ax.set_axis_off()
ax.set_position([0.02, 0.02, 0.96, 0.96])
""", "text": "`ax.clear()` wipes the sheet and we draw again, now with one colour and one thickness per line.\n\nIt is the same `plot` as before. The change came from the two columns we prepared. In most maps the work is in the data, and the drawing is one line."},
    {"title": "Add the outline", "code": """
towns = gpd.read_file("municipios.geojson")
outline = gpd.GeoSeries([towns.union_all().exterior])
outline.plot(ax=ax, color="black", linewidth=0.6, zorder=0)
ax.set_xlim(-76.25, -74.40)
ax.set_ylim(2.80, 5.42)
""", "text": "The same shape as in the forest map, but drawn this time. `exterior` keeps only the outer edge, because the towns don't fit together perfectly and leave tiny gaps inside. `zorder=0` puts it behind the rivers.\n\nIn several places the line and a river are the same, because the river **is** the border: the Cabrera in the south, the Sumapaz in the east, the Guarinó in the north."},
    {"title": "Make the legend", "code": """
patches = [Patch(color=c, label=name) for name, c in colours.items()]
ax.legend(handles=patches, loc="upper left", bbox_to_anchor=(0.02, 0.80),
          frameon=False, prop={"family": "serif", "size": 10},
          handlelength=1.2, handleheight=1.0)
""", "text": "`Patch` is a small coloured square. The line with `for` makes one for each entry of the dictionary, so the legend can't disagree with the map.\n\nIt goes in the empty corner, without a frame."},
    {"title": "Title and source", "code": """
fig.text(0.05, 0.92, "Tolima Rivers", fontsize=28, family="serif")
fig.text(0.05, 0.855, "Colour: the river that collects the water\\n"
         "Thickness: the area that drains into it",
         fontsize=10, family="serif", linespacing=1.5)
fig.text(0.62, 0.05, "Source: CORTOLIMA 1:25,000\\nAreas calculated by SAT Tolima",
         fontsize=8, family="serif", color="#6b665a", linespacing=1.4)
""", "text": "Two things are coded, colour and thickness, so the text explains two things.\n\nCompare it with the picture you sent. The parts are the same: light paper, thin lines, few colours, a big quiet title. Only the place changed."}],
   "tries": [
    {"label": "Make all the lines the same", "edits": [("width = width.clip(upper=3.5)", "width = width.clip(upper=0.45)")], "text": "Now the pattern of the streams stands out, like the veins of a leaf, but the big rivers are lost. Thickness was doing half of the work."},
    {"label": "Don't take the square root", "trap": True, "edits": [("rivers[\"km2\"] ** 0.5 / 28", "rivers[\"km2\"] / 5000")], "text": "It sounds more honest: twice the area, twice the thickness. But only the Magdalena and the Saldaña stand out, and rivers like the Coello become almost as thin as a stream. With numbers that go from 2 to 37,000, a root or a logarithm is normal. Just say so if somebody has to measure with it."},
    {"label": "Use one colour", "edits": [("rivers[\"basin\"].map(colours)", "rivers[\"basin\"].map(lambda b: \"#1d5f8a\")"), ("""patches = [Patch(color=c, label=name) for name, c in colours.items()]
ax.legend(handles=patches, loc="upper left", bbox_to_anchor=(0.02, 0.80),
          frameon=False, prop={"family": "serif", "size": 10},
          handlelength=1.2, handleheight=1.0)
""", ""), ("Colour: the river that collects the water\\n\"\n         \"Thickness", "Thickness")], "text": "Quiet and elegant, and it needs no legend. But it no longer answers where the water goes. Choose the version by the question that you want the map to answer."},
    {"label": "Draw it on black", "edits": [("facecolor=\"#f4efe1\"", "facecolor=\"black\""), ("color=\"black\", linewidth=0.6", "color=\"#555555\", linewidth=0.6"), ("\"Magdalena\": \"#1d3557\"", "\"Magdalena\": \"#e8f1ff\""), ("handlelength=1.2,", "labelcolor=\"white\", handlelength=1.2,"), ("fontsize=28, family=\"serif\"", "fontsize=28, family=\"serif\", color=\"white\""), ("fontsize=10, family=\"serif\", linespacing=1.5", "fontsize=10, family=\"serif\", linespacing=1.5, color=\"white\"")], "text": "The background asks for other changes: the texts, the outline and the Magdalena had to become light, or they would disappear. Changing a background is never only one line."}],
   "challenge": {"ask": "Draw only the basin of the Coello, the river of Ibagué and Cajamarca, filling the sheet.", "hint": "Right after `read_file`, keep only its rows: `rivers = rivers[rivers[\"basin\"] == \"Coello\"]`. Then the example rows have to change, the limits have to be those of the basin, and the lines can be thicker.",
     "edits": [("rivers = gpd.read_file(\"rivers-tolima.geojson\")", "rivers = gpd.read_file(\"rivers-tolima.geojson\")\nrivers = rivers[rivers[\"basin\"] == \"Coello\"]"), (".iloc[[0, 4857, 3557]]", ".tail(3)"), ("** 0.5 / 28", "** 0.5 / 12"),
      ("ax.set_xlim(-76.25, -74.40)\nax.set_ylim(2.80, 5.42)", "west, south, east, north = rivers.total_bounds\nax.set_xlim(west - 0.03, east + 0.03)\nax.set_ylim(south - 0.05, north + 0.12)"),
      ("""patches = [Patch(color=c, label=name) for name, c in colours.items()]
ax.legend(handles=patches, loc="upper left", bbox_to_anchor=(0.02, 0.80),
          frameon=False, prop={"family": "serif", "size": 10},
          handlelength=1.2, handleheight=1.0)
""", ""), ("Tolima Rivers", "Coello River"), ("Colour: the river that collects the water\\n\"\n         \"Thickness", "Thickness")], "text": "`total_bounds` gives the four edges of the shapes, so you don't have to look for coordinates. Change «Coello» for another basin and the map finds its own place."}},
]
