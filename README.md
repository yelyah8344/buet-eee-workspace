# BUET EEE Workspace

A student-made project for BUET EEE students, independent of BUET and the EEE department.

**Windows x64 · 1.0**

**Current course support is limited to L1-T1 through L3-T1.**

[Download the Windows installer](https://github.com/yelyah8344/buet-eee-workspace/releases/latest/download/BUET-EEE-Workspace-1.0-x64-setup.exe)

Run the downloaded setup file, then open **BUET EEE Workspace** from the Start menu. The installer is unsigned.

If you already have an earlier copy, download and run this installer yourself, because the old copy cannot offer it to you. If Windows asks, choose **Do not uninstall**. Your planner data stays on the PC.

The app looks for a new version when it starts and while it is open. A new version has to be installed before you carry on; if you are offline, the app works as usual. You can also press **Settings → About → Check for updates**.

## What the app does

In Windows, use Ctrl++ or Ctrl+- to zoom the app, Ctrl+0 to reset, or hold Ctrl while scrolling. The PDF reader has its own zoom buttons.

Plan classes, assessments, marks, attendance, tuitions, and results. New profiles open at **L-1 T-1**, and the app remembers your semester when you switch.

![Check the next class, select Monday and Tuesday on the week board, then open Results from the menu.](docs/demos/dashboard.gif)

## Set up a semester and routine

1. Choose your semester in the header. Routine, marks, and assessments are stored per semester.
2. Open **Dashboard → Class routine**. Add a class manually, or upload or paste a routine image and review the extracted classes before adding them.
3. Click a class in the timetable to move or cancel one occurrence or edit its recurring time. The Dashboard reflects the changes.
4. Press **Class dates** on the Routine page to set when classes start and end, and any break.
5. Use **Assessments** for test dates, lab work, attendance, assignments, and marks. Use **Results** for letter grades, semester GPA, and CGPA.

![Choose a free Thursday slot, enter a room and add an extra EEE 207 class to the weekly routine.](docs/demos/routine.gif)

## Results and CGPA

Open **Results** to enter grades or import them from a copied result table or screenshot. The app calculates term GPA and CGPA, and can show what you need to reach a target. The demo uses sample grades.

![Enter three letter grades and watch the term GPA and cumulative GPA change.](docs/demos/results.gif)

## Study

Inspired by [LearnHarness](https://github.com/amosblomqvist/learnharness) by Amos Blomqvist. Visit the [LearnHarness GitHub page](https://github.com/amosblomqvist/learnharness) and [watch the LearnHarness walkthrough](https://youtu.be/kzcI5F4tGiU) for more information.

1. Open **Study → Topics**. Choose a term and course, then select **Show map** to see the prerequisites.
2. Choose **Teach me** for a guided lesson or **Practice** for a problem with hints and a hidden solution. Explain your reasoning, or use the drawing pad for handwritten working.
3. Reopen a saved lesson through **Resume** or **Lessons**. **My notes** has a searchable list and a graph.
4. The installer includes 25 full theory handbooks. You can also select a folder with your own handbook or numbered Reading List files.

[1-1 handbooks](handbooks/l1t1) · [1-2 handbooks](handbooks/l1t2) · [2-1 handbooks](handbooks/l2t1) · [2-2 handbooks](handbooks/l2t2) · [3-1 handbooks](handbooks/l3t1)

![Mark an EEE 205 topic done, select the next topic and open the prerequisite map.](docs/demos/study.gif)

## Accounts and encrypted sync

In **Settings → Account and sync**, enter your BUET EEE email and select **Verify and send code**. Complete the human check in the Workspace verification window, send the code and enter the eight digits in the main window. Set a sync passphrase on your first device and use it on your other devices. If two devices have edits, choose which copy to keep. Export a JSON backup before switching copies when you need both.

In **Study**, use **Add handbook PDFs** to choose a file named by course, such as `EEE205.pdf`. Imported PDFs, local folder paths, and tutor API keys stay on the device.

## Engineering, laboratory, and programming

- **Engineering Tools** includes plots and calculators for signals, control, digital logic, power, and communications. PSpice 9.2 opens over the internet after you sign in with your BUET EEE account.
- **Academics** lists course Books when the Workspace authorizes your signed-in BUET EEE account. PDFs open in the app over the internet.
- **Laboratory** includes tools for experimental data analysis and reports. Sign in with your BUET EEE account to open or download lab sheets. The installer includes the full theory handbooks for offline reading.
- **Programming → Numeric Lab** opens after you sign in with your BUET EEE account. It runs MATLAB-style scripts and draws plots locally, in a desktop with a toolstrip, editor tabs, a Command Window and a workspace list. The C/C++ Lab opens separately in your browser.
- **Academics** brings together each course's topics, handbook, past questions and notes. Sign in with your BUET EEE account to see the term Drive folders.

![Change the signal frequency and raise the sample rate to see the reconstructed waveform match the original.](docs/demos/engineering.gif)

![Type and run a short Numeric Lab script to plot a damped sine wave.](docs/demos/numeric-lab.gif)

## Settings and AI

Open **Settings** to connect an AI or export and import planner JSON.

- **ChatGPT or Claude subscription.** Under **AI for study help**, select **Install** and **Sign in** for your provider. Finish signing in, then select **Check again** and choose the connection under **Tutor**.
- **Ollama Cloud.** Run `ollama signin`, then select the cloud model under **Tutor**. You can enter an Ollama Cloud model ID.
- **Provider API key.** Under **AI for study help**, save an OpenAI, Anthropic, Google Gemini, or OpenRouter key, then select the provider and a model under **Tutor**.
- **Assistant.** Type in one box and press **Ask**, or press **Speak** to use Windows voice typing. Classes, marks and deadlines are handled on your PC. Study questions go to the AI you connected. If none is connected, the page shows a one-time setup with a free Google key.
- **Use your own AI.** After you sign in and turn on sync, you can let your own Claude or ChatGPT add and change classes, tests and deadlines. While it is on, the planner's server keeps a readable copy of those, never of your marks. There is also a study-only address for the handbooks and past questions that needs no sign-in.

Cloud requests send session content to the provider you select. API keys stay on your PC and are omitted from planner exports.

![Settings with account sync and JSON backups](docs/demos/settings.png)

## Practice with past exam questions

Open **Academics → Term Final Practice** and choose a term, course, chapter, and lesson. Attempt the question first, then select **Show answer** to check the final result. You can also save question sets, start timed mocks, and track mistakes for revision.

![Pick EEE 205 in Term Final Practice, read a generator question and reveal the calculated answer.](docs/demos/practice.gif)

## Back up or build

Use **Settings → Export JSON** to back up planner records and **Settings → Import JSON** to restore them. Windows data lives in `%APPDATA%\com.buet.eeeworkspace`, with rolling recovery copies.

To build the Windows installer from source, use a Windows shell with Rust and MSVC x64 build tools.

```sh
npm ci
node scripts/latex-files.mjs
npm test
npm run dist
```

The installer is generated under `src-tauri/target/release/bundle/nsis/`.

### Source layout

- [`web/`](web) contains the app page, JavaScript, styles, and visual assets.
- [`blood/`](blood) contains the planner's rules and calculations, compiled to WebAssembly. The result is included, so you need the Blood compiler only to change them; [`blood/README.md`](blood/README.md) has the steps.
- [`src-tauri/`](src-tauri) contains the Windows desktop shell and installer configuration.
- [`handbooks/`](handbooks) holds the full course PDFs, grouped by semester.
- [`tests/`](tests) covers planner and Study behavior. [`docs/demos/`](docs/demos) holds the demo GIFs.
