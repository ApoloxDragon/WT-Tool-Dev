# Design record: the GRAPH section (Basic view)

Status: **built and documented**. The user-facing description is [The graph](graph-guide.md); this page keeps the design decisions.

## What it does
A GRAPH section sits under the battle-type split. The user picks what to graph and, for the per-match choices, how to draw it. It draws on a canvas from the matches the tool already counted (repeats removed, pasted order).

- **Results:** wins vs defeats, win rate over time (rolling 20), running wins and defeats.
- **Per match:** RP, net SL, time, net SL per minute, RP per minute, each as a line, a moving average (last 10), a running total (not for rates), a histogram or a box plot.
- **By group:** wins and defeats per battle type, game mode, and the 10 most played maps.

The line under the graph gives n, min, max, mean, median and the sample standard deviation; the box plot adds Q1, Q3, IQR and outliers; the histogram adds the number and width of its classes. Histogram classes use Sturges (k = ceil(1 + 3.322 log10 n)), width c = A / k **not rounded**, and the last class runs to the maximum.

## Design decisions
- **Its own deferred bundle (`dist/graph.js`).** The graph code is about 7 KB gzipped. In the core bundle it would break the 32 KB core limit (the core gates the page becoming usable). Deferred, like the extras, it never delays Analyze; `main.js` only calls `setGraphMatches()` / `clearGraph()` if the bundle has loaded, and the bundle picks up an analysis that was done before it arrived.
- **Budgets.** First-visit text is under 64 KB gzipped (raised from 56 KB by the owner), the graph bundle under 10 KB.
- **Honest axes.** Axis bounds are whole multiples of a round step ("nice" scale), never the raw minimum, so ticks read -20,000, 0, 20,000…; negative values stay visible.
- **No spread operator on data.** `Math.min(...values)` throws on very large arrays; the code uses loops. A 300,000-match log draws in about 0.1 s.
- **Thinning keeps spikes.** When there are more than two points per pixel, each pixel column draws its lowest and highest value.
- **Redraws.** A `ResizeObserver` on the graph box redraws when its width changes for any reason (rotating a phone, the colour panel opening, text size); a `MutationObserver` redraws when theme colours change.
- **Privacy.** Everything is computed and drawn in the page. No network request, no storage, no markup built from log text (canvas drawing and `textContent` only). The `clientside` and `security` suites cover it, and the `graph` suite adds a hostile-name check.
- **Phone.** Option names are short enough for a 390 px box (a test checks it), axis titles wrap, group graphs are one row per group.

## Still open
1. Exported HTML reports do not include the graph.
2. The graph covers the current session, not the whole archive (the Advanced view has its own insight tables).
3. No hover or touch read-out of a single point yet; the numbers are in the line under the graph and in the canvas's text description.
