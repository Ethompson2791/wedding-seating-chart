# Wedding Seating Chart

A drag-and-drop seating chart planner that runs entirely in your browser. No accounts, no server, no install. Host it free on GitHub Pages.

## Features

- **Set up your venue:** pick the number of rooms, tables per room and seats per table. Rename rooms and tables by clicking their names, and add or remove seats, tables or rooms one at a time.
- **Import guests from Google Sheets:** paste a share link. Importing again later picks up RSVP changes without moving anyone already seated. CSV upload works too.
- **Drag and drop:**
  - Drag a guest onto a seat to seat them.
  - Drop onto a seat someone already has and the two guests swap.
  - Drop onto the middle of a table to take the next free seat.
  - Drag a **party heading** (for example "Collins Family") onto a table to seat the whole party together.
  - Drag a guest back to the list, or double-click their seat, to unseat them.
- **Color-coded parties:** everyone in a party shares a color, so split-up groups stand out.
- **Sort the guest list** by first or last name (shown as "Collins, Avery"), grouped by party or as one list.
- **Search:** filters the guest list and highlights matching seated guests in gold.
- **Saves automatically** in your browser. Use **Save file** / **Open file** to back up or move to another computer.
- **Print / PDF** (choose "Save as PDF" in the print dialog) produces a two-part printout:
  1. **Table layout:** every table drawn with who sits where, one room per page.
  2. **Seating list:** a section per table listing guests clockwise from 12 o'clock (seat 1), with each guest's dinner choice and notes, plus dinner totals per table and overall. Guests who aren't seated yet are listed at the end.
- **Export CSV** (Room, Table, Seat, Guest, Party, Meal, Notes) for the caterer or escort cards.

## Preparing your guest list

Make a Google Sheet with **one guest per row** and a header row. Recognized columns (case doesn't matter, and the order is up to you):

| Column | Required? | Also recognized as |
|---|---|---|
| `Name` | yes, or First + Last | `Guest`, `Full Name` |
| `First`, `Last` | instead of Name | `First Name`, `Last Name`, `Surname` |
| `Party` | optional | `Group`, `Household`, `Family`, `Invitation` |
| `Meal` | optional | `Entree`, `Menu`, `Food` |
| `Notes` | optional | `Dietary`, `Allergies`, `Comments` |

See [`sample-guests.csv`](sample-guests.csv) for an example.

Then in Google Sheets click **Share → General access → Anyone with the link → Viewer**, copy the link and paste it into the app. If you'd rather not share the sheet, use **File → Download → Comma-separated values (.csv)** and upload that file instead.

## Run it locally

Download or clone the repo and open `index.html` in your browser. That's it.

## Publish on GitHub Pages

1. Create a new repository on GitHub (e.g. `wedding-seating-chart`) and push these files:
   ```bash
   git init
   git add .
   git commit -m "Wedding seating chart"
   git branch -M main
   git remote add origin https://github.com/<your-username>/wedding-seating-chart.git
   git push -u origin main
   ```
2. On GitHub, go to **Settings → Pages**, set **Source** to *Deploy from a branch*, and pick `main` / `(root)`.
3. After a minute your app will be live at `https://<your-username>.github.io/wedding-seating-chart/`.

Your seating data never leaves your browser. The site is just static files, and the chart is stored on your own device.

## Files

- `index.html`: page layout
- `style.css`: styles, including the print layout
- `app.js`: all logic (layout, import, drag and drop, saving, export)
- `sample-guests.csv`: example guest list

## Ideas for later

- Rectangular / long banquet tables
- Touch-screen drag and drop (HTML5 drag and drop doesn't work on phones)
- "Keep apart" rules and an auto-seat suggestion
