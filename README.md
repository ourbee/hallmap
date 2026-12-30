# HallMap

Exam seating arrangements, from top sheets to printable room sheets — built for exam-centre Officers-in-Charge.

Everything runs **locally in the browser**: PDFs are parsed on your machine, work is saved to the browser's local storage, and no data is uploaded anywhere.

Live at https://ourbee.github.io/hallmap/

## What it does

1. **Setup** — enter (or auto-fill) the exam centre profile and examination details.
2. **Rooms** — enter each room's capacity; optionally add bench data (number of benches × seats per bench). Where a room has fewer bench seats than its capacity, the benches set the limit. Add the number of bench columns to have the bench plan drawn as a picture of the room, and **Adjust columns** where the columns differ in benches or seats per bench. A blank CSV template can be downloaded, filled and re-uploaded.
3. **Import** — upload top-sheet PDFs. Each PDF may contain several subject sheets; each is detected separately, duplicate copies are ignored (also when the same file is uploaded again), sheets are listed by session, and every extracted field is editable before use. A scanned PDF can be run through OCR as a fallback, or a sheet can be typed in manually. Optionally upload the centre allotment letter: it fills in centre details and validates roll numbers against the allotted ranges.
4. **Arrange** — sessions are grouped automatically by date + session. One click allocates all students using as few rooms as possible, keeping each subject in a single room and splitting a subject across rooms only when capacity forces it (for ease of script collection). When a whole room fits into another's free seats, one button moves it. Move subject blocks between rooms, undo, lock rooms, and generate again. On the picture of the room, drag a line of seats sideways to swap it with another line of the same column. Rooms with bench data get a bench-level plan with a choice of **keep subjects together** or **mix subjects per bench** (neighbours sit for different papers, with an empty seat between them where there is room).
5. **Export** — per-room seating sheets in editable **Word (.docx)** and print-ready **PDF**, combined or as one file per room (ZIP). Rooms with bench data get a Bench Plan annex page: a picture of the room facing the whiteboard, with a roll number on every seat, where the bench columns are known (columns A, B, C from the left; benches A1, A2 … from the front), and a list otherwise. Roll numbers print either in full or grouped by roll-code prefix with short serials.

The **Data** menu saves everything to a backup file and restores it.

## Validation built in

- top-sheet stated count vs extracted roll count
- duplicate roll numbers across sheets in a session
- top-sheet centre code vs the active centre
- roll numbers outside allotment ranges
- session total vs total seats in the available rooms
- a room listed twice, without a number, or with fewer bench seats than its capacity
- room totals always reconciled against the session pool

## Development

```bash
npm install
npm run dev       # local dev server
npm run build     # production build in dist/
npm test          # seating logic checks, no sample files needed
npx tsx scripts/test-parse.mts    # parser harness against sample PDFs (local paths)
npx tsx scripts/test-export.mts   # export harness (writes test PDFs/DOCX)
```

## Deployment

Static output — deploy `dist/` anywhere:

- **Vercel**: import the repo; framework preset *Vite*; build `npm run build`, output `dist`.
- **GitHub Pages**: `npm run build`, publish `dist/` (asset paths are relative, so a project subpath works).

## Stack

Vite + React + TypeScript · pdfjs-dist (PDF text extraction) · tesseract.js (lazy OCR fallback) · docx (Word export) · jsPDF (PDF export) · JSZip (per-room bundles). No backend, no API keys.
