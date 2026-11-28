# Source monitor snapshots

This folder is written by the daily source monitor (`scripts/monitor.ts`,
`.github/workflows/monitor.yml`). Each official source page has two files:

- `snapshots/<name>.txt`: the page's main readable text the last time it was saved
- `snapshots/<name>.json`: its address, a fingerprint, and the date it was saved

You don't need to edit these. To test the monitor, you can change a line in a
`.txt` file (see the README's "Source monitor" section): the next run will see a
difference and open a pull request.
