# Planner WebAssembly

The shared Windows and web UI loads the generated planner-blood.js before bsd-store.js and planner-tools.js. The generated file embeds the WebAssembly bytes so the offline app can call the module synchronously. Keep it alongside the Blood sources when distributing the project.

## Rebuild

Use Blood 0.0.28 with clang and wasm-ld on PATH. The Windows x86-64 WASI SDK 35.0 toolchain works. Run from the project root in PowerShell.

```powershell
Push-Location blood
blood check
blood test --engine vm
Pop-Location
node scripts/build-blood.mjs
npm test
```

The build allows only the env.page_clock function import used for Numeric Lab timing. It checks the exported functions against the manifest before writing the generated script. Tests run the same embedded module as the app.

## Data exchange

The JavaScript adapter owns allocation. withNumbers hands the callback a zeroed buffer and frees it on return. Keep calls synchronous and copy results before returning. Slice arguments use a byte pointer and an element count. Input and output slices must be disjoint.

- record_grade updates registered credits, earned credits, GPA credits, points, graded count, course count, failed count and pending count in that order.
- ct_pace accepts fractions or course marks and returns the target, counted and remaining tests, total, current pace, status and either needed scores or the best attainable percentage.
- attendance writes held, attended, absent, excused, percent and spare absences. Codes 0 through 3 mean no classes, risk, warning and OK.
- mark_summary accepts triples of earned marks, possible marks and slot ID. Positive IDs select a CT, negative IDs select a lab test and zero denotes other work. Its scratch buffer requires two numbers per slot. See courseMarkSummary for output ordering.

The overall_results input uses four numbers per term in catalog order (GPA credits, points, earned credits, graded count). It returns total GPA credits, points, earned credits, number of graded terms and last graded index. Preserve -1 for an empty transcript. Attendance assumptions and optional lab score checks live in assessments.blood.

Use records(transform, value) for pure JSON operations. Blood receives UTF-8 input and disjoint mutable output slices. Use write_json to report the exact required byte count if the output does not fit. The host retries once and reads memory again after the call because memory growth may replace the original buffer. No retained pointers or I/O during transforms.

Sessional commands take a book and an operation with arguments. normalize_labs accepts backup records. edit_labs returns null on invalid edits or a replacement book and optional changed item. Persist first and invalidate the course view cache only on success. lab_view returns date-sorted attendance, status counts, source work indices and score totals, or completed slot IDs for a term. dates.blood validates local Gregorian dates and 24-hour times.
The Results screenshot adapter passes tightly packed RGBA bytes to sheet_pixels. It reacquires the WebAssembly buffer after the call. sheet_lines accepts an array of OCR word objects with text, x, y and h fields.
transcript.blood parses sheet text, course aliases and Roman or numeric term headings. grade_batches selects a term per section, with catalog order as the tiebreaker. apply_grades validates against that term and returns a new transcript. The host persists each successful batch independently.
dates.blood uses local Gregorian day numbers for shifts, weekdays and Saturday week starts. routine.blood returns sorted source and change indices. The host supplies class-day eligibility and merges original objects so extension fields survive.
calendar.blood validates persisted term ranges and combines corrections with the notice rows supplied by the host. It computes class eligibility, the dashboard summary and weekly teaching labels, excluding breaks. Date labels use the browser locale.
week.blood uses the same scheduled function as individual occurrence queries. The layout buffer has nine f64 slots for gutter x/y, day and hour sizes, height and the most recent block rectangle. Keep the buffer live only during one synchronous draw.
agenda.blood filters completed slots and returns source event indices. class_horizon accepts elapsed local clock milliseconds and computes the next class within 120 days and the first 14 days of assistant context. Counts cover the entire window, including entries beyond display limits.
preferences.blood validates planner tool backups, keeps compatible legacy study plans and selects indices for semester-specific changes. The host copies source rows to retain extension fields and drops the retired ctPoints field.
reminders.blood handles delivery windows, messages and receipt expiry. Date conversion uses the host local clock. The existing JSON key tuples remain compatible with delivered reminders. tests/reminders.test.js uses a fake clock and notification transport.
tuition.blood settles cycles, toggles marked days, groups amounts and checks new batches. The host creates ids, asks for confirmation and saves. A null result means the stored days could not be read, so nothing is saved.
export.blood builds the .ics text and the Google Calendar events from one pass over the planner data. The host supplies today in Dhaka, the UTC stamp and an array for every list. Problems come back as { error } and the host throws them. Event ids must not change: Google uses them to skip events already imported.

The build uses --opt z. On 2026-12-31 the module was 824 KB at level 1 and 471 KB at level z, with the same test results.
scan.blood reads a class routine screenshot. scan_grid takes tightly packed RGBA bytes through read(transform, bytes, width, height) and returns the table grid or null. read_scan takes that grid, the OCR words of each crop and the known course codes. The full image crop is read at twice its size.
actions.blood checks one planner edit and returns its receipt with the five edited lists, or { error }. Rows stay whole JSON values, so extension fields survive. The host supplies two ids per action and gives unused ones to the next action, because a replayed AI change must get the same ids. The website server uses the same script.
semester.blood holds the rules for the active semester's lists. slot_change returns the position and replacement row for one test, assignment or lab slot. check_backup decides whether a backup file may replace the planner: it checks the version and every semester, gives missing ids, makes assignments agree with their linked marks and dates, and words the question and the note. The host sends the other sections as shapes, not contents. pending_work and assessment_head return list names and positions, so the page keeps its own objects.
connect.blood compares planner lists for the AI change log, reverts one logged change (null when a record changed again) and builds the copy that leaves the device. Only the fields it writes are shared.
numbers.blood reads tool inputs and writes numbers the way the browser does. signal.blood holds the Signals tools. ToolNumbers.run(export, op, params) sends every parameter as text and throws { error }.
complex.blood has complex numbers and reads typed ones. comm.blood, field.blood and power.blood hold the tools of the same names. put() writes a number that may be infinite as a word, and ToolNumbers.run turns it back.
matrix.blood has shared matrix, eigenvalue and polynomial code. digital.blood, control.blood and utility.blood (with library.blood for its tables) hold the tools of the same names. linear.blood is the matrix calculator with its worked steps and maths.blood has complex answers, differential equations and statistics.
expression.blood reads strict maths such as 3*x^2 into steps. algebra.blood reads maths as people write it into a tree, and has derivatives and simple integrals. roots.blood finds solutions, exactly for polynomials and by interval search for the rest. ask.blood reads a whole typed question, course.blood solves the guided first-year problems and solver.blood has curves, DC circuits, spectra, step responses and logic tables.
After any trap the host starts a fresh module, because a crash leaves its memory unusable.
tutor.blood repairs and checks the Study tutor's replies, lesson.blood words the lesson and applies a reply, and knowledge.blood keeps saved notes and their map. flashcards.blood has revision cards and their spacing, archive.blood the class test archive and exam practice, and study.blood progress, sessions, notes, the course map, book answers and past question parts. Each has one export with an `op`; the host calls PlannerBlood.ask(export, op, input), which throws a returned { error }.
pattern.blood is a small regular expression matcher that follows the browser's rules. request.blood reads the pieces of a typed Assistant request (typos, courses, dates, times, scores, rooms) and understand.blood turns them into planner changes, an answer or one question. When it needs the classes of a day it was not sent, the answer is { need: date } and the host sends more days and asks again.
tuition_request.blood reads "add tuition for ..." and holds that reader's word weights.
small_model.blood runs the Assistant's small on-device model. The host unpacks assets/assistant-model.bin once and sends it with each sentence; the answer holds the word labels and, when the model is sure enough, one plain command.
turn.blood holds the rules of one turn of the Assistant's talk: whether a text is a study question, a change or a reply, what the talk is about now, and the sentence that describes a proposed change. assistant.js keeps the page, the chat memory and the calls.
lab_report.blood holds the Laboratory page: reading pasted tables, the best-fit line, the sentences that explain it, the cover date, cleaning of saved work and the LaTeX report. The length limits of its fields are there too, and the page asks for them.

assignment_change takes target and args for add, meta, score or remove. Apply the returned patch only after saving. Pass a non-null slot to slot_change for event or score validation. Removal returns the events and marks to keep for both the planner and assistant.

study_tool filters sessions and notes by catalog routes. Its save operation returns the ordered keys to retain plus the new session. Folder selection, progress changes, counts and prerequisite parsing use the same tool.

tutor_tool controls allowed models and cloud tags, response schema hints, settings, prompt override cleanup, the session limit and conversion of plain legacy chats. The host supplies the ordered schema, editable default texts, timestamps, IDs and catalog titles and persists the validated records.

knowledge_tool edits notes and source folders, cleans unsupported claims and links after removal, normalizes review lines and shares reviewed_claims with study_tool.

study_tool bank indexes chapter totals, nonblank question offsets and descending exam sessions per loaded course. matches filters those offsets. The host keeps asset references in a WeakMap and never sends answers for indexing.

archive_tool validates edits and image quotas, orders search results and ranks priority and overdue topics. The host supplies locale collation ranks and image lengths, then persists the checked edit.

archive_tool provides practice limits, set and mistake edits, mock deadlines and remaining whole seconds. The host supplies loaded references and clock readings.

planner_form checks dates and class times, derives extra-class weekdays, prepares series or cancellation changes and patches linked assessment records. app.js uses retain_indices to clear only related occurrence changes.

cards_tool handles deck and card changes, preserving IDs, creation times, membership and review history. It groups the formula sheet before host locale sorting.

lab_merge.blood makes collision and capacity decisions from library keys, names and equality flags. Load planner-blood.js before bsd-store.js. Browser preserves original file bodies and only removes the old key after the existing storage safeguards.
latex.blood colours LaTeX, reads the compiler log and chooses pdfLaTeX or XeLaTeX. Its three ops are in pages_tool.
routine_span also places each class of the weekly table: blocks give the date, the first hour, the hours covered and the row numbers.
