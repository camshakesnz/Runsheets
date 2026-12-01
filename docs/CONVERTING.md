# Converting client runsheets to the preferred layout

Runsheet Display can read most runsheets as they are: it finds the heading row and treats every column as a detail. Try loading the client's file first.

Convert a runsheet when it:

- spreads one item over several rows (e.g. a time row with notes rows underneath)
- has several days or rooms side by side, or stacked on one sheet
- keeps cues in merged blocks or text boxes, or is a Word/PDF document instead of a spreadsheet

## With Claude

Attach the client's runsheet (Excel, Google Sheets export, PDF or Word) and `templates/Runsheet_Template.xlsx`, then paste:

> Rebuild this runsheet in the layout of the attached Runsheet_Template.xlsx, as an .xlsx file.
> - Row 1 headings: Time, Length (mins), Item, then one column per department that appears in the original (e.g. Who, Audio, Video, Lighting, Stage, Notes). Drop departments that have nothing in them.
> - One row per runsheet item. Merge any notes that were spread over several rows into that item's cells.
> - Section dividers (e.g. PRE-SHOW, DINNER) go on their own row with only the Item cell filled.
> - Time as the scheduled start time, Length as whole minutes. If the original gives only start times, work out the lengths from the next start; if it gives only lengths, keep the first start time and add the lengths.
> - Keep the client's wording for item names and cues. Don't invent cues. If something is unclear, leave the cell blank and list the question at the end of your reply.
> - Everything on the first tab; no merged cells in item rows.
> - Afterwards, list anything you changed or weren't sure about.

Before the show, open the result in Runsheet Display and step through it with the original next to you.
