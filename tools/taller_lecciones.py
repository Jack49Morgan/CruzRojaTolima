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
]
