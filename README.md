# CAPeX poster & flash-slide upload

A single static page (GitHub Pages) where presenters at the 7th CAPeX Project Meeting (7–8 Dec 2026) write their name and upload their **poster** and **flash slide**, both as PDF.

- Files are saved as `<Last>_<First>_poster.pdf` and `<Last>_<First>_flash.pdf`, e.g. `Hansen_Soren_flash.pdf`.
- Every upload is logged in a Google Sheet with the time, name and a link to the file.
- Uploading again under the same name replaces the earlier file. The old file goes to the Drive trash.
- There is no deadline check. Uploads stay open until you stop the web app.

GitHub Pages cannot store files, so the uploads go to a small **Google Apps Script** that saves them in your Google Drive. It is free and needs no server.

## Files

| File | What it is |
|---|---|
| `index.html` | The upload page |
| `deck.html` | Builds one flash-presentation PDF per session (see below) |
| `config.js` | Upload address, deadline text and size limits |
| `apps-script/Code.gs` | The upload backend, to paste into Google Apps Script |

## Setup (about 10 minutes, once)

1. Go to <https://script.google.com>, click **New project**, delete the sample code and paste in `apps-script/Code.gs`. Name the project, e.g. "CAPeX submissions".
2. Choose `setup` in the function menu and click **Run**. Approve the access request; it is your own script. The log shows a link to the new Drive folder.
3. Click **Deploy → New deployment → Web app**. Set *Execute as* to **Me** and *Who has access* to **Anyone**, then click **Deploy**. Copy the web-app URL, which ends in `/exec`.
4. Paste that URL into `config.js` as `endpoint`, then commit and push. The page leaves demo mode.
5. Test it: upload a small PDF under your own name, check that it appears in the Drive folder and the log sheet, then delete the test file and the test row in the log.

If you change `Code.gs` later, use **Deploy → Manage deployments → Edit → New version**. The URL stays the same.

## Building the flash decks

1. Open `https://andysanker.github.io/capex-poster-submission/deck.html`.
2. Paste the running order for Session I and Session II, one name per line. The numbered lists from the presenter email work as they are.
3. In Google Drive, download the **Flash slides** folder, unzip it and select all the PDFs.
4. Click **Download Session I deck** and **Download Session II deck**.

Slides are matched to names by last name, and only the first page of each file is used. The page lists who has no slide yet and any files that matched no name. Everything happens in your browser: no files are uploaded, and the pasted lists are kept only in that browser.

## Notes

- **Limits:** posters up to 25 MB and flash slides up to 15 MB. Apps Script accepts requests up to about 50 MB.
- **Who can upload:** anyone with the link. The files and the log stay in your Google Drive.
