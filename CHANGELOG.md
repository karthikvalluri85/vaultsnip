# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.15.1] - 2027-01-02

### Added
- **Blur text in charts covers SVG charts, pictures and embedded reports**, not only charts drawn on canvas. The words of an SVG chart are taken from the page itself, so new or moved text is hidden in the same frame. A report in a frame, from any site, is read from a screenshot of the tab, and takes no clicks or scrolling while the blur is on, so nothing unread can be scrolled into view. Charts shown full screen or in a dialog stay covered.
- **Areas of very small text are a finding to review.** A dashboard shown as a thumbnail has text three or four pixels tall, which the readers partly miss; the check now says so, and **Hide everything uncertain** covers the whole area. The text finder also looks at the picture twice as large, so most such text is masked to begin with.
- The extension says so when a page cannot be blurred (browser pages, the stores, the PDF viewer): a red mark on its button.

### Changed
- **Saved files no longer carry the original file name**, which can name a client or a person: *screenshot-masked.png*, and *screenshot-1*, *-2*… in a batch, whose list says which is which. The receipt shows the new name.
- **Reloading or closing the page asks first** while a picture is open.
- The extension needs Chrome or Edge 116 or later, its policy allows no connection outside the package, and the licences travel with it.

### Fixed
- **Picking a saved policy takes effect.** The fields changed but the masks did not, and the strip stayed green. It now asks to be re-applied, as typing does, also when the change comes while the check is running; the next picture keeps the policy that is picked.
- **No green strip when an on-device check could not run.** The strip says which, and **Check again** tries it once more.
- **A number read in two pieces is hidden in one.** Of "+27.8%" read as "+27" and ".8%", the 8 between them stayed readable.
- **Initials and endings of a name are hidden with it** ("Florence Wiegand **V**", "Aaron **J.** …", "… **Jr.**"). They stayed readable as harmless single letters.
- **A reading too short for its line no longer vouches for it.** "+6.4% vs PY" read as "H", a safe letter, stayed readable.
- **The chart blur is never see-through.** On a chart drawn without a background, or at a chart's edge, letters showed faintly through it. Light text on a dark page is read there too.
- **Chart blur boxes sit right on stretched charts and charts with a border**, and a chart read again after a change is checked a second time, as on the first run.
- **A text reader that never starts is restarted**, in the app and in the chart blur, instead of leaving the picture or the chart waiting for ever. If the unread-text check cannot run, the chart stays hidden.
- Cancelling the page question of a PDF opens nothing (it opened page 1).
- "2!" read in the middle of a safe word ("internal") is no longer a finding.
- **Blur text in charts: no chart is counted as blurred before it was read.** A chart whose pixels the page does not give away (WebGL, or one holding a picture from another site) is read from a screenshot, so one further down the page was skipped, left readable and still counted. It is now hidden until you scroll to it and it has been read, and the badge says how many are hidden.
- **Such a chart is masked again when its data changes.** The change was never noticed. While one is on screen, the extension now compares a screenshot of the tab with the last one about once a second, in memory on the device.
- **Charts that appear after the blur started are masked too** (another report page, a filter, a late load): hidden as they appear, then read.
- **A chart drawn again while it was being read is read again.** The newer drawing was taken for the one that had been read.
- **A name beside a number is no longer drawn back into the masked image.** *Replace numbers* invents the digits and draws the letters around them as they were, so a campaign ("bf_koelpin_50"), a handle ("@bradford22"), a web address or a spreadsheet formula showed the name it was hiding, and the check still passed. Only units, months and safe words may now stand beside an invented number; anything else is a grey box. In the replica, every word of such a code is replaced, not only the first.
- **A name is hidden whole, or not at all.** On a faint, busy or blurred background the reader can read a name in pieces ("A", "ro", "n" for "Aaron"); the pieces that looked harmless stayed readable on either side of the mask, and the check passed. A mask over words now grows along its line to the next space.
- **A row of decimals with its total ("12.4 15.1 27.5") no longer breaks the masked image.** Copy, download and the receipt stopped with an error, and a batch stopped at that file. An image that cannot be finished in a batch is now held back and the others go on.

## [0.15.0] - 2027-01-01

The check asks about what it cannot judge. Before, a picture could turn green with a working QR code, a column of birth years or a customer called "Target" still readable. Found on the device like everything else: no new download, stored file, permission or request.

### Added
- **QR codes, year-like values and names made of safe words are findings to review** (`web/lookagain.js`). A QR code is found by its three corner squares (its contents are never read). A number from 1900 to 2099 is asked about when it stands among values, under a header such as *Birth Year* or *Headcount*, or alone and large on a card; years under *Year*, in date order or beside a month are left alone. Safe words are asked about in a table column headed *Customer*, *Owner*, *Account Manager* and the like. A whole column is one finding. Nothing is masked on its own: mask it, blur over it, or keep it at that spot. Batch mode holds such a picture back, and the desktop app does not copy it, until it is settled.
- **"Have you looked it over?"** The first quick **Copy masked image** or **Download** shows the masked image itself and asks. Once per picture, and once more if the yes was given before the deeper checks had finished.

### Changed
- The green strip says **No readable text found** instead of *Looks clean*, and asks you to check names, years and QR codes yourself.

### Fixed
- **A year-like number you chose to mask is replaced by another number.** It was "replaced" with itself, because years are labels elsewhere.
- **A box drawn by hand is never left as it was in the replica.** Its content could pass for a chart's shape, a QR code above all. A hidden QR code is blurred over whole.
- **The offline cache picks up new releases.** The service worker served the reader's program and the on-device AI runtime from its cache for ever; those files change between releases, so a returning visitor could keep an old reader after an update. They are still served from the cache at once, and fetched again in the background, so the next visit has the new ones.
- **Desktop app: the clipboard gets the masked image whenever the check turns green**, also after *Hide everything uncertain* or resolving the findings by hand, not only when it passed on its own (once per picture). The hotkey also closes an open receipt dialog before the new crop screen.
- **The extension package no longer carries the site's own files** (the Power BI, Tableau and Excel pages, the sitemap, robots.txt and the offline cache script).
- **Blurring a chart no longer asks for the check again.** A blur (drawn, from *Blur all charts* or from *Blur chart shapes too*) never changes which text is masked and never shows more, so a check that passed still holds; the receipt and replica stay one click away. Removing a blur returns the picture to exactly what was checked, so that needs no re-check either.

### Added
- **Desktop app** (`desktop/`): the web app in a window of its own, with a system-wide hotkey (Ctrl+Alt+V; Control+Option+V on a Mac) that takes a screenshot of the primary screen, opens the crop screen on it, and puts the masked image on the clipboard once the check passes, with no click. Closing the window keeps it in the tray. A Tauri 2 shell of about 150 lines of Rust (`xcap` for the screenshot); the page is `web/` unchanged, served from the app, so nothing is contacted. Built by the new *Desktop app* workflow for Windows, macOS and Linux (unsigned). `web/app.js` gained a small bridge (`isDesktop`) and the start screen a *Snip the screen* button and the hotkey, shown only inside the app. Described in PRIVACY.md and THIRD_PARTY_NOTICES.md.

## [0.14.0] - 2026-11-04

The first masked image in seconds, a paste-first start screen, a strip that says where the image stands, and pages that say the job in plain words. Nothing new is read, sent or stored: what is read in the end is the same as before; it is shown sooner.

### Added
- **First masks in seconds.** The two 1.5× reading passes run first and the masked image is shown, and can be copied or downloaded, as soon as they finish. The 3× passes for small print, the on-device name check, the unread-text check and the six-pass re-scan then run on, in the background, and only add masks; choices made meanwhile (a box switched off, one drawn) are kept. On the bundled sample on a 2-core machine the first masks show after about 7 s instead of 23 s, and the whole run still ends at the same time.
- **A status strip** at the top of the side panel, with one line on where the image stands (reading, quick mask ready, checking, looks clean, N to review, N still readable) and the two actions most people came for, **Copy masked image** and **Download**, without opening the preview dialog. A light band passes once over the picture when the first masks land (not with reduced motion). The pre-flight panel keeps every finding and the receipt and replica stay behind **Receipt or replica…**.
- **Blur chart shapes too.** Once the picture is read and checked, the charts on it are found on the device and one click blurs them all (the same as *Blur all charts*), offered where the next step is shown, since chart shapes are the one thing masking leaves readable.
- **Second visit instant, works offline.** A service worker keeps the app's own files (the page and its scripts, the reader's program and WASM cores, the on-device AI runtime) in the browser's cache, same site only; never an image, a result or anything read from one. The language file and the AI models are not kept there a second time: the reader and the AI already keep their own copies. Described in PRIVACY.md. Not in the extension, whose files are already local.
- **Pages for the jobs people search for:** `power-bi.html`, `tableau.html` and `excel.html`, plus `robots.txt` and `sitemap.xml`, each a short page that names the job and opens the app.

### Changed
- **The start screen is the paste target.** The page opens on "Blur sensitive text in any screenshot. Free, offline, in your browser." with the drop and paste area first, three steps (paste, look, copy), and the sample behind a second button. The page title, description and social cards, the README, the store listing, the Hugging Face Space and the extension's description say the same job in the same words; the replica is the step after copying, not the headline.
- The preview dialog's button is **Receipt or replica…**, and building the replica is **Make it look real (replica)**.

## [0.13.1] - 2026-11-01

Fixes from a tester's run of 14 hard screenshots: dates on chart axes, a dense table that would not finish, and blank or garbled spots in the replica.

### Fixed
- **Dates in the replica are dates.** Every date on a page moves back by the same made-up number of months (1 to 5), in its own format: "Nov 2025" → "Jul 2025", "2026-05-01" → "2026-01-01", "10/30/2026" → "6/30/2026", "11-25" → "07-25", "Oct 1, 2026" → "Jun 1, 2026", so an axis of dates stays in order with even steps. A day beside a month name that stays readable ("Oct" · "31,") becomes another real day, and times stay real times ("07:42" → "19:05"). Before, dates were scaled like amounts (into "15/18/2026") or replaced by words.
- **Slanted axis labels.** A rotated date the page reader read in pieces is read again whole by the second reader and replaced whole, along its slant, at its size; a label the text detector cut in two is joined first, and a year cut short by the crop ("Oct 1, 202") is completed from its neighbours.
- **A dense table no longer stops.** A 1366×1600 table of 9-pixel text was read at 3× (20 megapixels) in one go; the reader reported no progress for over 30 seconds while laying it out, and the watchdog ended it twice ("it stopped responding twice"). Large passes are now read in overlapping strips, side by side when readers are free, and the watchdog allows more time for bigger pictures. On a 2-core machine that table now finishes in about 2½ minutes.
- **No more blanks where the second reader read the text.** Bar labels on a dark chart, a percentage in a donut slice and similar text the page reader missed were cleared and left empty. What the second reader read stays on the device with its mask, and the replica puts a made-up value of the same kind there.
- **Checkboxes and sparklines stay.** The text detector took filter checkboxes and KPI sparklines for text, and the replica erased them. A checkbox (a letter-sized square, its four sides drawn, empty or filled) and a chart line (one to three thin strokes crossing the box, each column crossed once) are left as they are; a word or a digit in an outlined box is not.
- **Codes and paths no longer show the hidden name.** "bf_koelpin_50" became "bf_koelpin_62": only its digits changed. Letters inside numbers, codes and paths that are not safe words now become a plain word, the same one wherever they appear on the page.
- **Bold KPI values stay bold** when their box reaches into the line below (the weight is measured on the main line only).
- **Fewer odd replacements.** Values two columns apart read as one ("$48,626 7/22/2026") are replaced column by column; an email read in two pieces is one address; a title stays a title ("Ms." → "Dr.", not "Ox."); a made-up name never repeats the word beside it ("West West Mckenzie"); an ID keeps the prefix its column shares ("INV-", "EMP-") and its length; row numbers (1, 2, 3… down a column) are no longer masked; plain words inside a column masked whole stay; rating stars read as "%%%%%" are no longer masked; a misread axis tick takes its scale's value; and common report words (People, Start, Base salary, Win rate, USD, Excel…) are on the safe list.

### Removed
- **German, French and Spanish dashboards** (added in 0.12.0). On a French test dashboard, report labels were masked, made-up amounts came out in English formats and axis dates were garbled, so these languages are out until they meet the same bar as English. Gone with them: the *Language of the dashboard* choice and automatic recognition, the German, French and Spanish reader files, and the replica's language-specific names and words. Text in another language is read as English, so its words are masked as unknown: more is hidden than needed, never less.

### Fixed
- **Bold text stays bold in the replica.** Whether the original was bold was judged by how much of its box the ink filled, against a fixed figure that almost no word reaches, so bold titles, headers and KPI values were redrawn in the regular weight. The fill is now set against the same text drawn on the device at its size in both weights, and the nearer one wins: on 2,160 test renderings (6 fonts, 3 colour schemes, 10 to 32 px) 96% get the right weight (before: every bold one was wrong).
- **Axis ticks are no longer read as digits.** A one-pixel tick mark under a bar was read as "1" or "0", masked, and the replica drew a small made-up digit there. Readings one pixel wide and under half the page's text height, read without confidence, are dropped.
- **Fewer findings on safe labels.** The check re-read "pts" as "ots" and part of "internal" as "teal", and the sample's "UK" (which the second reader had read as UK) as "V1"; "Hide everything uncertain" then replaced them with made-up text ("Ox1", "sea"). A re-reading made of a confidently read safe word's own letters, or one letter off, on its line and within its width, is that word read in part; a spot the second reader read confidently as safe words, re-read as something of about the same length, is that label read differently. The first never applies to a reading with a digit; the second only where the first reader read nothing and the second reader read only safe words. On the 20-dashboard test set: findings 27 → 22, and the same sensitive text left readable as in 0.12 (0.25% of its area; 5 of 1,780 words with readable letters). Median time 39 s → 36 s.

## [0.12.1] - 2026-11-01

### Changed
- **The check no longer says "Pass".** When it finds nothing, the review screen says **Nothing found** and asks for a last look: "It can still miss something: look over the masked image (Zoom 2×) before you share it." The status line and the receipt say the check found nothing readable, never that nothing readable is left: the check can miss what neither reader saw, and the last look is the user's.

## [0.12.0] - 2026-10-31

Dashboards in German, French and Spanish, half the false alarms, charts in greys found too, large screenshots read at a legible size, and a measure of what is actually still readable. On the English test set the leaked area fell from 0.31% to 0.25%, and words with readable letters from 9 to 5.

### Added
- **German, French and Spanish dashboards.** With *Language of the dashboard* on *Automatic* (the default), the first words are read in English and, when they are German, French or Spanish (by their short words, accents and report vocabulary), the picture is read with that language's file (tessdata, 0.7 to 2.1 MB, from this site, loaded only when needed). That language's report words stay readable like the English allowlist, accented and elided words ("année", "d'affaires") are looked up whole, the name check no longer takes capitalised nouns ("Kunde", "Monat") for names, and the replica's made-up names, companies, places and words are in that language ("Ventes par région" gets French towns). A language can also be chosen, and a saved policy remembers it. On 6 generated dashboards per language, 4 of 518 French, 3 of 637 German and 4 of 800 Spanish upright sensitive words kept more than 15% of their letters readable (English: 5 of 1,780); safe words masked anyway: 16%, 14% and 5% (English 10%).
- **A second leak measure: letters still readable.** A word's box is taller than its letters, so the box measure counted an empty strip above a fully hidden name as a leak. The benchmark now also counts a word exposed only when more than 15% of the pixels of its letters are uncovered, and names them (`--list`). On the English test set: 15 of 1,852 words by box (0.81%), 5 of 1,780 upright words by letters (0.28%).

### Changed
- **Fewer false alarms.** A digit or two read from a chart where neither reader saw any text, at least a line away from every mask (or far taller than the page's text), is set aside instead of raised as a finding; the review screen counts them and shows them on request ("Review them too"). Next to a mask such a reading stays a finding. Check findings on the test set: 53 → 27, with no more sensitive text left readable.
- **Blur all charts finds charts drawn in greys**, by how their bars and areas stand out from the panel they sit on.
- **Large screenshots are read at up to 9 megapixels** (was 4.8): a 2x full-page capture had been read at a third of its size, and small labels went unread and unmasked. When a picture is still read at under 60% of its size, the review screen says so and suggests cropping it.
- **Axis numbers in the replica stay one even scale more often:** every tick in the axis's column takes the scale, whatever its own width (a tick read with its tick mark is wider), left-aligned axes are recognised, and an axis that crosses digit counts (0 to 9,000, or to 1,000,000) gets a nearby round scale instead of unrelated numbers.
- **A confidently read lone digit at a number's end grows to the whole number** ("1%" read off "−23.1%").
- **Fewer leaks:** a reading of symbols only ("=" or "-" for a word squeezed against a bar) no longer accounts for the text under it, so the unread-text check masks it; a text detection that does not finish alongside the reading runs again on its own.
- **Faster:** the text detector runs while the reader reads. Median time on the test set, drop to end of check: 40 s → 39 s on a 2-core machine, with larger screenshots now read at a higher size.

## [0.11.0] - 2026-10-31

Less sensitive text left readable, findings you can judge at a glance, every chart blurred in one click, a private benchmark on your own screenshots, and faster reading. On the 20-dashboard test set the leaked area fell from 0.72% to 0.31%.

### Added
- **Blur all charts.** One click on the review screen finds the charts on the picture, on this device (bars, lines, slices, map shading and gauges are drawn in colour; text, tables and panels are not), and blurs them all. Each area can be clicked away like one drawn by hand.
- **A close-up of each finding.** Every finding of the check shows the image as it would be shared, outlined, with what is around it. Numbers and IDs come first, then words, and findings where neither reader saw any text ("Probably a chart mark") last; they are still findings. With a finding focused, M masks it and S or K keeps it, and focus moves on to the next.
- **A private benchmark on your own screenshots.** `npm run bench:real:label` opens a labeller on 127.0.0.1 for the screenshots in `.bench/real/` (git-ignored): drag a box over each sensitive item, and `npm run bench:real` scores masking on them with the same measures. Nothing leaves the computer.

### Changed
- **Fewer leaks.** A mask grows to the ink it touches: up and down to where its letters end, and for confident readings of two or more digits sideways across gaps narrower than a space, so a digit the reader missed at either end ("8.5%" of "28.5%") is covered; ink that runs on past the line (a bar, a gridline, a border) stops it. A year-like number ("2000") stays a label unless it is a tick on an axis of values (0, 2000, 4000), where it is masked and replaced like its neighbours. Sensitive words at least partly readable on the test set: 35 → 20 (numbers 23 → 9); safe words masked anyway: 8.8% → 9.5%.
- **Maps are no longer smeared in the replica.** An unsure two- or three-letter reading where the text detector found no text is a shape, and is no longer masked; boxes with leftover pixels after clearing fell from 135 to 111, and sensitive words left readable in the replica from 20 to 10 (of 2,680).
- **Faster.** The text reader starts loading when the pointer comes near the drop area or a file is dragged over the page, so its few seconds pass while the file is being picked; and the enlarged reading passes are only enlarged as far as the text's size needs. Median time on the test set: 47 s → 40 s.
- The start screen, README and ACCURACY.md carry the new figures.

### Fixed
- A very long run of digits (an ID, or axis ticks read as one) is replaced with new digits, never shown in exponent notation ("6e+23").
- **"The reader stopped responding twice" is shown reliably again.** With passes now running side by side, a pass that stalled handed its reader to the next pass in the queue before retrying, and the passes still running could overwrite the message with their progress. A stalled pass now keeps its reader for its retry, and once a reading has failed the passes still queued stop.
- The end-to-end tests report each failed check as a GitHub annotation, so a failure on CI can be read without the raw log.

## [0.10.0] - 2026-10-31

The replica reads like the real dashboard, any chart can be blurred, the check raises fewer false alarms, reading is faster, and the measured leak figure is published.

### Added
- **The measured leak figure, published** on the start screen, in the README and in ACCURACY.md: on 20 generated dashboards, 0.72% of the area of sensitive text was still readable after masking and the check, so look over the masked image before you share it.
- **Blur a chart.** On the review screen, choose *Blur a chart* and drag over any chart whose shape is itself confidential. The area becomes a soft wash of its own colours (averaged down to a few cells, then most of the way to its average colour), in the masked image, the check, the replica and the receipt, so bar lengths, trends and proportions cannot be read. Click a blurred area to remove it. Text under it is blurred with it, not replaced. The replica test checks that nothing outside the replaced boxes and blurred areas changes.

### Changed
- **Replicas read like real dashboards.** Hidden text that is neither a number nor a name used to become a made-up string of syllables ("Wynr", "Belnekalob Tontanma"). It now becomes a plain English word of the same length and capitalisation, or, where the column header or the label before it says what it is ("Account Manager", "Prepared by", "Customer"), a made-up person, organisation or place from the on-device name lists, chosen to fit its box. Dates keep their format with a made-up date. Organisation names take the style of the page's industry, and bank and fund names appear only on pages about finance.
- **Replaced text matches its neighbours.** Its size is read from the letters it replaces (capitals and tails such as g and y take up different shares of a font's height), then evened out across each table column or row; a shorter name lines up with its column instead of drifting to the middle of the old width; and the text sits on the original's baseline.
- **Axis numbers stay a believable scale.** Replaced ticks step by a round number (65,000, not 64,947) and run down to 0 even when the 0 was read apart from the rest; ticks the reader joined into one box ("0 20 40 … 540") become one even scale instead of unrelated numbers; and a replaced value is kept inside its box, so it no longer loses its first digit at the box edge.
- **More report words stay readable**, such as *sold*, *pts*, *bps*, *booked*, *renewals*, *increase* and *including*, instead of being masked and replaced (about 150 words added to the safe list, in the app and the extension's chart blur alike).
- **Fewer false alarms from the check.** A short re-reading with no digit where neither the first reader nor the text detector saw any text (a gridline, a legend swatch or a bar edge read as "|", "=" or "R") is no longer a finding, nor is a re-reading of a safe label at the same spot ("Revenu" for "Revenue"). Readings with a digit always count, however short: a number both readers missed can surface as a lone digit. On the 20-image test set, findings fell from 62 to 58 with exactly the same sensitive text left readable (35 of 1,852 words, 0.72% of their area). A looser version cut findings to 21 but let one more word through, so it was not shipped: most remaining false alarms are lone digits read from chart shapes, and a lone digit can also be part of a real number.
- **Faster reading on machines with cores to spare.** The reading and check passes over one image run on up to three on-device readers side by side (fewer on machines with little memory or few cores), and their results are merged in the same order as before, so what is read does not change. On a 2-core test machine two readers gave exactly the same words in about a quarter less time (58.5 s → 45.1 s and 42.4 s → 33.0 s on two test images); machines with 4 or more cores and 8 GB use three. On the 20-image test set the median time from dropping an image in to the end of the check fell from 72 s to 47 s on that machine.

## [0.9.0] - 2026-10-30

The replica is now your own screenshot changed in place, made entirely on your device: no AI service, no key, nothing sent.

### Added
- **PDF input** (drop or pick a PDF; a multi-page PDF asks which page) and **batch masking** of screenshots and PDFs under one redaction policy, with a ZIP download.
- **Per-client allowlist profiles**: save, load and delete named redaction policies, kept in this browser only (PRIVACY.md says what is stored).
- **Totals and percentages that add up** in the masked image and replica: a faked total equals the sum of its faked parts, and a group of percentages makes 100%.
- **A visual fingerprint warning** after each check: a logo or picture left in a top corner, or a header in strong brand colours.
- **"Chart shapes are not hidden"** on the review screen: only text is replaced, so bar lengths, trends and slice sizes stay real; drag a box over a chart whose shape is confidential.
- **ENTERPRISE.md**: zero-install route, self-hosting (Nginx, IIS, Cloudflare Pages), what leaves the network (nothing), managed extension deployment and air-gapped use.
- End-to-end checks for PDF input, batch masking (the check runs on every image, held-back images stay out of the ZIP, the ZIP is well formed) and the fingerprint warning.

### Fixed
- **PDF input and batch ZIP downloads were blocked by the app's own security policy** on the live site: PDF.js and JSZip were loaded from public CDNs, which the policy (rightly) forbids, and which the Chrome and Edge stores do not allow in an extension. PDF.js 4.4.168 is now bundled in `web/lib/pdfjs` and loaded on demand from the app's own site; the ZIP is written by the app itself (stored entries, no library). The app again contacts nothing outside its own site.
- **Batch masking skipped the safety check.** Each image now runs the same pipeline as a single screenshot (reading, masking, the on-device AI checks if on, and the six-pass check). Only images that pass are included, each with an optional safe-to-share receipt that says it was made in batch mode without a person looking it over; the rest are held back with a button to review each one. An option hides everything the check is unsure of instead.
- **Batch masking of a PDF processed only its first page.** Every page is processed now (up to 30 a file, said in the queue when a PDF is longer).
- **File names in the batch queue were inserted as HTML**; they are escaped now.
- **The fingerprint warning fired on almost every dashboard**: any page with more than 12% strong colour (most charts) was flagged. It now looks only at the top corners and the header band, ignores text (masked or kept), and compares against each region's own background.
- **Docs still described the removed AI path**: the README's extension section, ENTERPRISE.md's network allowlist and the security-headers comment. A doubled comma in the README.

### Removed
- **The retired chart-rebuilding replica and everything only it used**, now that the replica is the original screenshot changed in place:
  - in `web/`: `replica.js`, `catalog.js`, the chart catalogue page (`charts.html`, `charts-page.js`), `selfcheck.js`, `share.js`, `layout-worker.js`, the ECharts, design, React and layout bundles in `web/lib`, and the map outlines;
  - their sources (`src/layout`, `src/export`, `src/exporters`) and unit tests;
  - the layout, resemblance, self-check, chart-type and AI-key benchmarks (`tools/layout-bench`, `tools/ai-bench`, parts of `tools/synth-bench`) with their baselines;
  - the dependencies `echarts`, `react` and `react-dom`.

  The masking benchmark is kept. The map outlines it draws its fictional maps with moved to `tools/synth-bench/maps`, trimmed to the five it uses. The feedback report no longer lists chart types.

### Removed
- **The AI key, and every call to an AI service.** The in-place replica is built entirely on the device, so VaultSnip no longer has an *AI key* setting, a send-to-Claude/OpenAI step, `web/llm.js`, or permission to reach `api.anthropic.com` or `api.openai.com`: the page's security policy now lets it contact only its own site. Nothing leaves the device, and nothing about a key is stored. The preview dialog's main button is now **Build replica**.

### Fixed (in-place replica, from a 50-dashboard test run)
- **Large screenshots came out smaller.** A screenshot over about 4.8 megapixels (full-page captures) is shrunk for the reader; the replica was drawn on that copy. It is now drawn on the full-size picture, with the boxes scaled up.
- **Chart shapes read as text were overwritten.** The reader sometimes takes a bar, a map region or a legend's colour swatch for a "2", "4 8" or "BM"; the replica erased part of the chart there and drew a large stray number. Such boxes are now recognised (much taller than the page's text and mostly ink, or short, unsure and on a busy background, or a short reading that fills its box) and left exactly as they were.
- **A confident reading is never left as a shape**, nor is text the detector found: values on coloured bars and pie slices stay replaced. A legend swatch is recognised only as one solid block.
- **Faint copies of old digits** showed through where a glyph touched the edge of its box (low-contrast text): the edge colour was the text's own and was taken for background.
- **Bold** was over-detected on JPEG screenshots; made-up labels were drawn on map coastlines that run at a slant.
- **Slanted axis labels** (names at 45° under a chart), which the reader mostly cannot read, get a made-up label of about the same length drawn along the same slant, instead of a few flat fragments.
- **Axis ticks lost their even scale** when the reader joined a stray letter to one tick, read something beside the last one, or the axis ended at 0. Ticks now keep one even, rescaled axis, with 0 staying 0. This also applies to the masked image.
- **Text that did not fit its box was shrunk.** Made-up names and emails now match the length of the text they replace, numbers ignore a comma's tail when their size is measured, and text a little too wide is narrowed before it is made smaller.
- `npm run bench:inplace` draws 50 fictional dashboards and runs each through the app, measuring changed pixels outside the boxes, leftover text, shrunk replacements and sensitive words left readable (`tools/inplace-bench/run.mjs`).

### Changed
- **The replica is now the original screenshot, changed in place.** VaultSnip no longer redraws a dashboard with charts and a grid, which invented panels, dropped visuals it could not draw (decomposition trees, custom maps) and mistyped others. Each hidden box is wiped pixel by pixel from the background around it (`web/inpaint.js`): only the text's own pixels are rewritten, so a bar edge or cell border running through a box survives. Synthetic text is then drawn back in the same place, with the size, colour, weight and alignment read from the original. Every pixel outside the replaced boxes is the original's, which `tests/e2e/inplace.e2e.mjs` checks pixel by pixel. A layer of hotspots over the picture, mapped to its pixels at every size, explains each replaced value on hover or keyboard focus, never showing the hidden text.

### Fixed
- **A small whole number could keep its real value** in the masked image: "1" scaled by 0.55-1.8 rounds back to 1. A whole number that rounds back to itself is no longer accepted as a change.

### Added
- **Fidelity, the measure a replica is judged by.** `tools/layout-bench/fidelity.mjs` scores `right ÷ max(visuals in the original, panels produced)` over the real dashboards and counts **every** panel the builder makes, including ones drawn over a toolbar or a filter bar, which the older figures hid. A page scores 100% only when every visual is found, each is typed right and nothing else is drawn. The rule is written into `CLAUDE.md` and no change ships that lowers it.

### Changed
- **Replicas built on this device look much more like the original.** Fidelity on the 27 dashboards the builder was never tuned on rises from 40.6% to 60.5%, and across all 39 real dashboards five now come out exactly right. Visuals found rise from 178 to 190 of 221 and the cards invented out of nothing fall from 4.5 a dashboard to 1.3. In particular a replica no longer turns the browser's own toolbar into KPI cards, a filter rail into a chart, a stacked area chart into a map, or two charts side by side into one.

### Fixed
- **The on-device self-check compared half-drawn charts.** It measured the replica the instant it was rendered, while the charts were still animating in; it now waits for each one to finish.

### Added
- **"Hide everything uncertain"**: one click on the review screen masks every item the pre-flight check left open, numbers and unlisted words alike, so the check passes. Nothing hidden is shown, and each new box can still be switched off.
- **A safe-to-share receipt** next to the masked image, as PNG or PDF: what was hidden (counts and kinds, never the hidden text), that the check passed, that it was made on this device, and the SHA-256 of the masked image file, so anyone can confirm a file is the one described. Made in the browser, with no library and nothing sent.
- **Paste and copy everywhere.** Paste a screenshot on any screen (it asks before replacing the one in progress), or click **Paste a screenshot** on the start screen. **Copy masked image** and, on the replica, **Copy image** put a picture on the clipboard to paste straight into Teams, Slack, a ticket or a slide; where a browser cannot copy images, the picture is downloaded instead.

## [0.8.0] - 2026-10-27

### Added
- **A "Supported charts" page** showing every chart type VaultSnip can rebuild, each drawn live by the replica engine from an invented example. Behind it, one catalogue of chart types now feeds the AI instructions, "Fix it here" and the checks.
- **An on-device self-check of each replica**: every chart is compared with its panel in the masked image, without anything leaving your device, and the comparison helps choose which uncertain visuals are worth asking your AI key about.
- **Fewer charts misread on Tableau and Power BI dashboards**: bar charts of nearly equal bars are no longer taken for tables, and KPI cards with round icons are no longer taken for pies (real benchmark: 63.8% to 65.8% right end to end).
- **More of the original's axis labels in replicas built without a key**, notably slanted month labels on line charts (labels shown on the generated benchmark: 59% to 64%).
- **Gauges, funnels, Gantt charts and heatmaps are recognised without a key** and drawn as such in the replica; "Fix it here" offers them too. On generated charts, 89.3% of them are read right.
- **KPI cards with icons, sparklines and mini charts are read as KPIs**, and KPI tiles that sat in one panel are split apart. On the real benchmark, KPIs read right rose from 60 to 75 of 113, and the share of a dashboard that comes out right from 58.5% to 63.5%.
- **Dashboards with tinted, framed or shaded cards are no longer read as one big panel.** Narrow gaps between framed boxes, white cards on a coloured page, and cards that shade over a gradient are now told apart. On the real benchmark, visuals found rose from 72.4% to 81.1% and fully right from 52.2% to 58.5%.
- **Reference lines, and clustered, stacked and 100% stacked charts.** Replicas built on this device now keep a chart's target or average line (solid or dashed, at its value, with its label) and show whether its series sit side by side, stacked or as a 100% stack. In "Fix it here" you can switch between those and add, move or remove a reference line. Answers from your AI key carry them too.
- **A real benchmark three times the size.** 39 public dashboards (Power BI, Tableau, Looker and, new, Apache Superset) and 7 paginated reports, labelled with a new local labelling page (`tools/layout-bench/annotate.html`). On the 27 dashboards the builder was never tuned on, it gets 40% of visuals fully right, against 85% on the first 12: the figure every improvement is now measured by.
- **Check only the uncertain visuals with your AI key.** When a dashboard built on this device is below 90% sure, a new button sends only the visuals it is unsure of (at most six), each cut from the masked image you approved, and replaces those visuals alone. On the generated benchmark this lifts the result from 82% to 89% right end to end for about half the cost of sending whole pages.
- **Fewer slanted labels masked by mistake.** A slanted axis label the reader could only half read gets a second, straightened reading; when that reading is confident and safe, the label stays visible. Safe labels masked on the generated benchmark fall from 9.3% to 8.7%, with no more sensitive text exposed.
- **No more placeholder boxes for unrecognised charts.** A chart the on-device builder cannot type is drawn as a best guess, marked *Check* in "Fix it here"; a visual with nothing to draw says plainly how to fix it.
- **More real labels on the device.** *Build on this device* finds a line chart's axis labels across the whole chart, completes an axis of months in order from the months it can read (a misread "Max" becomes Mar), and gives a KPI the card's title when its label was read as large text: on the generated benchmark, readable titles and labels that reach the replica rise from 89% to 92%, category labels from 47% to 60%.
- **Side-by-side gallery** (`tools/synth-bench/gallery.mjs`, developer tool): generated dashboards with the masked image, the on-device replica and the AI replica, drawn live, to judge resemblance by eye. The resemblance benchmark also scores recorded AI answers (`--ai`).
- **No generic labels in replicas.** A replica never shows a placeholder such as "Item 2", "Value", "Series 2", "Category" or "[Client]" (outside Generic mode, which is neutral on purpose). Covered axis and legend labels are filled from context: months or quarters for a time axis, regions, segments, channels, departments and the like for named dimensions, the dashboard's industry for unnamed ones; "Value" becomes a measure the page names, "Series 2" becomes Actual, Target or Prior year. Nothing is taken from the masked text. With realistic names off, labels are named from their column ("Owner A", "Client A").
- **Replicas look more like the original.** *Build on this device* reads a line chart's axis labels from the axis itself, keeps short title words such as "By", and counts pie slices and line points more reliably: on the generated benchmark, the share of readable titles and labels that reach the replica rises from 64% to 89%, and charts with the right number of categories from 59% to 71%.
- **Resemblance is measured** (`tools/synth-bench/resemble.mjs`, developer tool): layout, shape, text and colour match against the original, and generic labels left in the rendered replica, gated nightly in CI.
- **The AI-key path is measured** (`tools/ai-bench`, developer tool): generated, fictional dashboards are masked by the app and sent with the app's own request using the developer's key; the answers are scored against the on-device builder and checked for malformed layouts. On 60 dashboards Claude Sonnet 5.5 typed all 404 visuals right (96% end to end) for $1.44; see ACCURACY.md.

### Fixed
- **Security: Apache ECharts upgraded from 5.6.1 to 6.1.0**, which fixes advisory GHSA-fgmj-fm8m-jvvx upstream (VaultSnip's own escaping already kept it from applying). Replicas, exports and share links look the same: rendered side by side, 0.09% of pixels differ (antialiasing). React exports already installed ECharts 6, as their instructions do not pin a version.
- **Security: ECharts advisory GHSA-fgmj-fm8m-jvvx does not apply.** Flow-map lines in replicas escape every name in their tooltips; a share link with HTML in a flow's name runs nothing. An end-to-end check keeps it so.
- **AI layouts fit the grid.** When an AI answer's row widths do not add up to the replica's 12-column grid (a quarter of answers did, on the AI-path benchmark), the app now scales them to fit instead of wrapping a visual onto its own line or leaving a gap.

## [0.7.0] - 2026-10-24

### Added
- **Combo and waterfall charts.** *Build on this device* now recognises columns with a line of their own over them (drawn on a second axis in the replica, with only the columns stacked) and waterfall charts, and reads stacked columns and grouped monthly columns more reliably. On the public dashboards 88% of visuals are now typed right (86% before).
- **Fewer stray panels.** A small figure inside a KPI card (a sub-total, a "vs LY" change) stays part of that card in the replica instead of becoming a panel of its own.
- **Pies, donuts and dense column charts are read right.** *Build on this device* now gets 81% of a public dashboard right end to end (74% before) and 88% of a generated one. It splits Tableau-style monthly columns packed side by side, ignores a legend's swatches and divider lines around a pie, reads a pie cut by the edge of the screenshot, and no longer takes a small multi-line chart for a KPI.
- **Build on this device reads more dashboards right.** On the generated benchmark it now gets 85% of a dashboard right end to end (77% before), and 74% on the public dashboards (70%). It keeps a line drawn in pieces as one line, reads a chart with coloured lines as a chart even when its labels line up like a table, no longer takes columns covering most of a chart for its background, reads a table's zebra stripes as rows instead of bars, and finds a pie whose edge is under a mask. Its confidence estimate is recalibrated: set on generated dashboards, checked on the public ones, where it is now within a few points on average.
- **A second reader for hard text (Phase 2b).** The unread-text check now reads each patch it finds once more with PaddleOCR's line reader (en_PP-OCRv5_mobile_rec, Apache-2.0, 7 MB, on the device), which is trained on single lines and reads small, faint and slanted text that the page reader misses; the page reader remains the fallback. On the generated benchmark, fewer sensitive words stay readable (5.8% to 5.6%) and fewer safe labels are masked (14.3% to 13.3%); on the public dashboards, users have 45 items to resolve instead of 56.
- **Maps and slanted text.** *Build on this device* now recognises filled maps (many irregular regions that touch one another), so a choropleth becomes a live map in the replica instead of a placeholder or a line chart. The extension's *Blur text in charts on this page* uses the same unread-text check as the app: text the reader cannot read, such as a slanted axis label with a name in it, is blurred too. It runs on the device with the model packed in the extension; if it cannot run, the reader's blur stands.
- **Build on this device finds far more of a dashboard (Phase 4(a)).** On the public benchmark it now finds 94% of the visuals (76% before) and gets 70% of a dashboard right end to end (50% before), with no AI key. It recognises outlined cards (the page's own colour with a thin border, as in Tableau and Looker), so a page of KPI tiles is read as one KPI per tile instead of dozens of fragments; it no longer swallows a top row of KPI cards as the page title, glues a tall card to the chart below, merges two stacked charts, or reads a stack of masked axis labels as KPI values; a bar's baseline allows for pixels lost to an axis line or a label's mask. Unread-text masks are now as tall as their text, and a region the detector merged from labels and chart marks no longer turns into one big grey block. The builder is also scored on the 60 generated dashboards (`tools/synth-bench/layout.mjs`, gated in CI), so a change that only suits the real benchmark shows up.
- **Text the reader missed is masked too (Phase 2).** A second on-device AI model (PP-OCRv5 text detection, Apache-2.0, 5 MB) finds every patch of text in the screenshot without reading it. Text that no mask and no confidently read safe word accounts for gets a second look (cut out, straightened if slanted, read again larger and with more contrast). It stays readable only if every word is read confidently and is safe; a mark the size of one character with no letter or digit in it (a line marker, a tick) is left alone; everything else is masked as *Unread text* (purple). On the generated benchmark, sensitive words left readable fall from 10.2% to 3.6%, and items to resolve on real dashboards from 100 to 50. On VaultSnip's own demo, the end of the confidential client name was readable before and is now masked. The cost: about 5 more safe labels in 100 are masked (mostly faint or slanted axis labels), and the on-device layout builder finds 76% of visuals on real dashboards instead of 80%, because it reads stacks of masked axis labels as small KPI cards; that is the first fix of Phase 4(a). It runs in the same Web Worker as the name check, only adds masks, and can be switched off under *Redaction policy*. Store packages include the model; see PRIVACY.md and THIRD_PARTY_NOTICES.md.
- **Accuracy you can rerun (Phase 0).** `npm run bench` downloads the public benchmark images, reads each one with the app's own review step in headless Chromium, and scores the on-device build against the hand annotations, so the benchmark no longer depends on files made by hand. [ACCURACY.md](ACCURACY.md) defines each figure, records the baseline (`tools/layout-bench/baseline.json`) and sets out the phases for raising it. Developer tool only: nothing changes for users, and the images are never committed.
- **Masking measured (Phase 1).** `tools/synth-bench` draws fictional dashboards with Vega-Lite, Plotly and HTML (never ECharts, which draws the replicas), with invented, seeded data and the position and kind of every word known, and scores the app's masking on them: words left readable after masking and after the pre-flight check, leaked area, safe words masked, and check false alarms, each with a 95% interval. Baseline on 60 dashboards: 10.2% of sensitive words still readable after the check, mostly words the reader never found; this is what Phase 2 targets. CI runs 8 of them on every pull request and the full set and the real-world layout benchmark nightly, failing if a figure gets worse than its baseline (`tools/bench-gate.mjs`). New development-only packages (Vega, Vega-Lite, Plotly.js, three Fontsource fonts) are pinned and listed in `THIRD_PARTY_NOTICES.md`; none ships in the app.

### Fixed
- **Pies are no longer masked whole.** The reader sometimes took a piece of a pie for a word, which was then masked; it is now left visible in the app and in the extension's chart blur. A value printed inside a slice, and any letters or digits, are still masked.
- **Tall full-page screenshots are masked properly.** The app shrank every image until its longest side was 2200 px, so a tall page came out with text too small to read, and unread text was not masked: on one tall test page 84 of 123 sensitive words stayed readable. The app and the text detector now keep a budget of pixels instead (a square screenshot is unchanged); that page now leaves 5. Across the generated benchmark, sensitive words left readable fall from 5.6% to 3.4%.
- **Charts' bars are no longer masked as text.** The reader sometimes took a bar for a word, and the unread-text check a bar beside its label for a line of text; both were masked, hiding the chart. A solid rectangle of colour with no letter-shaped hole in it is now left visible, in the app and in the extension's chart blur. Fewer safe labels are masked as a result (13.3% to 10.0%).
- **A reader that stops answering no longer freezes the review.** If the on-device text reader ever stops answering (for example when the computer sleeps in the middle of a reading), the progress figure used to stay stuck for good. A watchdog now notices when its progress has not moved for 30 seconds (silent, or repeating the same figure) or a pass runs past 2 minutes, restarts it and reads that pass again; if it stops a second time, the app says so and asks to try again instead of waiting forever.
- **A page header made mostly of masked text is no longer read as a chart** by *Build on this device*: mask grey is never taken as a panel's background, so the real background around the masks no longer looks like bars.

## [0.6.0] - 2026-10-22

### Added
- **Numbers are replaced with invented values instead of grey boxes.** In the masked image, every number (amounts, percentages, scores, temperatures, counts, changes) becomes a different, made-up value of the same size, so the image still reads like a real report: $4.2M might become $5.6M, 62.4% might become 41.9%, never the real value. Axis ticks are rebuilt as an even scale in the same order, years stay, and dates and times stay valid. Names, labels, emails and IDs stay masked. A note below the image, and above the masked view, says its numbers are made up. On by default; switch it off under *Redaction policy* for grey boxes. The pre-flight check still reads solid boxes, which cover exactly the same pixels.
- **How sure the on-device build is (Phase 3).** A replica built on this device now says how closely it is likely to match: *Looks complete*, *Check it before sharing* or *A draft*, with a rough percentage. Below 90% you choose what happens: **Fix it here** (a list of every visual with the uncertain ones marked *Check*, where you can change a visual's type, rename it or remove it, and the replica redraws), **Use my AI key**, or **Keep this result**. The estimate comes from measurable signals (how reliable each kind of visual is, fragments, titles, marks, panels that swallowed several visuals) and errs on the low side; developers can check it with `tools/layout-bench/confidence-check.mjs`.
- **A faithful benchmark.** `tools/layout-bench` now runs the builder in Chromium exactly as the app does (the browser decodes the image and draws the masks), so its figures match what users see.
- **Build on this device (beta).** The send dialog has a new choice: *Build on this device*. VaultSnip reads the layout from the masked image itself, with no AI key and nothing sent. It finds the panels (including cards), reads each one as a KPI, column, bar, line, area, pie, donut, scatter, treemap, table, pivot or text block, measures bar lengths, line heights, slice shares and dot positions as shapes, and takes titles, labels and report parameters from the words that stay readable. Masked words reach it only as positions. It runs in a Web Worker in about half a second. The replica says it was built on this device and offers *Use my AI key for a precise layout*. On a benchmark of 11 public Power BI, Tableau and Looker dashboards it finds 76% of the visuals and types 62% of those correctly; SSRS matrices are read in full. Developers can rerun the benchmark with `tools/layout-bench`.
- **Paginated reports.** Replicas now cover SSRS, Crystal Reports and BusinessObjects-style reports. A **matrix** (pivot / cross-tab) has up to two row and two column levels, several measures, subtotals and a grand total. Every total is the sum of the cells it covers, and clicking a row label filters the page. A **grouped table** shows each group value once and closes each group with a subtotal row and the table with a grand total. **Report parameters** (Fiscal Year, Territory…) appear above the page. The AI prompt describes these, and the allowlist keeps common report field words (Quantity, Invoice, Subcategory, Fiscal…). The CSV, HTML, Figma SVG and both React exports include them. The TypeScript export gains `<PivotCard>` and `<ParameterBar>`. In Generic mode, share links and exports keep the structure but no labels, members or parameter values. There is a new sample: *Paginated sales report*.
- **Industry-style synthetic names.** A covered organisation is named for what it is and for the dashboard's industry: on a healthcare dashboard a masked hospital becomes "Larchmont Health System" or "St. Perpetua Regional Hospital", a payer "Brightwater Health Plan", a clinician "Dr. …" (instead of "Item 1" or "Gutmann Inc"). The industry is read from the dashboard's own visible words; dimension names are matched in the plural too ("Top Accounts", "Facilities"). Names are assembled from Faker's seeded name lists and checked against well-known real organisations, which are never produced. Generic mode keeps neutral labels.
- **Editable TypeScript React export.** *Export React code* now offers an editable TypeScript project as well as the one-file component. The page structure is read from the replica (each card's kind, width and height, in order) and written as typed JSX, one component per card (`<KpiCard>`, `<ChartCard>`, `<TableCard>`…), plus a `useReplica` hook and types; reordering, removing or restyling a card is an ordinary JSX edit. Nothing is frozen: values, labels, table rows and chart options come at runtime from the engine's new `DSCReplica.model()`, so filters, chart clicks, "Download data (CSV)", search, the `seed`, `mode` and `realistic` props all work. Built on the device with no AI and no network; passes `tsc --strict`.
- **Realistic names.** Replicas fill people, companies, emails, phone numbers, IDs, places and products, and covered labels such as "[Client]" or "Item 2", with realistic made-up values (Faker, MIT) instead of "Person 3" or "TKN-4F2A". What each value is comes from its column or dimension name; the locale comes from each row's country, else the dashboard's map or currency. Emails in a row match that row's person. Values are seeded, so they stay the same on screen, in CSV and in HTML exports, and "Regenerate data" draws new ones. Emails use only example.com/.net/.org and phone numbers only fictional ranges. On by default in Shape-preserving and Structure-only modes, switchable in the toolbar; Generic mode keeps neutral placeholders. The React export ships the injector too, with a `realistic` prop.
- **Design export.** *Export for Figma (SVG)* saves the replica as one layered SVG: titles and labels are editable text, charts stay vectors, and the SYNTHETIC DATA watermark is drawn in. It opens in Figma, Penpot and Illustrator. *Export React code* saves a zip with a live React component that runs the VaultSnip replica engine: values, bubble sizes, labels, tooltips, cross-filtering and "Download data (CSV)" are all generated at runtime from its spec and a `seed` prop, and it can never show a less private mode than it was exported at. Both carry only what the current privacy mode shows and are made on your device.
- Extension: "Blur text in charts on this page" (right-click menu or Alt+Shift+B). Text inside charts drawn on canvas (Power BI, Tableau, ECharts, Chart.js, WebGL) is read on your device and sensitive text is blurred in place, with a re-check; redrawn charts are read again. Run it again to remove the blur. New permissions `scripting`, `offscreen` and `contextMenus` (no install warning, no host access); see PRIVACY.md.
- On-device name check: a small PII model (Apache-2.0, 19 MB) runs in a Web Worker and masks safe words used as names, such as "May Chen" or "Delta Airlines", that the allowlist would otherwise keep. It only adds masks ("Name in context", brown), never touches words you marked safe, runs before the pre-flight check, and can be switched off under *Redaction policy*. Model and runtime are served by VaultSnip itself; store packages include them.
- `CLAUDE.md` and new ground rules in `CONTRIBUTING.md`: ethics, privacy law and licences are checked before any change; only compatible licences; disclosure in `PRIVACY.md`; VaultSnip stays free and open source.

### Changed
- **Clearer review pane.** A summary shows how many words and numbers are **Hidden**, how many are **Kept readable**, and how many decisions are **yours**, with one plain sentence on what to do next. Categories use plain words ("Numbers and amounts", "IDs and codes"). *Review every item* lists each one with a Hidden/Shown switch, marks your own choices, and filters by All, Hidden, Shown or Your choices.
- CI and `engines` move to supported Node.js LTS (Node 20 reached end of life in April 2026): CI runs Node 24, and Node 22 or later is required.
- CI checks that every committed `web/lib` bundle matches its source, as it already did for the extension and the name-check model.
- CONTRIBUTING lists every build step and the full set of checks.

### Fixed
- **One progress figure while a screenshot is read.** The percentage used to restart for each of the ten reading and checking passes, so it ran to 100% several times. It now climbs once from 0 to 100% across reading and the check that follows, each pass counted by how much of the image it reads.
- **Numbers that label a visual are no longer masked.** A count after a ranking word ("Top 5 performers", "Bottom 10", "Last 30 days"), a position after a sequence word ("Week 34", "Step 2", "Page 1 of 3") and standard period labels (L12M, R12M, Q1-Q3, FY25-26, 2025-26, #1) stay readable. A number standing as a value ("Revenue 5", "Avg resolution 3 days") is still masked.
- **Your choices stick.** A mask you switch off is remembered: the pre-flight check no longer re-flags that spot, and *Re-apply policy* keeps it off. Before, unmasking a number blocked sending with no way out.
- **Blocking findings can be kept.** A number or ID the check flags now offers *Not sensitive, keep it* next to *Mask it*. It applies to that spot only; the same number elsewhere stays masked.
- **One click clears a spot.** Clicking a spot switches every mask there together, so a box you drew over an automatic one no longer leaves the automatic one in place.
- The in-app privacy page had fallen behind PRIVACY.md (it lacked *Realistic names* and *Design exports*). It is now generated from PRIVACY.md (`npm run build:privacy`), and `npm run check` fails if they differ.

### Security
- The web app now sends a **Content-Security-Policy** (`web/_headers`): scripts and data only from VaultSnip itself, and network access only to VaultSnip and the two AI providers a user can choose, so the browser itself enforces "no hidden data flow". The end-to-end test runs under the same headers and fails if anything is blocked.
- CI actions are pinned to commit SHAs; releases run the type check and unit tests before building packages; the release job alone gets write access.
- Dev dependency Vitest upgraded to 5 (fixes critical advisories in its worker pool; tests only, nothing shipped).

## [0.5.2] - 2026-10-11

### Fixed
- The app failed to start on Hugging Face Spaces ("Failed to execute 'insertBefore' on 'Node'"). The host adds its own script to the page's `<head>`, and the footer was inserted before that script instead of before the app's scripts in `<body>`.

## [0.5.1] - 2026-10-10

### Fixed
- Extension packages are accepted by Microsoft Edge Add-ons: `manifest.json` sits at the root of the zip, and the bundled OCR model ships uncompressed (the store refuses packages that contain compressed files).

## [0.5.0] - 2026-10-07

Brings together two lines of work that both started from 0.3.2: the 0.4.0 release (mask-only download, share links, CSV, ink pass) and customer comments.

### Added
- **Keep customer comments.** On voice-of-customer, support and review screens, VaultSnip finds quotes and free-text feedback and offers to keep their wording. Names, companies, emails, numbers and IDs inside the comments stay masked; everything else in the screen is masked as before. Off by default; the send dialog says when comments are included.
- Replicas show verbatims as a comment list (who said it, the quote, the score badge), like the source. Hidden words appear as a redaction bar. Generic mode replaces the quotes.
- The replica can only quote words that were readable in the image you approved; any other word the AI returns becomes a redaction bar.
- Table number columns can follow the source's visual cues (in-cell bars, green/amber/red badges), so a 2 stays red and a 10 stays green.

### Changed
- 0-10 survey scores are whole numbers. Organisation columns read "Company 01" instead of "Item 01".
- Extension packages for the Chrome Web Store and Edge Add-ons include the OCR model, so the extension works offline and makes no network request until an approved image is sent.
- Generic exports and share links never carry comment wording.

### Fixed
- With comments kept, the new ink pass could read stray numbers on top of comment words and mask them. Such readings are now ignored inside kept comments, and the check does not re-flag kept wording it reads again.

## [0.4.0] - 2026-10-07

From a product-owner, tester and BI review of eight sample screens (`test-samples/`, kept off GitHub).

### Added
- **Mask-only download.** After the pre-flight check, download the masked screenshot as a PNG. No AI key and no network needed, for forum posts, bug reports and slides. An optional small "masked with VaultSnip" tag is on by default.
- **Share links.** "Share link" packs the replica into the link itself (`#r=…`, compressed). Nothing is uploaded or stored. The sharer picks what the link keeps: Shape-preserving (labels and chart shapes), Structure-only (labels, no shapes) or Generic (layout only, all text replaced). Whoever opens the link cannot switch to a less private mode, re-sharing cannot widen it, and a hand-edited link is cut back to the level it claims.
- **Synthetic data download (CSV).** One row per data point (visual, dimension, member, series, value, format), read from what is on screen, so filters and the privacy mode apply. Opens directly in Excel, Power BI, Tableau, Looker Studio and Sheets. Also in the footer of exported and shared replicas.
- Review screen: Zoom 2×, a keyboard-friendly list of every mask, and a list of words kept as safe that masks any of them in one click.
- Replica: ratio KPIs ("4.52 / 5"), durations with units ("38 min"), "lower is better" measures (a fall shows green), a second axis for combo charts, box plots that follow the measured boxes, and empty cohort cells that stay empty.

### Fixed
- **Masking:** numbers could stay readable after the check passed. The reader and the check now add an "ink" pass that isolates text beside coloured bars, on tinted cells and in coloured deltas, keep low-confidence digits, ignore "1111" readings of bars, and mask a whole table column when a number between masked ones was skipped.
- **Untrusted labels:** chart labels could inject markup into tooltips and exported files. Every label from the AI is now stripped of markup and escaped.
- **Generic and Structure-only exports** embedded the original titles, labels and shapes in the file's source. Exports now carry only what their mode shows.
- Typing a name to mask after the check left "Pass" in place; sending is now blocked until the policy is re-applied.
- "Safe to keep" choices carried over to the next screenshot.
- A rejected key stayed remembered on the device.
- Wrong file types used a pop-up; WebP, GIF and BMP screenshots were refused.
- Exports and downloads are named after the dashboard (never in Generic mode).
- The header wrapped onto several lines on phones.

### Changed
- "Preview what is sent" is now "Preview masked image". Nothing can be downloaded or sent until you tick "I have looked over the masked image".
- Table dates are recent rather than fixed to 2026.

## [0.3.2] - 2026-10-07

Tested against four product-owner screens (app health, pricing spreadsheet, voice of customer, support operations).

### Fixed
- Masking missed single digits, small numbers in pills and partial email addresses ([#8](https://github.com/karthikvalluri85/vaultsnip/issues/8)). The reader now also runs a high-contrast pass, and the pre-flight check adds a block-layout pass.
- Chart shapes read as giant "words" produced huge masks over charts ([#9](https://github.com/karthikvalluri85/vaultsnip/issues/9)). Implausible readings are now ignored; large KPI numbers are kept.
- The pre-flight check could keep flagging 1–2 letter fragments, there was no way to mask every finding at once, and common product words were masked ([#10](https://github.com/karthikvalluri85/vaultsnip/issues/10)). Added **Mask all N findings** and about 80 everyday product, support, finance and survey words to the allowlist.
- Table columns all had the same kind of numbers ([#12](https://github.com/karthikvalluri85/vaultsnip/issues/12)). Each column now gets values that fit its name (price, discount, margin, CSAT, NPS, change, ARR…), row labels keep their order and Total stays last.
- Implausible KPI, gauge and axis values, such as CSAT above 5 or a 99% KPI moving by 12% ([#13](https://github.com/karthikvalluri85/vaultsnip/issues/13)). A scale hint on one visual now applies to the same measure everywhere; gauges support min/max (for example NPS −100 to 100).
- Layout fidelity: heatmap rows were upside down, legends ran off the tile, crowded category labels were hidden ([#14](https://github.com/karthikvalluri85/vaultsnip/issues/14)). Labels now rotate instead of disappearing, narrow donuts label inside the ring.

### Known limits
- Slanted or vertical labels may not be read and so not masked ([#11](https://github.com/karthikvalluri85/vaultsnip/issues/11)). The send dialog now warns about them; check the preview and drag a mask over any you see.
- Masking takes about 20–25 seconds per screen (was about 11) because of the extra passes.

## [0.3.1] - 2026-10-07

### Fixed
- Hovering a waterfall chart, or a map region without data, raised "v.toFixed is not a function" ([#7](https://github.com/karthikvalluri85/vaultsnip/issues/7)). It affected replicas built with either provider. Number formatting now never throws; a value that is not a number shows as "–".
- A "column" chart is always vertical, even when the AI also sends `horizontal: true`.

### Added
- Gantt / timeline / roadmap visual: tasks drawn from start to end on the source's time axis, clickable to filter. Older replicas whose Gantt was a placeholder now draw one too.
- AI instructions now spell out vertical versus horizontal, stacked versus side-by-side, and how to describe a Gantt.
- Regression tests: hover every chart in both samples, and render AI-shaped edge cases.

## [0.3.0] - 2026-10-07

### Added
- Bring your own **OpenAI** key as well as Claude. The key type is detected automatically, "Check key" lists the models the key can use and picks a recommended one, and the masked image goes straight to the chosen provider.
- Provider and model appear in feedback diagnostics (never the key).

### Changed
- "Claude key" is now "AI key". All provider calls live in `web/llm.js`.
- Unticking "remember" in the key dialog now also forgets a previously remembered key.
- The launch guide is kept privately, outside the public repository.

## [0.2.0] - 2026-10-07

### Added
- Maps: filled, bubble, density and flow maps with 16 bundled outlines (world, Europe and 14 countries), clickable and cross-filtering.
- Real cross-filtering on every visual: chips, chart clicks and table rows change every number on the page.
- In-app feedback: report a bug, a replica problem, an idea or a question, with a private route for masking misses; errors offer "Report this".
- Live web app at https://vaultsnip.pages.dev.
- Community and quality files: issue forms, security policy, contributing guide, code of conduct, CI checks and an end-to-end test.

### Changed
- Dimensions that mean the same thing ("Country", "Countries", "Country/Region") share one filter; places match by geography ("UK" = "United Kingdom").
- Exported replicas link to the live site.

## [0.1.0] - 2026-10-06

### Added
- First browser-only release: local OCR, mask-by-default with allowlist, independent re-scan gate, exact-payload approval, bring-your-own Claude key, synthetic replica with three privacy modes, offline HTML export, Chrome/Edge extension.

[Unreleased]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.8.0...HEAD
[0.8.0]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.5.2...v0.6.0
[0.5.2]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/karthikvalluri85/vaultsnip/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/karthikvalluri85/vaultsnip/releases/tag/v0.1.0
