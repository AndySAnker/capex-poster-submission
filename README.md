# CAPeX poster & flash-slide upload

Upload page: <https://andysanker.github.io/capex-poster-submission/>

Presenters at the 7th CAPeX Project Meeting (7–8 Dec 2026) write their name and upload their **poster** and **flash slide**, both as PDF. Nothing else is asked, and there is no deadline check.

Behind the scenes, everything lands in the organiser's Google Drive (private; share the folder with your co-organiser):

```
CAPeX poster submissions 2026/
  Posters/                                       Hansen_Soren_poster.pdf ...
  Flash slides/                                  Hansen_Soren_flash.pdf ...
  Flash presentation – Monday (Session I).pdf    Monday's flash slides, in running order
  Flash presentation – Tuesday (Session II).pdf  Tuesday's flash slides, in running order
  CAPeX posters – organisers                     (Google Sheet)
    Uploaded?         everyone in the plan, per day, with ✓ or Missing for poster and flash slide
    Updated schedule  only the people who have uploaded, numbered per day, with links
    Plan              day and order for each presenter – edit to move or add people
    Log               every upload
```

Everything refreshes automatically every 5 minutes. Uploading again under the same name replaces the earlier file.

## Files

| File | What it is |
|---|---|
| `index.html` | The upload page |
| `config.js` | Upload address, deadline text and size limits |
| `apps-script/Code.gs` | The Google Apps Script backend. The session plan (`PLAN`) is left empty here on purpose; the live copy in Apps Script holds it |

## Running it

- **Someone uploaded under a name that isn't in the plan:** they are added to the Plan tab automatically, at the end of the day with fewer presenters. Change the session (I = Monday, II = Tuesday) or order there to move them.
- **Someone with several posters:** they add a number to their name, e.g. last name "Jakobsen 1", "Jakobsen 2", "Jakobsen 3" (same number on a poster and its flash slide). The uploads are grouped at that person's place and shown one after another as (1), (2), (3) in the schedule and the presentation.
- **Moving someone:** change their session or order in the Plan tab.
- **Refreshing now:** in Apps Script, choose `refresh` and click Run.
- **Closing uploads:** in Apps Script, go to Deploy → Manage deployments and archive the web app.

## Setting it up again (e.g. next year)

1. At <https://script.google.com>, create a new project and paste in `apps-script/Code.gs`. Fill in `PLAN` with `[session, order, first name, last name]` rows.
2. Choose `setup` and click Run. Approve the access request: click **Advanced**, then **Go to … (unsafe)**, tick all the boxes and click **Continue**. The warning appears because it is your own, unreviewed script.
3. Go to Deploy → New deployment → Web app. Set *Execute as* to **Me** and *Who has access* to **Anyone**, then copy the `/exec` URL into `config.js`.

If you change `Code.gs` later, the 5-minute refresh uses the new code straight away. The upload part (`doPost`) only changes after Deploy → Manage deployments → Edit → New version.

## Notes

- **Limits:** posters up to 25 MB and flash slides up to 15 MB.
- **Flash presentations:** the first page of each flash-slide PDF is used.
- **Who can upload:** anyone with the link. Files, names and the plan stay in the organiser's Google Drive. This repository holds no participant data.
