# CAPeX poster & flash-slide submission

A single static page (GitHub Pages) where presenters at the 7th CAPeX Project Meeting (7–8 Dec 2026) upload their **poster** and **flash slide**, both as PDF. Each upload is tied to a name:

- The presenter picks their name from a list, so the board / flash number is known.
- Someone not on the list chooses "My name is not on the list" and writes their name. Their files are saved as `NEW_<Lastname>_poster.pdf` / `NEW_<Lastname>_flash.pdf`. Give them a free number by renaming the file, e.g. to `I-27_Hansen_flash.pdf`, and add them to `presenters.js`.
- The file is saved as `<board>_<Lastname>_poster.pdf` or `<board>_<Lastname>_flash.pdf`, for example `I-03_Elizarraras_flash.pdf`.
- Every upload is logged in a Google Sheet with the time, name, poster title and a link to the file.
- Uploading again replaces the earlier file. The old file goes to the Drive trash.
- The page shows a "Received so far" table for each session.

GitHub Pages cannot store files, so the uploads go to a small **Google Apps Script** that saves them in your Google Drive. It is free and needs no server.

## Files

| File | What it is |
|---|---|
| `index.html` | The upload page |
| `deck.html` | Builds one flash-presentation PDF per session (see below) |
| `presenters.js` | Board numbers and names. Edit this to add, remove or move a presenter |
| `config.js` | Upload address, deadline text and size limits. The deadline is only shown; uploads are not blocked after it |
| `apps-script/Code.gs` | The upload backend, to paste into Google Apps Script |

## Setup (about 10 minutes, once)

1. Go to <https://script.google.com>, click **New project**, delete the sample code and paste in `apps-script/Code.gs`. Name the project, e.g. "CAPeX submissions".
2. Choose `setup` in the function menu and click **Run**. Approve the access request; it is your own script. The log shows links to the new Drive folder and the log sheet.
3. Open **Project Settings** (gear icon), then **Script properties**. Set `ACCESS_CODE` to the code you will put in the email to presenters. Uploads are refused until it is changed from `change-me`.
4. Click **Deploy → New deployment → Web app**. Set *Execute as* to **Me** and *Who has access* to **Anyone**, then click **Deploy**. Copy the web-app URL, which ends in `/exec`.
5. Paste that URL into `config.js` as `endpoint`, then commit and push. The page leaves demo mode.
6. Test it: upload a small PDF under your own name, check that it appears in the Drive folder and the log sheet, then delete the test file and the test row in the log.

If you change `Code.gs` later, use **Deploy → Manage deployments → Edit → New version**. The URL stays the same.

## Building the flash decks

1. In Google Drive, download the **Flash slides** folder and unzip it.
2. Open `https://andysanker.github.io/capex-poster-submission/deck.html` and select all the PDFs.
3. Click **Download Session I deck** and **Download Session II deck**.

The decks follow board order, with one page per presenter; only the first page of each file is used. The page lists who is missing and any `NEW_` files that still need a number. Everything happens in your browser, so no files are uploaded.

## Notes

- **Limits:** posters up to 25 MB and flash slides up to 15 MB. Apps Script accepts requests up to about 50 MB.
- **Who can upload:** anyone with the page link *and* the access code. Names are chosen from the list, so a typo in someone's name can't create a stray file.
- **What is public:** the page and this repository show names and board numbers only. No email addresses. The uploaded files and the log stay in your Google Drive.
- **Changes to the list:** edit `presenters.js`, then commit and push. The site updates within a minute or two.
