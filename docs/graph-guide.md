# The graph

Under the battle-type split the Basic view has a **GRAPH** section. It draws one graph at a time from the matches the site counted (repeats removed), in the order you pasted them. It appears after you click **Analyze**. Nothing is sent anywhere: the graph is drawn inside the page.

You make two choices: **What to graph** and **Graph type**.

## What to graph

**Results**
- **Wins vs defeats (count)** — two bars: matches won and matches lost.
- **Win rate over time** — the win rate of the last 20 matches, drawn match by match. A dashed line marks your overall win rate, so you can see when you were above or below it.
- **Running wins and defeats** — two lines that climb as the matches go by: wins in green, defeats in red. The gap between them is your lead.

**Per match** (one value for each match)
- **RP per match**, **Net SL per match**, **Time played (minutes)**.
- **Net SL per minute played** and **RP per minute played** — how fast a match paid, which makes short and long matches comparable. A match with no recorded time is left out of these (and the time views); the line under the graph then says "n = 296 of 300 matches".

**By group** (wins and defeats side by side for each group)
- **Results per battle type**, **Results per game mode** and **Results on top 10 maps**. Each group has a green bar (victories) and a red bar (defeats), the number at the end of each bar, and the share of matches won. Groups are sorted with the most played first; if there are more than ten, the ten most played are shown and the line under the graph says how many there are.

## Graph type (for the per-match choices)
The second box is only active for the **Per match** choices. The others have one fixed view.

| Type | What it shows | Use it to |
|---|---|---|
| **Line (match by match)** | One point per match, in log order | See streaks, spikes and drift |
| **Moving average (last 10)** | The average of the last 10 matches, with each match as a faint line | See the trend without the noise |
| **Running total** | The sum so far (not for per-minute rates) | See how much you have gathered in total, and when |
| **Histogram (classes)** | How many matches fall in each band of values | See what is typical and what is rare |
| **Box plot (quartiles)** | The middle half of your matches as a box, with the median, mean and outliers | Compare spread and spot extreme matches |

## The line under the graph
For every per-match graph the line under it gives:

**n** (how many matches), **min**, **max**, **mean**, **median** and **std dev** (standard deviation), in the unit of the graph. The box plot adds **Q1**, **Q3**, the **IQR** and the number of **outliers**; the histogram adds the number and width of its classes.

## How the numbers are worked out
- **Mean** — the sum divided by n. **Median** — the middle value (the average of the two middle ones when n is even).
- **Standard deviation** — the *sample* standard deviation (divides by n − 1). Roughly: how far a typical match is from the mean.
- **Quartiles** — Q1 is the value a quarter of the way up the sorted list, Q3 three quarters of the way, found by linear interpolation (the same as Excel's QUARTILE.INC). **IQR** = Q3 − Q1.
- **Box plot** — the box runs from Q1 to Q3, the line inside is the median and the diamond is the mean. The whiskers reach the furthest match that is within 1.5 × IQR of the box; a match beyond that is an **outlier** and is drawn as a small circle.
- **Histogram classes** — the number of classes is **k = ⌈1 + 3.322 · log₁₀ n⌉** (Sturges' rule). The width is **c = A ÷ k**, where A is the maximum minus the minimum, and it is **not rounded**. The first class starts at the minimum and the last class runs up to the maximum. A log where every value is equal gets one class.
- **Moving average** — the average of the last 10 matches (fewer if you have fewer than 10). **Win rate over time** uses the last 20.

## Good to know
- **Repeats are not counted.** The graph uses the same matches as the totals above it.
- **Only the current session.** The graph covers what you analyzed now (pasted logs plus imported summaries), not the whole archive.
- **Long logs are fine.** A very long line is drawn with the lowest and highest value of each pixel column, so a spike never disappears; the note says so when it thins the drawing. Hundreds of thousands of matches draw in a fraction of a second.
- **It follows your colours and the screen.** Change a colour or the window size (or turn your phone) and the graph redraws.
- **Printing.** The graph is part of a printout; the two boxes that choose it are not.
- **Not in exported reports.** The **Export HTML** report does not contain the graph (yet).
- **Screen readers.** The graph has a text description that repeats the numbers from the line under it.

## Phone
On a phone the two boxes stack, the labels are larger and long axis titles wrap onto two lines. The group graphs are drawn top to bottom, one group per row, so the names stay readable.
