# Dante & Virgil — AI Tuning Console Architecture (Release 3.6.7)

> **Purpose:** Compact project map for fast maintenance and AI-assisted edits.  
> In future chats, attach **`ARCHITECTURE.md` + only the 1–2 relevant files** instead of the whole repository.

## 1. Tech Stack & Runtime
- **Zero-build Vanilla HTML / CSS / JS** (runs directly on GitHub Pages or local static preview).
- **Persistence:** Browser `localStorage` (permanent keys) + optional **GitHub Secret Gist Sync** + **Lossless JSON Center (`dv-console-lossless-v1` with FNV-1a checksum)**.
- **External lazy dependency:** `tesseract.js@5` CDN loaded **only** when scanning an image in `js/brain-xray.js`.

## 2. File Structure & Exact `<script>` Load Order

| Order | File | Size | Responsibility |
| :---: | :--- | ---: | :--- |
| — | `index.html` | 73.8 KB | 4-tab layout (`viewBuilder`, `viewConsole`, `viewLab` [Opt + X-Ray sub-tabs], `viewHub`), Sync Drawer, Lossless JSON Center |
| — | `styles.css` | 67.4 KB | Dark cockpit theme, responsive grids, Brain Lab & X-Ray styles (legacy unused rules pruned) |
| 1 | `js/core.js` | 29.2 KB | `APP_VERSION`, 6 `SURFACES`, 21 `PIECES`, `PARAM_INFO`, `BRAIN_GLOSSARY`, shared state, storage keys, `safeGet/Set/RemoveStorage`, `snap`, `parseTime`, `fmtTime`, `formatSensesStr`, `formatBrainLine`, `switchView`, `switchLabSubTab`, `showToast` |
| 2 | `js/storage-sync.js` | 45.0 KB | Lossless JSON Center (6 scopes: `workspace`, `track`, `active_run`, `trial_archive`, `single_trial`, `dante_pack`), `saveUndoSnapshot` / `restoreLastUndoSnapshot`, `migrateLegacyStorage`, GitHub Secret Gist auto-sync |
| 3 | `js/physics-analyzer.js` | 40.4 KB | `transformPiece`, 1D forward-backward `simulateTrackPhysics`, `analyzeGridTrack`, `analyzePiecesArray` (geometry, hazards, Virgil brain spec & track-adaptive `tuneMods`) |
| 4 | `js/grid-builder.js` | 73.2 KB | 16×16 SVG renderer (`renderGrid`, `buildPieceSvgInner`), drag/marquee/rotate/paint tools (`setupGridEvents`), medal sync, Saved Tracks Library & Draft persistence (`saveCurrentTrack`, `loadSavedTrackById`, `saveDraftState`) |
| 5 | `js/dante-hub.js` | 33.1 KB | Fingerprint-cached `analyzeTrackPortfolio`, `evaluateVirgilVsDante`, Dante Master Brain synthesis, `getDanteGuardForTrack` (Anti-Forgetting Guard Lv.0–2), `renderDanteHub` |
| 6 | `js/tuning-math.js` | 102.3 KB | Coach state, `OBSERVATIONS`, `computeCoachFirstSchedule` / `NextSchedule`, `computeAutoStagnantInfo`, `calcWeightsForBrain`, `evaluateClosedLoopFeedback` (Shock Cooldown/Cap, Micro-Creep Guard, Escalation Lv.2, Fix Regression), `calcForPhase`, `computeRecommendation`, `computeOnlineSliderOptimizer`, `loadLogsForId` / `saveLogsForId` |
| 7 | `js/console-ui.js` | 71.7 KB | Live Tuning Cockpit DOM (`updateConsole`), `logRun`, Run Log table (`renderLogs`), actual brain editor & saved-brain snapshots, share build cards, glossary & full Markdown debug reports |
| 8 | `js/chart.js` | 29.0 KB | 380px SVG progress chart (`renderChart`) supporting Auto / 4-Medal Broken-Axis / WR-Zoom modes and up to 5 archived trial overlays |
| 9 | `js/brain-xray.js` | 55.3 KB | Optional OCR-first Brain X-Ray Scanner (`processBrainXrayImage`), 2-stage auto-crop, Hollow-Ring Merge, slider-bar Rays/Senses split, retroactive Dead-Ray Detector (`getDeadRaysFromXray`), fixed-order sense subsequence mapper, Luma-Drop node activity %, 2-ROI Tesseract OCR |
| 10 | `js/brain-lab.js` | 141.2 KB | Experiment Archive (`loadTrialsForId`, `archiveCurrentRunAndReset`), 9D ARD Gaussian Process + EI (`runBayesianBrainOptimizer` with Dead-Ray EI boost), TPE (`buildTpeModel`), Single-Card Autopilot DOE (Baseline → Full Δ1 Axis Screening w/ X-Ray Priority → Tight Local Guard → Consensus Verify → Seed Replication), fANOVA + Collapsible Pre-8 Full Read-Only Preview (`toggleWrAnalyticsPreview`, `buildWrConsensusCardHtml`) + Strict Consensus WR Brain (`computeWrBrainAnalytics` with Dead-Ray tie-breaker), `renderExperimentLab` & Trial Detail Inspector Modal (`openTrialDetailModal`) |
| 11 | `js/app.js` | 1.2 KB | Startup boot: legacy migration, preference restore, initial renders, optional silent Gist pull |

## 3. Quick Guide: Which Files to Attach for Future Tasks

| Task / Area | Attach `ARCHITECTURE.md` + |
| :--- | :--- |
| Track physics, Virgil recommended brain, new track pieces/surfaces | `js/physics-analyzer.js` (+ `js/core.js` if adding piece/surface constants) |
| 16×16 Grid drawing, drag/select tools, Saved Tracks shelf | `js/grid-builder.js` |
| Phase formulas, Shock / Micro-Creep / Fix Regression / Online Optimizer | `js/tuning-math.js` |
| Live Tuning UI, slider diff display, Run Log, Copy Report / Share Card | `js/console-ui.js` (+ `index.html` if UI elements change) |
| Progress chart (Broken-Axis / WR-Zoom / overlays) | `js/chart.js` |
| Bayesian GP/TPE, 3-Wave Lab, fANOVA, WR Consensus, Trial Archive | `js/brain-lab.js` |
| Brain X-Ray image scanning & Tesseract OCR | `js/brain-xray.js` |
| Dante Master Brain, Curriculum Queue, Anti-Forgetting | `js/dante-hub.js` |
| Lossless JSON Backup/Import, Undo, Secret Gist Sync | `js/storage-sync.js` |
| Layout / Colors / Styling | `styles.css` (+ `index.html`) |

## 4. Permanent `localStorage` Keys (Never Rename!)
- `dv_console_saved_tracks` — Saved tracks array (pieces, medals, `savedBrains`, `consoleState`, summary)
- `dv_console_active_draft` — Current active workspace draft
- `dv_console_log_<trackId>` — Per-track Run Log entries (`"draft"` when unsaved)
- `dv_console_trials_<trackId>` — Per-track Brain Lab archived trials (with `points`, `rawLogs`, optional `xray`, `excludedFromLab`)
- `dv_console_user_level_pop` — Global Max Cars/Gen from current player level
- `dv_console_undo_snapshot` — Single-slot lossless Undo snapshot before destructive actions
- `dv_console_gist_cfg` — Local-only GitHub Secret Gist credentials & auto-sync toggle
- Preferences: `dv_console_show_param_desc`, `dv_console_changed_only`, `dv_console_opt_enabled`, `dv_console_chart_overlay`, `dv_console_chart_scale`, `dv_console_trials_sort`

## 5. Key Cross-Module Data Flow
1. **Grid → Physics → Console:** `grid-builder.js` edits `placedPieces` → `analyzeGridTrack()` (`physics-analyzer.js`) populates `lastGridAnalysis` → `getActiveTrackFromGrid()` (`tuning-math.js`) feeds `computeRecommendation()`.
2. **Console Loop:** User submits Gen/Time/DNF in `console-ui.js` (`logRun()`) → persists to `dv_console_log_<id>` → `updateConsole()` renders active tab lazily (`renderLogs` only when `viewConsole` active; `renderExperimentLab` only when `viewLab` Optimizer pane active).
3. **Portfolio Cache:** `dante-hub.js` caches `analyzeTrackPortfolio()` using a storage+logs+pop fingerprint key so typing in Live Tuning does not re-run 1D physics across all saved tracks.
4. **Brain Lab & X-Ray:** `brain-lab.js` reads archived trials + live run preview + optional eligible `pendingBrainXray` (checked via `isXrayEligibleForLab` in `brain-xray.js`) to compute GP+EI+TPE recommendations and fANOVA WR analytics.
