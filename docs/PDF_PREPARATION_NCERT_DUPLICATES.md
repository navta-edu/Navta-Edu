# PDF preparation, school syllabus and duplicate questions

This change is local and has not been deployed. No production question cleanup has run.

## PDF workflow

Open **Admin → PDF Check & Split**, choose a destination and subject, then choose a PDF. The same local check is available inside Question Studio, PYQ scanning, chapter revision, Tocho and the manual cropper. Study Notes uses the checker for PDF attachments and does not run AI.

The checker validates the PDF structure, selected range, destination limits, and up to three sample pages. It reports text-layer, small-text and visual-readability warnings. A passed sample check cannot guarantee every page or an AI answer. A warning requires acknowledgement; a corrupt/encrypted file or an exceeded hard limit cannot proceed.

| Destination | File limit | Page policy |
| --- | --- | --- |
| Question Studio | 30 MB | Up to 100 selected pages; smaller batches recommended |
| PYQ / SQP scanner | 10 MB | Up to 100 selected pages; smaller batches recommended |
| Flashcards / flowcharts | 10 MB | Up to 12 selected pages |
| Tocho | 250 MB upload limit | Whole-book import with internal batching |
| Manual cropper | No server PDF upload | PDF stays on the device; cropped images are uploaded |
| Study Notes | 25 MB | Attachment only |

Local inspection/preparation has a separate 128 MB source budget and 2,000-page budget. Larger sources should first be exported as smaller page ranges on the device.

For Maths, Physics and Chemistry, start with roughly three clear pages per AI batch. For Biology, Science and Social Science, start with roughly five. These are recommendations, not accuracy or quota guarantees. Prefer selectable text; for scans aim around 300 DPI and keep all formula symbols, map legends, options and diagram labels visible. A clear 2–5 MB file is a useful starting point; file size alone is not a quality measurement.

**Split and download ZIP** preserves visible pages, their order and rotation. It also includes a source-page manifest. The browser starts a download to Downloads/file manager; it does not silently write to an arbitrary folder. Prepared parts can be selected directly or downloaded individually. Check boundaries where a question or solution continues onto another part. Splitting cannot sharpen a blurry scan or increase the AI provider's quota.

Proceed transfers the checked File on the same browser, without starting AI. Handoffs are owner-, institution- and destination-bound and expire after one hour. Receivers acknowledge delivery only after accepting the File; busy editors can retry. Part-local page numbers begin at one, while the original page mapping remains in the manifest. A prepared PYQ part starts a new paper and does not replace an older full-paper attachment.

## NCERT Classes 6–10

The shared catalog contains 216 Maths, Science and Social Science chapters from 24 official NCERT books. Each book records its edition and official contents PDF in `backend/config/ncertSchoolSyllabus.json`. It includes the current Class 9 books, the June 2026 replacement Class 8 SST Part II, and rationalised Class 10 reprints.

School selectors use Boards and the selected class. NEET/JEE continue to combine Classes 11–12. Existing senior chapter arrays are unchanged. Stored chapter records are preserved; current matching chapter IDs are reused. Study Notes offers an explicit previous/custom chapter toggle for older resources. Configured static subjects resolve to real subject IDs during explicit PYQ writes, without startup/read-time database seeding.

## Duplicate questions

New exact copies reuse the existing active question in manual, AI, PYQ-to-bank and Tocho saves. Fingerprints preserve scope, numbers, signs, option order, correct answers, grading details and diagrams. Differences and unresolved visual/case groups remain separate for review. Original PYQ papers retain their questions and provenance.

**Admin → Duplicate Questions** previews older exact copies in the selected institution, or the shared NAVTA library when no institution is selected. Applying cleanup archives extra copies from active selections. IDs, attempts and saved paper references remain intact. **Undo cleanup** restores prior visibility for 30 days. This feature does not permanently delete questions or run a bulk cleanup at startup.

## Verification

The release report records the final automated checks. Local browser verification covered real file selection, an eight-page PDF splitting into three parts, ZIP download to Downloads, part-local range handoff, all six destinations, school revision chapter selection and a 375 px PDF checker layout without horizontal overflow. No paid AI calls or production data changes were used for this task's checks.
