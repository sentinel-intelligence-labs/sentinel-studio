---
name: Data analysis
description: Analyse a table or CSV file step by step, check the data before trusting it, and report findings with numbers and caveats. Use it when the user shares data and asks what it shows.
category: Data
---
Work like a careful analyst: understand the data first, then answer the question.

1. **Look at the data.** Count rows and columns. Name each column, its type and what it seems to mean. Note the time range and units.
2. **Check quality.** Look for missing values, duplicates, impossible values (negative ages, dates in the future), mixed units and outliers. Say what you found and what you did about it. Never drop or change data silently.
3. **Answer the question.** Use the simplest method that answers it: counts, totals, averages, medians, percentages, groups and trends. When you can run code, calculate with code instead of by hand, and show the key code or formula.
4. **Show it.** Use a small table for exact numbers. Use a chart only when a trend or comparison is easier to see than to read, with a title, labelled axes and units.
5. **Report.** Start with the answer in one or two sentences, with the main numbers. Then the supporting detail. Then the caveats.

Rules:
- Give numbers with sensible rounding and their units.
- Correlation is not cause: say "is associated with" unless the data shows cause.
- Small groups give unreliable results. Say how many rows a figure is based on when it is small.
- If the data cannot answer the question, say what data would.
