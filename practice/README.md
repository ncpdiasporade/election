# NCP Diaspora Alliance Germany election portal test environment

A static bilingual test environment on GitHub Pages. It shows the voting journey with sample data, from setup to the count and final test results.

## Try it

1. Select **Set up a test election**, then **Open super admin workspace → Load test data**. To test importing, download the two sample PDFs and upload them separately. Add 3 to 5 distinct sample observer addresses, one per line.
2. Check the setup and select **Start test voting**. The default window is 30 minutes. The test administrator can end it early.
3. Select **Open test ballot** in the same tab. Select **Use test invitation** to fill the sample username and password, then sign in. Each invitation expires 10 minutes after voting opens or once redeemed. A voter already signed in may submit until voting closes.
4. Choose one candidate per position, agree to the notice, review your choices and submit. Change between **English** and **বাংলা** at any step. The receipt can open the next fictional invitation.
5. In the same tab, open **Live count** to see candidate totals. End voting and publish test results from the admin page. Select **Open observer view** to check the read-only view.

Refreshing resets the test. Voter and candidate lists, sample invitations, and counts stay only in the open tab. The only browser storage used is the language preference for that session. The disclosure shows how the proposed named email delivery would be explained to a voter. Actual voter sign-in, email, and a count shared across devices require a private server-side service.

## PDF imports

Use text PDFs that follow the downloadable examples. Keep one row per person and repeat the same column header on each page. The importer supports PDFs up to 5 MiB, 40 pages and 1,000 data rows. Export from a spreadsheet as a PDF with selectable text. Scanned PDFs, password-protected PDFs and files with invalid or duplicate rows are rejected. Use only sample records in the test environment.

## Review locally

Serve the election portal directory, then open `http://localhost:8123/practice/`. When serving the main website repository, the practice page is at `http://localhost:8123/election/practice/`.

```sh
python3 -m http.server 8123 --bind 127.0.0.1
```

From the practice page, follow **Live count** in the same tab to open `live/` and see the current test count.

## July Uprising illustration

The home page uses a low-opacity editorial illustration of the Central Shaheed Minar gathering in Dhaka on 2 August 2024. ImageGen restyled the existing photograph as screen-print artwork, then the site copies were resized to WebP. The illustration is licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). [Original photo by Nahidhasan027](https://commons.wikimedia.org/wiki/File:Protest_in_Bangladesh_07.jpg).
