// =========================================================================
// js/app.js — Application Boot & Startup Initialization
// Dante & Virgil AI Tuning Console (Release 3.6.2)
// =========================================================================


// Boot: migrate legacy v12 keys -> permanent keys, restore local data, & check personal Secret Gist if connected
migrateLegacyStorage();
showParamDescriptions = safeGetStorage(DESC_PREF_KEY) === "1";
showChangedOnly = safeGetStorage(CHANGED_ONLY_KEY) === "1";
onlineOptEnabled = safeGetStorage(OPT_PREF_KEY) !== "0";
chartOverlayEnabled = safeGetStorage(OVERLAY_PREF_KEY) !== "0";
const __savedScale = safeGetStorage(CHART_SCALE_PREF_KEY);
chartScaleMode = (__savedScale === "broken" || __savedScale === "zoom") ? __savedScale : "auto";
trialsSortMode = safeGetStorage(TRIALS_SORT_PREF_KEY) === "pb" ? "pb" : "chrono";
renderParamGlossary();
applyParamDescUi();
applyChangedOnlyUi();
renderBuilderUi();
renderObsUi();
setupGridEvents();
loadDraftState();
renderSavedTracks();
refreshConsoleTrackDropdown();
renderGrid();
updateConsole();
renderSyncPanelState();
const __bootCfg = loadGistCfg();
if (__bootCfg.token && __bootCfg.gistId && __bootCfg.autoSync) {
  pullFromGist(true);
}
