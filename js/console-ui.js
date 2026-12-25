// =========================================================================
// js/console-ui.js — Live Tuning DOM, Coach Loop UI, Run Logs & Reports
// Dante & Virgil AI Tuning Console (Release 3.6.4)
// =========================================================================

function renderObsUi() {
  const grid = document.getElementById("obsChipGrid");
  const clearBtn = document.getElementById("clearObsBtn");
  const detStrip = document.getElementById("obsDetectedStrip");
  if (!grid) return;
  const info = getEffectiveObsInfo();

  grid.innerHTML = OBSERVATIONS.map(obs => {
    const isManual = selectedObsTags.includes(obs.id);
    const isAutoHit = !isManual && info.onlyAuto.includes(obs.id);
    const cls = isManual ? "obs-chip active" : (isAutoHit ? "obs-chip auto-hit" : "obs-chip");
    return `<button type="button" class="${cls}" onclick="toggleObsTag('${obs.id}')">${obs.label}</button>`;
  }).join("");

  if (clearBtn) {
    clearBtn.style.display = (selectedObsTags.length > 0 || obsCommentText.trim().length > 0) ? "inline-block" : "none";
  }
  const sumBadge = document.getElementById("obsSummaryBadge");
  if (sumBadge) {
    if (info.all.length > 0) {
      sumBadge.textContent = `${info.all.length} อาการ`;
      sumBadge.className = "badge amber";
    } else if (obsCommentText.trim().length > 0) {
      sumBadge.textContent = "มีโน้ต";
      sumBadge.className = "badge";
    } else {
      sumBadge.textContent = "ไม่ระบุ";
      sumBadge.className = "badge neutral";
    }
  }
  if (detStrip) {
    if (info.onlyAuto.length > 0) {
      const names = info.onlyAuto.map(id => {
        const nid = normalizeObsTagId(id) || id; const o = OBSERVATIONS.find(x => x.id === nid);
        return o ? o.short : id;
      }).join(", ");
      detStrip.textContent = `🤖 จับอาการอัตโนมัติจากคอมเม้น: ${names}`;
      detStrip.classList.add("show");
    } else {
      detStrip.textContent = "";
      detStrip.classList.remove("show");
    }
  }
}

function toggleObsTag(id) {
  if (selectedObsTags.includes(id)) {
    selectedObsTags = selectedObsTags.filter(x => x !== id);
  } else {
    selectedObsTags.push(id);
  }
  renderObsUi();
  updateConsole();
  saveDraftState();
}

function onObsCommentInput() {
  const el = document.getElementById("obsCommentInput");
  obsCommentText = el ? el.value : "";
  renderObsUi();
  updateConsole();
  saveDraftState();
}

function clearObservations() {
  selectedObsTags = [];
  obsCommentText = "";
  const el = document.getElementById("obsCommentInput");
  if (el) el.value = "";
  renderObsUi();
  updateConsole();
  saveDraftState();
  showToast("ล้างอาการหน้างานแล้ว (กลับสู่สูตรฐานของสนาม)");
}


function syncRunStatusUi() {
  const finBtn = document.getElementById("btnStatusFinish");
  const dnfBtn = document.getElementById("btnStatusDnf");
  const wrap = document.getElementById("lapTimeWrap");
  const note = document.getElementById("dnfNoteStrip");
  const isDnf = runStatus === "dnf";
  if (finBtn) finBtn.classList.toggle("active", !isDnf);
  if (dnfBtn) dnfBtn.classList.toggle("active", isDnf);
  if (wrap) wrap.style.display = isDnf ? "none" : "block";
  if (note) note.classList.toggle("show", isDnf);
}

function startTrainingSession() {
  const r0 = computeRecommendation({ forceGen0: true });
  const snap0 = extractParamsSnapshot(r0);
  const first = computeCoachFirstSchedule(r0.effectiveW, currentModel);

  trainingStarted = true;
  waitingForCheckpoint = true;
  coachTargetGen = first.targetGen;
  coachTargetReason = first.reason;
  lastAppliedParams = snap0;
  prevAppliedParams = null; // initial setup -> no dim/diff yet
  runStatus = "finished";
  lastLoggedFix = null;

  document.getElementById("genInput").value = first.targetGen;
  document.getElementById("timeInput").value = "";
  syncRunStatusUi();
  updateConsole();
  saveDraftState();
  showToast(`🚀 เริ่มเทรน Gen 0 แล้ว • ปล่อยรันถึง Gen ${first.targetGen} ค่อยกลับมากรอก`);
}

function resumeExistingSession() {
  trainingStarted = true;
  waitingForCheckpoint = false;
  runStatus = "finished";
  const gEl = document.getElementById("genInput");
  if (gEl && (Number(gEl.value) || 0) <= 0) gEl.value = 10;
  syncRunStatusUi();
  updateConsole();
  saveDraftState();
  if (gEl) { gEl.focus(); gEl.select(); }
}

function onCoachInputEdited() {
  const rawTime = (document.getElementById("timeInput").value || "").trim();
  if (rawTime !== "" || runStatus === "dnf") {
    waitingForCheckpoint = false;
    if (phaseOverrideAutoRelease && phaseOverride === "p3") {
      phaseOverride = "auto";
      phaseOverrideAutoRelease = false;
      ["auto", "p1", "p2", "p3", "shock"].forEach(id => {
        const tab = document.getElementById("tab_" + id);
        if (tab) tab.classList.toggle("active", id === "auto");
      });
    }
  } else {
    // User cleared the time back to empty -> go back to waiting state showing active settings
    waitingForCheckpoint = true;
  }
  updateConsole();
  saveDraftState();
}

function onSetupInputChanged() {
  const pRaw = parseInt(document.getElementById("popInput").value, 10) || 0;
  if (pRaw > 0) saveUserLevelPop(pRaw);
  // If pre-start, recompute first target Gen cleanly based on new Weights
  if (!trainingStarted) {
    updateConsole();
    saveDraftState();
    return;
  }
  // If training started at Gen 0 with 0 logs yet, update first checkpoint & baseline snapshot
  const track = getActiveTrackFromGrid();
  const modelLogs = loadLogsForId(track.id).filter(l => (l.model || "Virgil") === currentModel);
  if (modelLogs.length === 0 && waitingForCheckpoint) {
    const r0 = computeRecommendation({ forceGen0: true });
    lastAppliedParams = extractParamsSnapshot(r0);
    const first = computeCoachFirstSchedule(r0.effectiveW, currentModel);
    coachTargetGen = first.targetGen;
    coachTargetReason = first.reason;
    document.getElementById("genInput").value = first.targetGen;
  }
  updateConsole();
  saveDraftState();
}

function setRunStatus(status) {
  runStatus = status === "dnf" ? "dnf" : "finished";
  if (runStatus === "dnf") {
    waitingForCheckpoint = false;
  } else {
    const rawTime = (document.getElementById("timeInput").value || "").trim();
    if (rawTime === "") waitingForCheckpoint = true;
  }
  syncRunStatusUi();
  updateConsole();
  saveDraftState();
  if (runStatus === "finished") {
    const tEl = document.getElementById("timeInput");
    if (tEl) { tEl.focus(); tEl.select(); }
  }
}


function toggleAutoStag() {
  autoStagEnabled = !autoStagEnabled;
  const btn = document.getElementById("autoStagBtn");
  if (btn) btn.classList.toggle("on", autoStagEnabled);
  updateConsole();
  saveDraftState();
  showToast(autoStagEnabled ? "เปิดคำนวณ Stagnant Gens อัตโนมัติแล้ว" : "สลับเป็นกรอก Stagnant Gens เอง");
}

function onStagManualInput() {
  if (autoStagEnabled) {
    autoStagEnabled = false;
    const btn = document.getElementById("autoStagBtn");
    if (btn) btn.classList.remove("on");
  }
  updateConsole();
  saveDraftState();
}


function renderActualBrainUi(track, model) {
  const ab = getEffectiveActualBrain(track, model);
  const setV = (id, v) => {
    const el = document.getElementById(id);
    if (el && document.activeElement !== el) el.value = String(v);
  };
  setV("abRays", ab.rays);
  setV("abFov", ab.fov);
  setV("abRange", ab.range);
  setV("abCurve", ab.curvePreview);
  const parsedH = parseHiddenKey(ab.hiddenKey);
  setV("abLayerMode", parsedH.mode);
  setV("abL1", parsedH.l1);
  setV("abL2", parsedH.l2);
  const l1W = document.getElementById("abL1Wrap");
  const l2W = document.getElementById("abL2Wrap");
  if (l1W) l1W.style.display = parsedH.mode >= 1 ? "block" : "none";
  if (l2W) l2W.style.display = parsedH.mode >= 2 ? "block" : "none";

  const tBtn = (id, on) => { const el = document.getElementById(id); if (el) el.classList.toggle("on", !!on); };
  tBtn("abSpeedBtn", ab.speed);
  tBtn("abSteerBtn", ab.steering);
  tBtn("abSlipBtn", ab.slip);
  tBtn("abPosBtn", ab.trackPos);

  const rngMEl = document.getElementById("abRangeMeters");
  if (rngMEl) rngMEl.textContent = `~${studsToM(ab.range)}m`;

  const calcEl = document.getElementById("abCalcWeights");
  if (calcEl) calcEl.textContent = `≈ ${ab.weights} weights`;

  const sumEl = document.getElementById("actualBrainSummary");
  const tagEl = document.getElementById("actualBrainTag");
  const senseStr = formatSensesStr(ab, "short0");
  if (sumEl) {
    sumEl.textContent = `🧠 สมองที่ใช้จริง: ${ab.rays}R / ${ab.fov}° / Rng ${ab.range} / Crv ${ab.curvePreview} (${senseStr} • ${ab.weights}w)`;
  }
  const savedForModel = trackSavedBrains[model] || null;
  if (tagEl) {
    if (savedForModel) {
      tagEl.textContent = "💾 เมมไว้แล้ว";
      tagEl.className = "badge green";
    } else {
      tagEl.textContent = ab.isCustom ? "ปรับเอง" : "ตามแนะนำ";
      tagEl.className = ab.isCustom ? "badge amber" : "badge neutral";
    }
  }
  const clearBtn = document.getElementById("btnClearSavedBrain");
  if (clearBtn) clearBtn.style.display = savedForModel ? "inline-block" : "none";

  const qSaveBrainBtn = document.getElementById("btnQuickSaveBrain");
  if (qSaveBrainBtn) {
    qSaveBrainBtn.classList.toggle("ok", !!savedForModel);
    if (savedForModel) {
      const s = savedForModel;
      const pbPart = s.bestTime ? ` • PB ${fmtTime(s.bestTime)}` : "";
      qSaveBrainBtn.title = `เมมสมอง ${model} ไว้แล้ว: ${s.rays}R/${s.fov}°/${s.range}/C${s.curvePreview} (${s.weights}w${pbPart}) — คลิกเพื่ออัปเดต`;
    } else {
      qSaveBrainBtn.title = `เมมสมอง ${model} ตอนนี้ (${ab.weights}w) ลงสนามนี้`;
    }
  }
}

function readActualBrainFromDom() {
  const track = getActiveTrackFromGrid();
  const base = getEffectiveActualBrain(track, currentModel);
  const modeVal = parseInt(document.getElementById("abLayerMode").value, 10) || 0;
  const l1Val = Math.min(24, Math.max(1, parseInt(document.getElementById("abL1").value, 10) || 6));
  const l2Val = Math.min(24, Math.max(1, parseInt(document.getElementById("abL2").value, 10) || 8));
  return {
    rays: parseInt(document.getElementById("abRays").value, 10) || base.rays,
    fov: parseInt(document.getElementById("abFov").value, 10) || base.fov,
    range: parseInt(document.getElementById("abRange").value, 10) || base.range,
    curvePreview: parseInt(document.getElementById("abCurve").value, 10) || 0,
    hiddenKey: buildHiddenKey(modeVal, l1Val, l2Val),
    speed: base.speed,
    steering: base.steering,
    slip: base.slip,
    trackPos: base.trackPos
  };
}

function onActualBrainLayerModeChange() {
  const modeVal = parseInt(document.getElementById("abLayerMode").value, 10) || 0;
  const l1El = document.getElementById("abL1");
  const l2El = document.getElementById("abL2");
  if (modeVal === 1 && l1El && !(parseInt(l1El.value, 10) >= 1)) l1El.value = "6";
  if (modeVal === 2) {
    if (l1El && !(parseInt(l1El.value, 10) >= 1)) l1El.value = "12";
    if (l2El && !(parseInt(l2El.value, 10) >= 1)) l2El.value = "8";
  }
  onActualBrainEdit();
}

function onActualBrainEdit() {
  actualBrainCustom = readActualBrainFromDom();
  updateConsole();
  saveDraftState();
}

function toggleActualSense(key) {
  const cur = readActualBrainFromDom();
  cur[key] = !cur[key];
  actualBrainCustom = cur;
  updateConsole();
  saveDraftState();
}

function applyActualWeightsToInput() {
  const track = getActiveTrackFromGrid();
  const ab = getEffectiveActualBrain(track, currentModel);
  document.getElementById("weightsInput").value = ab.weights;
  updateConsole();
  saveDraftState();
  showToast(`ใส่ค่า Weights = ${ab.weights}w จากสมองที่ใช้จริงแล้ว (คง Max Pop ตามเลเวลเดิม)`);
}


function applySavedBrainToInputs(sb, updatePopAndW) {
  if (!sb) return;
  actualBrainCustom = {
    rays: sb.rays,
    fov: sb.fov,
    range: sb.range,
    curvePreview: sb.curvePreview,
    speed: !!sb.speed,
    steering: !!sb.steering,
    slip: !!sb.slip,
    trackPos: !!sb.trackPos,
    hiddenKey: sb.hiddenKey || "direct"
  };
  if (updatePopAndW) {
    const wEl = document.getElementById("weightsInput");
    const pEl = document.getElementById("popInput");
    if (wEl && sb.weights > 0) wEl.value = String(sb.weights);
    if (pEl && sb.pop > 0) pEl.value = String(sb.pop);
  }
}

function saveActualBrainToTrack() {
  const r = computeRecommendation();
  const ab = getEffectiveActualBrain(r.track, currentModel);

  // If grid has pieces but track isn't saved yet, auto-save the track first!
  if (!activeSavedTrackId && placedPieces.length > 0) {
    saveCurrentTrack(false);
  }

  const tid = activeSavedTrackId || "draft";
  const stats = summarizeModelLogsForTrack(tid, currentModel, r.refGold, r.targetSec);
  const bestTime = stats.pb !== null ? stats.pb : (r.timeSec > 0 ? r.timeSec : null);
  const bestGen = stats.pbGen !== null ? stats.pbGen : (r.evalGen > 0 ? r.evalGen : null);

  const snapshot = {
    rays: ab.rays,
    fov: ab.fov,
    range: ab.range,
    curvePreview: ab.curvePreview,
    speed: !!ab.speed,
    steering: !!ab.steering,
    slip: !!ab.slip,
    trackPos: !!ab.trackPos,
    hiddenKey: ab.hiddenKey || "direct",
    hiddenLabel: hiddenKeyToLabel(ab.hiddenKey),
    weights: ab.weights,
    pop: r.effectivePop,
    bestTime,
    bestGen,
    savedAt: new Date().toISOString()
  };

  trackSavedBrains[currentModel] = snapshot;
  applySavedBrainToInputs(snapshot, true);

  if (activeSavedTrackId) {
    syncActiveTrackInLibrary();
  }
  saveDraftState(true);
  updateConsole();

  const pbTxt = bestTime ? ` • PB ${fmtTime(bestTime)}` : "";
  const trkName = customTrackName || (activeSavedTrackId ? "สนามนี้" : "ร่างปัจจุบัน");
  showToast(`💾 เมมสมอง ${currentModel} (${snapshot.hiddenLabel} ${snapshot.weights}w${pbTxt}) ลง "${trkName}" แล้ว!`);
}

function clearSavedBrainFromTrack() {
  if (!trackSavedBrains[currentModel]) return;
  delete trackSavedBrains[currentModel];
  actualBrainCustom = null;
  if (activeSavedTrackId) {
    syncActiveTrackInLibrary();
  }
  saveDraftState(true);
  updateConsole();
  showToast(`ลบสมองที่เมมไว้ของ ${currentModel} แล้ว (กลับสู่สเปกแนะนำอัตโนมัติ)`);
}

function resetActualBrainToRec() {
  actualBrainCustom = null;
  updateConsole();
  saveDraftState();
  showToast("ซิงก์สมองที่ใช้จริงกลับตามสเปกที่แนะนำแล้ว");
}

function buildShareCardForModel(trackName, modeStr, distStr, refGold, isUserGold, modelName, brainObj, popVal, bestTime, bestGen) {
  const senses = formatSensesStr(brainObj, "status");
  const hLbl = brainObj.hiddenLabel || hiddenKeyToLabel(brainObj.hiddenKey);
  const timeTxt = bestTime && bestTime > 0
    ? `${fmtTime(bestTime)}${bestGen ? ` (Gen ${bestGen})` : ""}`
    : "ยังไม่มีสถิติเวลา";
  const lines = [
    `🏁 สนาม: ${trackName}${modeStr && modeStr !== "-" ? ` (${modeStr} • ${distStr})` : ""}`,
    `🤖 โมเดล: ${modelName} | ⏱️ สถิติที่ทำได้: ${timeTxt} | 🥇 Gold: ${isUserGold ? "" : "~"}${fmtTime(refGold)}`,
    `🧠 การตั้งค่าสมอง (Brain Setup):`,
    `• Distance Rays: ${brainObj.rays} เส้น | FOV: ${brainObj.fov}° | Range: ${fmtRangeStuds(brainObj.range)} | Curve Preview: ${brainObj.curvePreview}`,
    `• Extra Senses: ${senses}`,
    `• Hidden Layers: ${hLbl} (≈ ${brainObj.weights} weights) | Pop: ${popVal || 40} คัน/Gen`,
    `🛠️ Tuning Console ${APP_VERSION}`
  ];
  return lines.join("\n");
}

function copyShareBuildCard(trackId, preferredModel, evt) {
  if (evt) evt.stopPropagation();

  // Case A: Share directly from current active Console state
  if (!trackId) {
    const r = lastRec || computeRecommendation();
    const tid = r.track.id;
    const stats = summarizeModelLogsForTrack(tid, currentModel, r.refGold, r.targetSec);
    const sb = trackSavedBrains[currentModel] || null;
    const brainObj = getEffectiveActualBrain(r.track, currentModel);
    const bestTime = stats.pb !== null ? stats.pb : (sb && sb.bestTime ? sb.bestTime : (r.timeSec > 0 ? r.timeSec : null));
    const bestGen = stats.pbGen !== null ? stats.pbGen : (sb && sb.bestGen ? sb.bestGen : (r.evalGen > 0 ? r.evalGen : null));
    const popVal = r.effectivePop || (sb && sb.pop) || 40;
    const txt = buildShareCardForModel(
      r.track.name, r.track.mode, r.track.dist, r.refGold, r.track.isUserGold,
      currentModel, brainObj, popVal, bestTime, bestGen
    );
    copyText(txt, `📤 คัดลอกการ์ดแชร์บิลด์ ${currentModel} (${brainObj.weights}w) แล้ว!`);
    return;
  }

  // Case B: Share from Saved Track Shelf or Dante Hub by trackId
  const list = loadSavedTracks();
  const found = list.find(t => t.id === trackId);
  if (!found) {
    copyShareBuildCard(null, preferredModel);
    return;
  }
  const a = analyzePiecesArray(found.pieces || []);
  const m = found.medals || {};
  const goldUser = parseTime(m.gold);
  const fastUser = parseTime(m.fastest);
  const refGold = goldUser > 0 ? goldUser : (a.valid ? a.estGold : 10.0);
  const targetSec = fastUser > 0 ? fastUser : calcDefaultWrTarget(refGold);
  const sb = found.savedBrains || {};
  const modeStr = a.valid ? a.mode : (found.summary && found.summary.mode) || "-";
  const distStr = a.valid ? a.distStr : (found.summary && found.summary.distStr) || "-";

  const modelsToInclude = [];
  if (preferredModel) {
    modelsToInclude.push(preferredModel);
  } else {
    if (sb.Virgil) modelsToInclude.push("Virgil");
    if (sb.Dante) modelsToInclude.push("Dante");
    if (modelsToInclude.length === 0) modelsToInclude.push("Virgil");
  }

  const blocks = modelsToInclude.map(mdl => {
    const stats = summarizeModelLogsForTrack(found.id, mdl, refGold, targetSec);
    let brainObj = sb[mdl];
    let popVal = (brainObj && brainObj.pop) || 40;
    if (!brainObj) {
      if (mdl === "Dante") {
        const p = analyzeTrackPortfolio();
        brainObj = p.danteBrain;
        popVal = getUserLevelPop();
      } else if (a.valid) {
        const b = a.brain;
        brainObj = {
          rays: b.rays, fov: b.fov, range: b.range, curvePreview: b.curvePreview,
          speed: b.needSpeed, steering: b.needSteering, slip: b.needSlip, trackPos: b.needTrackPos,
          hiddenKey: hiddenLayersToKey(b.hiddenLayers), hiddenLabel: b.hiddenLabel, weights: b.estWeights
        };
      } else {
        brainObj = { rays: 7, fov: 105, range: 200, curvePreview: 1, speed: false, steering: false, slip: false, trackPos: false, hiddenKey: "direct", hiddenLabel: "None (Direct)", weights: 18 };
      }
    }
    const bestTime = stats.pb !== null ? stats.pb : (brainObj.bestTime || null);
    const bestGen = stats.pbGen !== null ? stats.pbGen : (brainObj.bestGen || null);
    return buildShareCardForModel(found.name, modeStr, distStr, refGold, goldUser > 0, mdl, brainObj, popVal, bestTime, bestGen);
  });

  copyText(blocks.join("\n\n"), `📤 คัดลอกการ์ดแชร์บิลด์ "${found.name}" แล้ว!`);
}

function renderParamGlossary() {
  const el = document.getElementById("paramGlossaryGrid");
  if (!el) return;
  const makeCard = (title, keys) => `
    <div class="glossary-card">
      <h4>${title}</h4>
      ${keys.map(k => `<div class="glossary-item"><strong>${PARAM_INFO[k].label}:</strong> ${PARAM_INFO[k].detail}</div>`).join("")}
    </div>
  `;
  const brainCard = `
    <div class="glossary-card">
      <h4>🧠 BRAIN &amp; SENSORS (ค่าสมอง AI)</h4>
      ${BRAIN_GLOSSARY.map(it => `<div class="glossary-item"><strong>${it.name}:</strong> ${it.desc}</div>`).join("")}
    </div>
  `;
  el.innerHTML =
    makeCard("🏆 REWARDS (รางวัลให้คะแนน)", ["progress", "finish", "lap", "speed", "survival"]) +
    makeCard("⚠️ PENALTIES (บทลงโทษหักคะแนน)", ["smooth", "center", "wall", "road"]) +
    makeCard("🧬 EVOLUTION (พันธุกรรม & การกลายพันธุ์)", ["elites", "rate", "strength", "crossover"]) +
    brainCard;
}

function applyParamDescUi() {
  const wrap = document.getElementById("paramColumnsWrap");
  const btn = document.getElementById("toggleParamDescBtn");
  if (wrap) wrap.classList.toggle("show-desc", !!showParamDescriptions);
  if (btn) {
    btn.classList.toggle("on", !!showParamDescriptions);
    btn.textContent = showParamDescriptions ? "📖 ซ่อนคำอธิบาย" : "📖 คำอธิบายค่า";
  }
}

function toggleParamDescriptions() {
  showParamDescriptions = !showParamDescriptions;
  safeSetStorage(DESC_PREF_KEY, showParamDescriptions ? "1" : "0");
  applyParamDescUi();
}

function toggleSingleParamTip(btn, evt) {
  if (evt) evt.stopPropagation();
  const row = btn && btn.closest ? btn.closest(".param-row") : null;
  if (row) row.classList.toggle("tip-open");
}

function clearLoggedFixCarryover() {
  const cur = lastRec || computeRecommendation();
  const trackId = cur && cur.track ? cur.track.id : "";
  const evalGen = (cur && cur.lastLog) ? (Number(cur.lastLog.gen) || 0) : 0;
  lastLoggedFix = {
    trackId,
    model: currentModel,
    gen: evalGen,
    tags: [],
    comment: "",
    dismissed: true
  };
  const rClean = computeRecommendation();
  lastAppliedParams = extractParamsSnapshot(rClean);
  saveDraftState();
  updateConsole();
  showToast("ล้างสูตรแก้อาการของรอบล่าสุดแล้ว (ซิงก์ค่าตั้งต้นให้ตรงกับหน้าจอ)");
}


function hydrateCoachFromModelLogs(trackId, model) {
  const modelLogs = loadLogsForId(trackId)
    .filter(l => (l.model || "Virgil") === model)
    .sort((a, b) => a.gen - b.gen);
  if (modelLogs.length > 0) {
    const last = modelLogs[modelLogs.length - 1];
    const effW = Number(last.weights) || (model === "Dante" ? 512 : 16);
    const sched = computeCoachNextSchedule({
      lastGen: Number(last.gen) || 0,
      phaseKey: last.phaseKey || "p1",
      isDnf: !!(last.dnf || !last.time || last.time <= 0),
      stag: Number(last.stag) || 0,
      effectiveW: effW,
      model,
      p1EndGen: effW <= 24 ? 20 : (effW <= 150 ? 25 : 30)
    });
    trainingStarted = true;
    waitingForCheckpoint = true;
    coachTargetGen = sched.targetGen;
    coachTargetReason = sched.reason;
    const sameDismissed = !!(lastLoggedFix && lastLoggedFix.dismissed && lastLoggedFix.trackId === trackId && lastLoggedFix.model === model && lastLoggedFix.gen === (Number(last.gen) || 0));
    lastLoggedFix = sameDismissed ? lastLoggedFix : buildLoggedFixFromLog(trackId, model, last);
    lastAppliedParams = last.recParams ? { ...last.recParams } : null;
    prevAppliedParams = last.prevParams ? { ...last.prevParams } : null;
    if (!lastAppliedParams) {
      const tmpRec = computeRecommendation();
      lastAppliedParams = extractParamsSnapshot(tmpRec);
    }
    document.getElementById("genInput").value = sched.targetGen;
    document.getElementById("timeInput").value = "";
    runStatus = "finished";
    syncRunStatusUi();
  } else {
    trainingStarted = false;
    waitingForCheckpoint = false;
    lastAppliedParams = null;
    prevAppliedParams = null;
    lastLoggedFix = null;
    document.getElementById("timeInput").value = "";
    runStatus = "finished";
    syncRunStatusUi();
  }
}

function setModel(m) {
  currentModel = m;
  lastLoggedFix = null;
  document.getElementById("btnVirgil").classList.toggle("active", m === "Virgil");
  document.getElementById("btnDante").classList.toggle("active", m === "Dante");
  const lv = document.getElementById("labBtnVirgil");
  const ld = document.getElementById("labBtnDante");
  if (lv) lv.classList.toggle("active", m === "Virgil");
  if (ld) ld.classList.toggle("active", m === "Dante");
  const track = getActiveTrackFromGrid();
  if (trackSavedBrains[m]) {
    applySavedBrainToInputs(trackSavedBrains[m], true);
  } else {
    actualBrainCustom = null;
    const wEl = document.getElementById("weightsInput");
    if (wEl) wEl.value = "0";
  }
  hydrateCoachFromModelLogs(track.id, m);
  updateConsole();
  saveDraftState();
}

function setPhaseOverride(mode, skipSave) {
  phaseOverride = mode;
  phaseOverrideAutoRelease = false;
  ["auto", "p1", "p2", "p3", "shock"].forEach(id => {
    document.getElementById("tab_" + id).classList.toggle("active", id === mode);
  });
  updateConsole();
  if (!skipSave) saveDraftState();
}


function finishShockToPhase3() {
  const oldApplied = lastAppliedParams ? { ...lastAppliedParams } : null;
  phaseOverride = "p3";
  phaseOverrideAutoRelease = true;
  ["auto", "p1", "p2", "p3", "shock"].forEach(id => {
    const tab = document.getElementById("tab_" + id);
    if (tab) tab.classList.toggle("active", id === "p3");
  });
  const rP3 = computeRecommendation();
  prevAppliedParams = oldApplied;
  lastAppliedParams = extractParamsSnapshot(rP3);
  const step = (currentModel === "Dante" || rP3.effectiveW > 70) ? 25 : 20;
  const baseG = Math.max(0, Number(rP3.evalGen) || 0);
  coachTargetGen = baseG + step;
  coachTargetReason = `+${step} Gen • กลับ Phase 3 รีดเวลา`;
  document.getElementById("genInput").value = coachTargetGen;
  document.getElementById("timeInput").value = "";
  runStatus = "finished";
  waitingForCheckpoint = true;
  syncRunStatusUi();
  updateConsole();
  saveDraftState();
  showToast(`จบ Shock แล้ว • ดึงสไลเดอร์ตามตัวที่เรืองแสง แล้วรันต่อถึง Gen ${coachTargetGen}`);
}

function resetInputs() {
  document.getElementById("weightsInput").value = 0;
  document.getElementById("popInput").value = getUserLevelPop();
  document.getElementById("genInput").value = 0;
  document.getElementById("timeInput").value = "";
  document.getElementById("stagInput").value = 0;
  runStatus = "finished";
  trainingStarted = false;
  waitingForCheckpoint = false;
  lastAppliedParams = null;
  prevAppliedParams = null;
  lastLoggedFix = null;
  syncRunStatusUi();
  autoStagEnabled = true;
  const aBtn = document.getElementById("autoStagBtn");
  if (aBtn) aBtn.classList.add("on");
  selectedObsTags = [];
  obsCommentText = "";
  const cEl = document.getElementById("obsCommentInput");
  if (cEl) cEl.value = "";
  renderObsUi();
  setPhaseOverride("auto");
  showToast("รีเซ็ตกลับไปเริ่มต้นที่ Gen 0 แล้ว");
}


function updateConsole() {
  const r = computeRecommendation();
  lastRec = r;

  // 1. Compact Header Strip (Model, Goals, Track Subtitle, Badges)
  const gMini = document.getElementById("goalMiniStrip");
  if (gMini) {
    gMini.innerHTML = `
      <span class="m-gold" title="Gold">🥇 ${r.track.isUserGold ? "" : "~"}${fmtTime(r.refGold)}</span>
      <span class="m-fast" title="เป้าเร็วสุดที่คาดไว้">⚡ ${r.fastestCustom > 0 ? "" : "~"}${fmtTime(r.targetSec)}</span>
    `;
  }
  const subMeta = document.getElementById("trackSubMeta");
  if (subMeta) {
    subMeta.textContent = r.track.hasGrid
      ? `${r.track.mode} • ${r.track.dist} • ${r.track.archetype.label}`
      : `ยังไม่ได้วาดกริด 16×16 (กด 🗺️ เพื่อวาด)`;
  }
  document.getElementById("tierBadge").textContent = `${r.effectiveW}w`;

  const mBadge = document.getElementById("medalStatusBadge");
  if (r.medalStatus && r.medalStatus.text) {
    mBadge.style.display = "inline-flex";
    mBadge.textContent = r.medalStatus.text;
    mBadge.className = r.medalStatus.cls;
  } else if (r.evalGen > 0 && r.timeSec <= 0) {
    mBadge.style.display = "inline-flex";
    mBadge.textContent = "🚧 DNF";
    mBadge.className = "badge red";
  } else {
    mBadge.style.display = "none";
  }

  // 2. Left Coach Card (Pre-start vs Active Coach Loop)
  syncRunStatusUi();
  const preBox = document.getElementById("coachPreStartBox");
  const actBox = document.getElementById("coachActiveBox");
  if (preBox && actBox) {
    if (!r.isCoachActive) {
      preBox.style.display = "flex";
      actBox.style.display = "none";
      const firstSched = computeCoachFirstSchedule(r.effectiveW, currentModel);
      const preSub = document.getElementById("coachPreStartSub");
      if (preSub) {
        preSub.innerHTML = `ตั้งสไลเดอร์ฝั่งขวา (<strong>${currentModel} ~${r.effectiveW}w • Pop ${r.effectivePop}</strong>) แล้วกดปุ่มเริ่ม — รอบแรกจะนัดเช็กที่ <strong>Gen ${firstSched.targetGen}</strong>`;
      }
    } else {
      preBox.style.display = "none";
      actBox.style.display = "flex";

      const targetDisplay = r.isWaitingMode ? (coachTargetGen || r.coachSched.targetGen) : r.inputGen;
      const reasonDisplay = r.isWaitingMode ? (coachTargetReason || r.coachSched.reason) : (r.isLivePreview ? "พรีวิวก่อนบันทึก" : r.coachSched.reason);
      const reasonEl = document.getElementById("coachReasonTag");
      if (reasonEl) reasonEl.textContent = reasonDisplay;

      const timeEl = document.getElementById("timeInput");
      if (timeEl) {
        if (r.lastLog && r.lastLog.time > 0) {
          timeEl.placeholder = `เดิม ${fmtTime(r.lastLog.time)} • พิมพ์เวลาแล้วกด Enter`;
        } else {
          timeEl.placeholder = "พิมพ์เวลาต่อรอบ เช่น 6.85 แล้วกด Enter";
        }
      }

      const logBtn = document.getElementById("btnPrimaryLog");
      if (logBtn) {
        const gVal = Math.max(0, Math.floor(parseFloat(document.getElementById("genInput").value) || 0));
        logBtn.textContent = runStatus === "dnf"
          ? `✅ บันทึก Gen ${gVal} (🚧 DNF) & รับค่านัดถัดไป`
          : `✅ บันทึกผล Gen ${gVal} & รับค่าถัดไป (Enter)`;
      }

      // Clean Honest PB / Stagnation Strip (Left)
      const stagStrip = document.getElementById("stagLiveStrip");
      const stagCnt = document.getElementById("stagLiveCount");
      const stagLiveH = document.getElementById("stagLiveHint");
      const fbL = r.feedback || {};
      const isCreepAlert = !!(fbL.isMicroCreep && r.stag < 20);
      const pbLbl = fbL.activeBestTime !== null && fbL.activeBestTime !== undefined
        ? `PB: <strong>${fmtTime(fbL.activeBestTime)}</strong>${fbL.activeBestGen !== null ? ` @G${fbL.activeBestGen}` : ""}`
        : `ยังไม่จบ`;
      if (stagCnt) stagCnt.innerHTML = pbLbl;
      if (stagLiveH) {
        if (fbL.isFixRegression) {
          stagLiveH.textContent = `⚖️ ถอย +${fbL.fixRegressionDelta.toFixed(2)}s หลังแก้ Penalty (รอฟื้น)`;
        } else if (fbL.postShockBreakout) {
          stagLiveH.textContent = `🔥 หลุดหลุมหลัง Shock!`;
        } else if (fbL.postShockSettle) {
          stagLiveH.textContent = `✨ กำลังฟื้นหลัง Mini Shock`;
        } else if (isCreepAlert) {
          stagLiveH.textContent = `🐌 คืบช้า ${fbL.creepGens}G`;
        } else if (r.stagInfo.status === "pb") {
          stagLiveH.textContent = `🔥 ทุบ PB ใหม่!`;
        } else if (r.stag > 0) {
          stagLiveH.textContent = `ไม่ทุบ PB ${r.stag}G${autoStagEnabled ? "" : " (แก้เอง)"}`;
        } else {
          stagLiveH.textContent = autoStagEnabled ? "จังหวะกำลังดี" : "โหมดแก้เอง";
        }
      }
      if (stagStrip) {
        const stCls = (fbL.isFixRegression || fbL.postShockSettle)
          ? ""
          : (isCreepAlert
              ? "shock"
              : (autoStagEnabled
                  ? (r.stagInfo.status === "pb" ? "pb" : (r.stagInfo.status === "shock" ? "shock" : (r.stagInfo.status === "warn" ? "warn" : "")))
                  : ""));
        stagStrip.className = `stag-live-strip ${stCls}`;
      }
    }
  }

  // 3. Collapsed Setup Drawer & Actual Brain
  const setupSum = document.getElementById("setupSummaryText");
  if (setupSum) {
    const tStr = r.fastestCustom > 0 ? fmtTime(r.targetSec) : `~${fmtTime(r.targetSec)}`;
    setupSum.textContent = `⚙️ ตั้งค่า: ${r.effectiveW}w • Max Pop ${r.effectivePop} • เป้า ${tStr}`;
  }
  const stagHintEl = document.getElementById("stagHint");
  const aBtn = document.getElementById("autoStagBtn");
  if (aBtn) aBtn.classList.toggle("on", autoStagEnabled);
  if (stagHintEl) {
    stagHintEl.textContent = autoStagEnabled ? r.stagInfo.hint : "โหมดกรอกเอง (กด ⚡ Auto เพื่อคำนวณจาก Log)";
    stagHintEl.className = `stag-hint ${autoStagEnabled ? (r.stagInfo.status === "pb" ? "pb" : (r.stagInfo.status === "shock" ? "shock" : (r.stagInfo.status === "warn" ? "warn" : ""))) : ""}`;
  }
  renderActualBrainUi(r.track, currentModel);

  let brainSpecHtml = "";
  if (currentModel === "Virgil") {
    const v = r.track.vSpec;
    brainSpecHtml = `
      <div class="spec-list">
        <div><strong>Rays / FOV / Range:</strong> <span>${v.rays}</span></div>
        <div><strong>Extra Senses:</strong> <span>${v.senses}</span></div>
        <div><strong>Hidden Layers:</strong> <span>${v.layers}</span></div>
      </div>
    `;
  } else {
    const dRec = getRecommendedBrainObj(r.track, "Dante");
    brainSpecHtml = `
      <div class="spec-list">
        <div><strong>Rays / FOV / Range:</strong> <span>${dRec.rays} เส้น • FOV ${dRec.fov}° • Range ${fmtRangeStuds(dRec.range)}</span></div>
        <div><strong>Extra Senses:</strong> <span>${formatSensesStr(dRec, "on")} • Curve preview = ${dRec.curvePreview}</span></div>
        <div><strong>Hidden Layers:</strong> <span>${dRec.hiddenLabel || dRec.hiddenKey} ≈ ${dRec.weights}w (ใช้ Max Pop ตามเลเวล • ห้ามล้างสมองข้ามสนาม)</span></div>
      </div>
    `;
  }
  document.getElementById("brainSpecBox").innerHTML =
    `<strong>สเปกสมองที่แนะนำ (${currentModel}):</strong>` + brainSpecHtml;

  // 4. Right Panel Top Bar: Phase Badge, Collapsible Phase Override & Compact Optimizer Chip
  const badge = document.getElementById("phaseBadge");
  badge.textContent = r.phase + (phaseOverride !== "auto" ? " [Manual]" : "");
  badge.className = r.badgeClass;

  const poToggle = document.getElementById("phaseOverrideToggleBtn");
  const poBar = document.getElementById("phaseOverrideBar");
  if (poToggle) {
    poToggle.textContent = phaseOverride === "auto" ? "⚙️ Auto ▾" : `⚙️ ${phaseOverride.toUpperCase()} ▾`;
    poToggle.classList.toggle("on", phaseOverride !== "auto");
  }
  if (poBar) poBar.classList.toggle("open", phaseOverrideOpen || phaseOverride !== "auto");

  const currSnap = extractParamsSnapshot(r);
  let diffRefSnap = null;
  if (r.isLivePreview || (phaseOverride !== "auto" && (lastAppliedParams || (r.lastLog && r.lastLog.recParams)))) {
    diffRefSnap = lastAppliedParams || (r.lastLog && r.lastLog.recParams) || null;
  } else if (r.isWaitingMode && r.lastLog && (prevAppliedParams || r.lastLog.prevParams)) {
    diffRefSnap = prevAppliedParams || r.lastLog.prevParams || null;
  }
  const changedCount = diffRefSnap ? countChangedParams(currSnap, diffRefSnap) : -1;
  const nextG = r.isLivePreview ? r.coachSched.targetGen : (coachTargetGen || r.coachSched.targetGen);

  // 5. RULE: 1 ROUND = 1 SINGLE PRIORITY-RESOLVED DECISION BANNER (Release 3.2: Instant Live Preview!)
  const fb = r.feedback;
  const dBanner = document.getElementById("decisionBanner");
  const hasCeilingIssue = !!(fb.auditIssues && fb.auditIssues.some(it => it.isCeiling));
  if (dBanner) {
    const velStr = fb.priorCount > 0 ? `${fb.dropPer10Gen >= 0 ? "-" : "+"}${Math.abs(fb.dropPer10Gen).toFixed(2)}s/10G` : "";
    const pbMini = (fb.activeBestTime !== null && fb.activeBestTime !== undefined) ? `PB ${fmtTime(fb.activeBestTime)}` : "";
    const shockMeta = fb.totalShocksInRun > 0 ? `Shock รวม ${fb.totalShocksInRun}/${fb.maxTotalShocks}` : null;
    const metaStr = [pbMini, velStr, shockMeta].filter(Boolean).join(" • ");
    const previewTagHtml = r.isLivePreview
      ? `<span class="preview-pill">👁️ พรีวิว Gen ${r.inputGen} • กด Enter บันทึก</span>`
      : "";

    let bCls = "ok";
    let titleHtml = "";
    let bodyHtml = "";
    let actionsHtml = "";

    if (!r.isCoachActive) {
      bCls = "info";
      titleHtml = `🎬 พร้อมเริ่ม Gen 0 — ตั้งสไลเดอร์ 3 คอลัมน์ด้านล่าง แล้วกด "▶ เริ่มเทรนแล้ว"`;
    } else if (fb.shockExhausted || hasCeilingIssue) {
      // Priority 1: Stop / Early-Stop / Brain Ceiling (shown IMMEDIATELY even during Live Preview!)
      bCls = fb.worstSev === "crit" ? "crit" : "warn";
      const ceilItem = (fb.auditIssues || []).find(it => it.isCeiling) || fb.auditIssues[0];
      titleHtml = `${previewTagHtml}${fb.earlyStopShock1
        ? `⚡ Early-Stop: ตัดจบสมอง ${r.actualBrain.weights}w ได้เลย (ประหยัดเวลาไม่รอ Shock 2)`
        : `🛑 สมอง ${r.actualBrain.weights}w อิ่มตัวครบโควตาแล้ว`}`;
      bodyHtml = ceilItem ? `<div class="decision-sub">${escapeHtml(ceilItem.text)}</div>` : "";
      if (currentModel !== "Dante") {
        if (r.isLivePreview) {
          actionsHtml = `<div style="font-size:0.71rem;color:#FDE68A;">💡 กด <strong>Enter</strong> เพื่อบันทึก Gen ${r.inputGen} ก่อน แล้วค่อยกดเก็บสมองนี้เข้าคลัง</div>`;
        } else {
          actionsHtml = `
            <div class="btn-row" style="gap:6px;margin-top:2px;">
              <button type="button" class="warn" style="padding:4px 10px;font-size:0.73rem;" onclick="archiveCurrentRunAndReset()">📦 เก็บสมองนี้เข้าคลัง</button>
              <button type="button" class="primary" style="padding:4px 10px;font-size:0.73rem;" onclick="scrollToExperimentLab()">🧪 ไปเลือกสมองตัวถัดไปใน Brain Lab →</button>
            </div>
          `;
        }
      }
    } else if (r.phaseKey === "shock") {
      // Priority 2: Mini Shock Active
      bCls = "crit";
      const creepTag = (fb.isMicroCreep && r.stag < 20) ? ` (Micro-creep ${fb.creepGens}G)` : "";
      const nextShockIdx = fb.totalShocksInRun + 1;
      const isFinalShock = fb.shockLevel >= 2 || nextShockIdx >= fb.maxTotalShocks;
      titleHtml = `${previewTagHtml}⚡ Mini Shock รอบ ${nextShockIdx}/${fb.maxTotalShocks}${isFinalShock ? " (Lv.2 รอบสุดท้าย)" : ""}${creepTag} — เขย่าถึง Gen ${nextG} แล้วดึงกลับ Phase 3`;
      const p3 = r.p3Preview;
      const p3Mini = `Phase 3 เตรียมดึงกลับ: Wall ${fmtHalf(p3.penalties[2].val)} • Rate ${p3.rate}% • Str ${p3.strength.toFixed(2)} • Cross ${p3.crossover}%`;
      bodyHtml = `<div class="decision-sub">${p3Mini}</div>`;
      if (!r.isLivePreview) {
        actionsHtml = `<div class="btn-row" style="margin-top:2px;"><button type="button" class="primary" style="padding:4px 10px;font-size:0.72rem;" onclick="finishShockToPhase3()">✅ จบ Shock → ดึงกลับ Phase 3</button></div>`;
      }
    } else if (fb.isFixRegression || (r.fieldNotes && r.fieldNotes.length > 0)) {
      // Priority 3: Fix Regression or Active On-Site Fix
      bCls = "fix";
      const isPureFixReg = r.activeObs.length === 0 && fb.isFixRegression;
      titleHtml = `${previewTagHtml}${isPureFixReg
        ? `⚖️ ถอย Penalty อัตโนมัติ (เวลาถอย +${fb.fixRegressionDelta.toFixed(2)}s หลังแก้รอบก่อน) — รันต่อถึง Gen ${nextG}`
        : (r.usingLoggedCarryover
            ? `🔧 ใช้สูตรแก้อาการจาก Gen ${r.evalGen} — ปล่อยรันถึง Gen ${nextG}`
            : `🔧 ปรับแก้หน้างาน (${r.activeObs.length} อาการ) — รันต่อถึง Gen ${nextG}`)}`;
      const listHtml = (r.fieldNotes || []).map(item => {
        const obj = typeof item === "string" ? { type: "normal", text: item } : item;
        const prefix = obj.type === "lv2" ? `<span class="lv2-badge">Lv.2</span>`
          : (obj.type === "backoff" ? `<span class="backoff-badge">BACK-OFF</span>` : "");
        return `<li>${prefix}${escapeHtml(obj.text)}</li>`;
      }).join("");
      const hintLine = (r.brainHints && r.brainHints.length > 0)
        ? `<div style="margin-top:3px;color:#BAE6FD;font-size:0.72rem;">💡 ${r.brainHints.map(h => escapeHtml(h)).join(" • ")}</div>`
        : "";
      bodyHtml = `<div class="decision-sub"><ul>${listHtml}</ul>${hintLine}</div>`;
      if (!isPureFixReg && !r.isLivePreview) {
        actionsHtml = r.usingLoggedCarryover
          ? `<button type="button" class="secondary" style="padding:2px 8px;font-size:0.69rem;" onclick="clearLoggedFixCarryover()">ล้างสูตรแก้</button>`
          : `<button type="button" class="secondary" style="padding:2px 8px;font-size:0.69rem;" onclick="clearObservations()">ล้างอาการ</button>`;
      }
    } else if (fb.postShockBreakout) {
      // Priority 4a: Post-Shock Breakout (improved right out of Shock -> consolidate in Phase 3, never re-shock!)
      bCls = "ok";
      titleHtml = `${previewTagHtml}🔥 หลุดหลุมจาก Mini Shock! ดึงกลับ ${r.phaseKey === "p3" ? "Phase 3" : "Phase 2"} แล้ว ปล่อยรันถึง Gen ${nextG} เพื่อขัดไลน์ใหม่`;
      bodyHtml = `<div class="decision-sub">พักคูลดาวน์ไม่เขย่าซ้ำติดกัน — ปล่อยให้สไลเดอร์ละเอียดเก็บเสี้ยววินาทีจากไลน์ใหม่ก่อน</div>`;
    } else if (fb.postShockSettle) {
      // Priority 4b: Post-Shock Settle Round
      bCls = "info";
      titleHtml = `${previewTagHtml}✨ พักฟื้นหลัง Mini Shock → ดึงกลับ ${r.phaseKey === "p3" ? "Phase 3" : "Phase 2"} แล้ว ปล่อยรันถึง Gen ${nextG} ให้ไลน์เข้าที่`;
      if (fb.activeBestTime !== null && fb.activeBestTime !== undefined) {
        bodyHtml = `<div class="decision-sub">รอให้รถดึงเวลา PB (${fmtTime(fb.activeBestTime)} @G${fb.activeBestGen || 0}) กลับมาหรือทุบสถิติใหม่ก่อนค่อยประเมินรอบถัดไป</div>`;
      }
    } else if (fb.shockCooldownActive && (r.stag >= 20 || fb.isMicroCreep)) {
      // Priority 4c: Active Cooldown after Shock (prevents Micro-Creep ping-ponging back into Shock)
      bCls = "ok";
      titleHtml = `${previewTagHtml}🟢 พักคูลดาวน์หลัง Shock — คง ${r.phaseKey === "p3" ? "Phase 3" : "Phase 2"} ขัดไลน์ต่อถึง Gen ${nextG}`;
      bodyHtml = `<div class="decision-sub">เพิ่งเขย่าไปเมื่อ ${fb.gensSinceLastShock} Gen ก่อน (Shock รวม ${fb.totalShocksInRun}/${fb.maxTotalShocks}) — ปล่อยขัดละเอียดก่อนยังไม่เขย่าซ้ำ</div>`;
    } else if (fb.auditIssues && fb.auditIssues.length > 0 && fb.worstSev !== "ok") {
      // Priority 5: Non-ceiling Sensor Audit Suggestion
      bCls = fb.worstSev === "crit" ? "crit" : "warn";
      titleHtml = `${previewTagHtml}${fb.worstSev === "crit" ? `🔴 แนะนำเช็กเซ็นเซอร์สมอง (${r.actualBrain.weights}w)` : `🟡 ข้อเสนอแนะสมอง (${r.actualBrain.weights}w) • นัดตรวจ Gen ${nextG}`}`;
      bodyHtml = `<div class="decision-sub"><ul>${fb.auditIssues.map(it => `<li>${escapeHtml(it.text)}</li>`).join("")}</ul></div>`;
    } else if (r.momentumHeldP1 && r.phaseKey === "p1") {
      bCls = "info";
      titleHtml = `${previewTagHtml}🚀 เวลายังลงแรง — คง Phase 1 ต่อถึง Gen ${nextG}`;
    } else {
      // Priority 6: Clean Normal Run
      bCls = "ok";
      titleHtml = `${previewTagHtml}${changedCount === 0
        ? `🟢 ไม่ต้องปรับสไลเดอร์ — ปล่อยรันต่อไปถึง Gen ${nextG}`
        : (changedCount > 0
            ? `🟢 ปรับ ${changedCount} ตัวด้านล่าง แล้วปล่อยรันถึง Gen ${nextG}`
            : `🟢 ตั้งค่าตามด้านล่าง แล้วปล่อยรันถึง Gen ${nextG}`)}`;
    }

    // Optional compact 1-line Dante Guard footer (only in Dante mode!)
    let danteFootHtml = "";
    if (currentModel === "Dante" && r.danteGuard) {
      const dg = r.danteGuard;
      const dWarn = dg.isRegressed ? ` • ⚠️ สนามนี้เวลาตก` : (dg.regressedOthers > 0 ? ` • ⚠️ ${dg.regressedOthers} สนามอื่นเวลาตก` : "");
      danteFootHtml = `
        <div class="decision-foot">
          <span>🛡️ Dante Guard Lv.${dg.level} (Gold ${dg.danteGoldCount}/${dg.totalTracks}${dWarn})</span>
          <button type="button" class="secondary" style="padding:2px 8px;font-size:0.68rem;" onclick="switchView('hub')">🧠 Dante Hub →</button>
        </div>
      `;
    }

    dBanner.className = `decision-banner ${bCls}${r.isLivePreview ? " is-preview" : ""}`;
    dBanner.innerHTML = `
      <div class="decision-head">
        <span class="decision-title">${titleHtml}</span>
        <span class="decision-meta">${escapeHtml(metaStr)}</span>
      </div>
      ${bodyHtml}
      ${actionsHtml}
      ${danteFootHtml}
    `;
  }

  // Update Nav Lab Tab Badge (alerts user when active brain is saturated / ready to switch!)
  const navLabBadge = document.getElementById("navLabBadge");
  if (navLabBadge) {
    const trCnt = loadTrialsForId(r.track.id).filter(t => (t.model || "Virgil") === currentModel).length;
    const needsLabAttention = !!(currentModel !== "Dante" && (fb.shockExhausted || hasCeilingIssue));
    navLabBadge.textContent = needsLabAttention ? "!" : String(trCnt);
    navLabBadge.className = needsLabAttention ? "nav-lab-badge alert" : "nav-lab-badge";
  }

  // 6. Action-First Diff Strip + Hero Slider Rendering
  const changedItemsList = [];
  const shortLabels = {
    progress: "Progress", finish: "Finish", lap: "Lap", speed: "Speed", survival: "Survival",
    smooth: "Smooth", center: "Centered", wall: "Wall", road: "Road",
    elites: "Elites", rate: "Rate", strength: "Str", crossover: "Cross"
  };
  const renderParamRow = (name, sub, val, key, fmtFn, suffix, valClsExtra) => {
    const hasDiff = !!diffRefSnap;
    const prevVal = hasDiff ? diffRefSnap[key] : val;
    const isChanged = hasDiff && Math.abs((Number(val) || 0) - (Number(prevVal) || 0)) > 0.0001;
    if (isChanged) {
      changedItemsList.push({ label: shortLabels[key] || name, prev: `${fmtFn(prevVal)}${suffix}`, curr: `${fmtFn(val)}${suffix}` });
    }
    const rowCls = hasDiff ? (isChanged ? "param-row changed" : "param-row unchanged") : "param-row";
    const prevBadge = isChanged
      ? `<span class="prev-arrow"><s>${fmtFn(prevVal)}${suffix}</s> →</span>`
      : "";
    const info = PARAM_INFO[key];
    const tipAttr = info ? ` title="${escapeHtml(info.detail)}"` : "";
    const infoBtn = info ? `<button type="button" class="p-info-btn" onclick="toggleSingleParamTip(this, event)" title="${escapeHtml(info.detail)}">?</button>` : "";
    const descLine = info ? `<span class="param-desc">${escapeHtml(info.short)}</span>` : "";
    return {
      isChanged,
      html: `
        <div class="${rowCls}"${tipAttr}>
          <div class="p-name">${name}${infoBtn}${sub ? `<span class="p-sub">${sub}</span>` : ""}${descLine}</div>
          <div class="p-val-wrap">
            ${prevBadge}
            <div class="p-val ${valClsExtra}">${fmtFn(val)}${suffix}</div>
          </div>
        </div>
      `
    };
  };

  const rewardKeyMap = { "Progress": "progress", "Finish bonus": "finish", "Lap time": "lap", "Speed": "speed", "Survival": "survival" };
  const penaltyKeyMap = { "Smooth steering": "smooth", "Stay centered": "center", "Wall penalty": "wall", "Stay on the road": "road" };

  const rewRows = r.rewards.map(item =>
    renderParamRow(item.name, "", item.val, rewardKeyMap[item.name], fmtHalf, "", item.val === 0 ? "zero" : (item.val >= 10 ? "hi" : ""))
  );
  const penRows = r.penalties.map(item =>
    renderParamRow(item.name, "", item.val, penaltyKeyMap[item.name], fmtHalf, "", item.val === 0 ? "zero" : "")
  );
  const evoRows = [
    renderParamRow("Elites", "step: 1", r.elites, "elites", x => String(Math.round(x)), "", "hi"),
    renderParamRow("Mutation rate", "step: 1%", r.rate, "rate", x => String(Math.round(x)), "%", "hi"),
    renderParamRow("Mutation strength", "step: 0.01", r.strength, "strength", x => Number(x).toFixed(2), "", "hi"),
    renderParamRow("Crossover", "step: 5%", r.crossover, "crossover", x => String(Math.round(x)), "%", r.crossover === 0 ? "zero" : "")
  ];

  document.getElementById("rewardsList").innerHTML = rewRows.map(x => x.html).join("");
  document.getElementById("penaltiesList").innerHTML = penRows.map(x => x.html).join("");
  document.getElementById("evolutionList").innerHTML =
    evoRows[0].html + `<div class="param-subhead">CHILDREN</div>` + evoRows.slice(1).map(x => x.html).join("");

  const hasAnyDiffRef = !!diffRefSnap;
  const gRew = document.getElementById("groupRewards");
  const gPen = document.getElementById("groupPenalties");
  const gEvo = document.getElementById("groupEvolution");
  if (gRew) gRew.classList.toggle("all-unchanged", hasAnyDiffRef && !rewRows.some(x => x.isChanged));
  if (gPen) gPen.classList.toggle("all-unchanged", hasAnyDiffRef && !penRows.some(x => x.isChanged));
  if (gEvo) gEvo.classList.toggle("all-unchanged", hasAnyDiffRef && !evoRows.some(x => x.isChanged));

  // Render Action-First Diff Chips directly above the 3 columns!
  const chipsWrap = document.getElementById("actionDiffChips");
  const changedOnlyBtn = document.getElementById("toggleChangedOnlyBtn");
  if (changedOnlyBtn) changedOnlyBtn.style.display = (hasAnyDiffRef && changedItemsList.length > 0) ? "inline-flex" : "none";
  if (chipsWrap) {
    if (!hasAnyDiffRef) {
      chipsWrap.innerHTML = `<span class="diff-count-pill has-changes">✨ ค่าตั้งต้น Gen 0 (ตั้งตาม 3 คอลัมน์นี้)</span>`;
    } else if (changedItemsList.length === 0) {
      chipsWrap.innerHTML = `<span class="diff-count-pill no-changes">✅ ค่าเดิมทุกตัว (ไม่ต้องเลื่อนสไลเดอร์)</span>`;
    } else {
      const leadCls = r.isLivePreview ? "preview" : "has-changes";
      const leadTxt = r.isLivePreview
        ? `👁️ จะปรับ ${changedItemsList.length} ตัว:`
        : `🎯 รอบนี้ปรับ ${changedItemsList.length} ตัว:`;
      const chipsHtml = changedItemsList.map(c =>
        `<span class="change-chip">${escapeHtml(c.label)} <s>${escapeHtml(c.prev)}</s> → ${escapeHtml(c.curr)}</span>`
      ).join("");
      chipsWrap.innerHTML = `<span class="diff-count-pill ${leadCls}">${leadTxt}</span>${chipsHtml}`;
    }
  }

  // Compact Optimizer Pill + Collapsible Drawer
  const optBtn = document.getElementById("optToggleBtn");
  const optPowerBtn = document.getElementById("optPowerBtn");
  const optDrawer = document.getElementById("optDrawer");
  const optTxt = document.getElementById("onlineOptText");
  const optMults = document.getElementById("onlineOptMults");
  const opt = r.onlineOpt;
  if (optBtn) {
    optBtn.classList.toggle("on", onlineOptEnabled);
    if (!onlineOptEnabled) optBtn.textContent = "🧬 Opt: OFF";
    else if (opt && opt.active) optBtn.textContent = `🧬 Opt ×${opt.multK.toFixed(2)}/${opt.multS.toFixed(2)}`;
    else optBtn.textContent = "🧬 Opt: รอข้อมูล";
  }
  if (optPowerBtn) {
    optPowerBtn.textContent = onlineOptEnabled ? "ปิด Optimizer" : "เปิด Optimizer";
  }
  if (optDrawer) optDrawer.classList.toggle("open", optDrawerOpen);
  if (optTxt && optMults) {
    if (!onlineOptEnabled) {
      optTxt.textContent = "🧬 Online Optimizer ปิดอยู่ (ใช้สูตรฐานล้วน)";
      optMults.textContent = "";
    } else if (opt && opt.active) {
      const crossTag = opt.deltaCross ? ` • Cross ${opt.deltaCross > 0 ? "+" : ""}${opt.deltaCross}%` : "";
      optTxt.textContent = `🧬 ${opt.reason}`;
      optMults.textContent = `Rate ×${opt.multK.toFixed(2)} • Str ×${opt.multS.toFixed(2)}${crossTag} • Conf ${Math.round(opt.confidence * 100)}%`;
    } else {
      optTxt.textContent = `🧬 ${opt ? opt.reason : "รอข้อมูล ≥ 2 ช่วง"}`;
      optMults.textContent = "";
    }
  }

  // Update Brain Lab Tab Context Bar (Track Title + Active Brain vs Champion)
  const labTitle = document.getElementById("labTrackTitle");
  const labPill = document.getElementById("labActiveBrainPill");
  if (labTitle) labTitle.textContent = `🧪 Brain Lab & WR: ${r.track.name}`;
  if (labPill) {
    const pbStr = (fb.activeBestTime !== null && fb.activeBestTime !== undefined) ? ` • PB ${fmtTime(fb.activeBestTime)}` : "";
    labPill.textContent = `สมองกำลังรัน: ${r.actualBrain.weights}w (${r.actualBrain.rays}R/${r.actualBrain.fov}°/C${r.actualBrain.curvePreview}${pbStr})`;
  }

  document.getElementById("mathBox").textContent = r.mathText;

  const isConsoleActive = document.getElementById("viewConsole")?.classList.contains("active");
  const isLabActive = document.getElementById("viewLab")?.classList.contains("active");
  const isXraySubActive = document.getElementById("labPaneXray")?.style.display !== "none";

  if (isConsoleActive) {
    renderLogs(r);
  }
  if (isLabActive) {
    if (isXraySubActive) {
      if (typeof renderXrayUi === "function") renderXrayUi();
    } else {
      renderExperimentLab(r);
    }
  }
}


function handleQuickLogKey(evt) {
  if (evt.key === "Enter") {
    evt.preventDefault();
    logRun();
  }
}

function logRun() {
  // Auto-release temporary Post-Shock P3 override so Auto-Coach resumes cleanly on commit
  if (phaseOverrideAutoRelease && phaseOverride === "p3") {
    phaseOverride = "auto";
    phaseOverrideAutoRelease = false;
    ["auto", "p1", "p2", "p3", "shock"].forEach(id => {
      const tab = document.getElementById("tab_" + id);
      if (tab) tab.classList.toggle("active", id === "auto");
    });
  }
  // Force evaluation of the current user inputs (Gen + Finished/DNF + Time + Obs)
  let r = computeRecommendation({ forceEvalInput: true });
  const loggedComment = String(obsCommentText || "").trim();
  const isDnf = (runStatus === "dnf") || (r.timeSec <= 0);

  if (runStatus === "finished" && r.timeSec <= 0) {
    showToast("กรุณากรอกเวลาต่อรอบ หรือกดปุ่ม 🚧 ไม่จบ (DNF)");
    const tEl = document.getElementById("timeInput");
    if (tEl) tEl.focus();
    return;
  }
  if (r.gen <= 0 && isDnf) {
    showToast("กรุณาระบุเลข Gen ที่วิ่ง (เช่น 10)");
    document.getElementById("genInput").focus();
    return;
  }

  const tid = r.track.id;
  const logs = loadLogsForId(tid);

  const isNewPB = !isDnf && r.stagInfo && r.stagInfo.status === "pb";
  if (isNewPB && r.stag > 0) {
    document.getElementById("stagInput").value = 0;
    r = computeRecommendation({ forceEvalInput: true });
  }

  // Snapshot slider diff: compare new recommended params against what was previously applied
  const oldApplied = lastAppliedParams ? { ...lastAppliedParams } : extractParamsSnapshot(computeRecommendation({ forceGen0: true }));
  const newApplied = extractParamsSnapshot(r);
  const changedCnt = countChangedParams(newApplied, oldApplied);

  const loggedTags = [...r.activeObs];
  const escalatedTags = r.feedback ? [...r.feedback.escalatedTags] : [];
  const entry = {
    gen: r.gen,
    model: currentModel,
    weights: r.wRaw || r.effectiveW,
    time: isDnf ? 0 : Number(r.timeSec.toFixed(2)),
    dnf: isDnf,
    stag: r.stag,
    phaseKey: r.phaseKey,
    tags: loggedTags,
    escalatedTags,
    comment: loggedComment,
    recParams: newApplied,
    prevParams: oldApplied,
    summary: `${r.phase.split("—")[0].trim()} | E:${r.elites} R:${r.rate}% S:${r.strength.toFixed(2)} C:${r.crossover}%`
  };

  const dupIdx = logs.findIndex(l => l.gen === entry.gen && (l.model || "Virgil") === entry.model);
  if (dupIdx !== -1) logs[dupIdx] = entry;
  else logs.push(entry);

  logs.sort((a, b) => a.gen - b.gen);
  saveLogsForId(tid, logs);

  // Advance Coach State to the next auto-calculated target Gen!
  const nextSched = computeCoachNextSchedule({
    lastGen: entry.gen,
    phaseKey: r.phaseKey,
    isDnf,
    stag: entry.stag,
    effectiveW: r.effectiveW,
    model: currentModel,
    p1EndGen: r.p1EndGen
  });

  trainingStarted = true;
  waitingForCheckpoint = true;
  prevAppliedParams = oldApplied;
  lastAppliedParams = newApplied;
  coachTargetGen = nextSched.targetGen;
  coachTargetReason = nextSched.reason;

  // Prepare clean inputs for the upcoming scheduled Gen
  document.getElementById("genInput").value = nextSched.targetGen;
  document.getElementById("timeInput").value = "";
  runStatus = "finished";
  syncRunStatusUi();

  // Auto-clear observation chips & comment for the next Gen (carryover displayed on right panel while waiting)
  if (loggedTags.length > 0) {
    lastLoggedFix = { trackId: tid, model: currentModel, gen: entry.gen, tags: loggedTags, comment: loggedComment, dismissed: false };
  } else {
    lastLoggedFix = null;
  }
  selectedObsTags = [];
  obsCommentText = "";
  const cEl = document.getElementById("obsCommentInput");
  if (cEl) cEl.value = "";
  renderObsUi();

  // If Manual phase override was used, keep it only if user wants; reset to Auto when Shock is triggered naturally
  saveDraftState();
  updateConsole();

  const chgMsg = changedCnt === 0
    ? `ค่าเดิมทุกตัว รันต่อถึง Gen ${nextSched.targetGen}`
    : `ขยับ ${changedCnt} ตัวที่เรืองแสง แล้วรันถึง Gen ${nextSched.targetGen}`;
  const prefix = isDnf ? `🚧 บันทึก DNF Gen ${entry.gen}` : (isNewPB ? `🔥 NEW BEST Gen ${entry.gen}` : `✅ บันทึก Gen ${entry.gen}`);
  showToast(`${prefix} • ${chgMsg}`);
  scheduleGistAutoSync();
}

function deleteLogRow(idx) {
  const r = lastRec || computeRecommendation();
  const tid = r.track.id;
  const logs = loadLogsForId(tid);
  if (idx < 0 || idx >= logs.length) return;
  const targetRow = logs[idx];
  saveUndoSnapshot(`ก่อนลบ Log Gen ${targetRow.gen} (${targetRow.model || "Virgil"})`);
  const removed = logs.splice(idx, 1)[0];
  saveLogsForId(tid, logs);
  if ((removed.model || "Virgil") === currentModel) {
    hydrateCoachFromModelLogs(tid, currentModel);
  }
  saveDraftState();
  updateConsole();
  showToast(`ลบ Log Gen ${removed.gen} แล้ว (กด ↩️ กู้คืนล่าสุด ได้ถ้ากดพลาด)`);
  scheduleGistAutoSync();
}

function clearLogs() {
  const r = lastRec || computeRecommendation();
  const existing = loadLogsForId(r.track.id);
  if (existing.length === 0) { showToast("ยังไม่มี Run Log ให้ล้าง"); return; }
  if (!window.confirm(`ล้าง Run Log ทั้งหมด (${existing.length} รอบ) ของ "${r.track.name}" ใช่หรือไม่?\n\n💡 แนะนำใช้ปุ่ม "📦 เก็บเข้าคลัง" แทนเพื่อเก็บให้ Optimizer เรียนรู้\n(ระบบจะสำรอง Undo ให้อัตโนมัติ เผื่อกดพลาด)`)) return;
  saveUndoSnapshot(`ก่อนล้าง Run Log "${r.track.name}" (${existing.length} รอบ)`);
  safeRemoveStorage(getLogKeyForId(r.track.id));
  hydrateCoachFromModelLogs(r.track.id, currentModel);
  saveDraftState();
  updateConsole();
  showToast("ล้าง Log ของสนามนี้แล้ว (กด ↩️ กู้คืนล่าสุด ที่หัวเว็บได้)");
  scheduleGistAutoSync();
}

function renderLogs(r) {
  const logs = loadLogsForId(r.track.id);
  const tbody = document.getElementById("logTableBody");
  const sumEl = document.getElementById("logDrawerSummary");
  if (sumEl) {
    if (logs.length === 0) {
      sumEl.textContent = `📜 ประวัติ Run Log (0 รอบ)`;
    } else {
      const last = logs[logs.length - 1];
      const lastVal = (last.dnf || !last.time || last.time <= 0) ? "DNF" : fmtTime(last.time);
      sumEl.textContent = `📜 ประวัติ Run Log (${logs.length} รอบ • ล่าสุด Gen ${last.gen}: ${lastVal}) — คลิกเพื่อกางดู`;
    }
  }
  if (logs.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="color:var(--muted);text-align:center;">ยังไม่มี Run Log ของ "${escapeHtml(r.track.name)}"</td></tr>`;
  } else {
    tbody.innerHTML = logs.map((l, idx) => {
      const escList = Array.isArray(l.escalatedTags) ? l.escalatedTags : [];
      const tagHtml = Array.isArray(l.tags) && l.tags.length > 0
        ? l.tags.map(id => {
            const nid = normalizeObsTagId(id) || id; const o = OBSERVATIONS.find(x => x.id === nid);
            const isEsc = escList.includes(id);
            return `<span class="log-tag-mini">${escapeHtml(o ? o.short : id)}${isEsc ? " (Lv.2)" : ""}</span>`;
          }).join("")
        : "";
      const cmtHtml = l.comment ? `<div style="margin-top:2px;color:#E2E8F0;">${escapeHtml(l.comment)}</div>` : "";
      const noteCell = (tagHtml || cmtHtml) ? `${tagHtml}${cmtHtml}` : `<span style="color:#475569;">-</span>`;
      return `
        <tr>
          <td>${l.gen}</td>
          <td>${escapeHtml(l.model)}</td>
          <td>${l.weights}</td>
          <td>${(l.dnf || !l.time || l.time <= 0) ? `<span class="dnf-badge">DNF</span>` : `<strong>${fmtTime(l.time)}</strong>`}</td>
          <td style="color:${l.stag >= 20 ? "#FCA5A5" : (l.stag >= 10 ? "#FDE68A" : "inherit")};font-weight:${l.stag >= 10 ? 700 : 400};">${l.stag}</td>
          <td class="log-note-cell">${noteCell}</td>
          <td>${escapeHtml(l.summary)}</td>
          <td><button type="button" class="del-mini" title="ลบแถวนี้" onclick="deleteLogRow(${idx})">✕</button></td>
        </tr>
      `;
    }).join("");
  }
  renderChart(r, logs);
}

function formatRunLogsAsMarkdown(trackId) {
  const logs = loadLogsForId(trackId);
  if (!logs || logs.length === 0) return "(ยังไม่มี Run Log)";
  const header = "| Gen | Model | W | Time | Stag | Obs/Note | Phase / Settings |\n|---:|:---|---:|---:|---:|:---|:---|";
  const rows = logs.map(l => {
    const tStr = (l.dnf || !l.time || l.time <= 0) ? "DNF" : fmtTime(l.time);
    const escList = Array.isArray(l.escalatedTags) ? l.escalatedTags : [];
    const tagsStr = Array.isArray(l.tags) && l.tags.length > 0
      ? l.tags.map(id => {
          const nid = normalizeObsTagId(id) || id; const o = OBSERVATIONS.find(x => x.id === nid);
          return `${o ? o.short : id}${escList.includes(id) ? " (Lv.2)" : ""}`;
        }).join(", ")
      : "";
    const noteParts = [tagsStr, l.comment ? `"${l.comment}"` : ""].filter(Boolean).join(" • ") || "-";
    return `| ${l.gen} | ${l.model || "Virgil"} | ${l.weights} | ${tStr} | ${l.stag} | ${noteParts} | ${l.summary} |`;
  });
  return [header, ...rows].join("\n");
}

function buildSettingsAndBrainBlock(r) {
  const recBrain = getRecommendedBrainObj(r.track, currentModel);
  const actBrain = r.actualBrain;
  const fb = r.feedback;
  const auditTitle = fb.worstSev === "crit" ? "🔴 CRIT" : (fb.worstSev === "warn" ? "🟡 WARN" : "🟢 OK");
  const auditLines = fb.auditIssues && fb.auditIssues.length > 0
    ? fb.auditIssues.map(it => `  - [${it.sev.toUpperCase()}] ${it.text}`)
    : ["  - โครงสร้างสมองเหมาะสมดี ไม่มีจุดเตือน"];
  const rewardsStr = r.rewards.map(x => `${x.name} ${fmtHalf(x.val)}`).join(" | ");
  const penaltiesStr = r.penalties.map(x => `${x.name} ${fmtHalf(x.val)}`).join(" | ");
  const medalsStr = `Bronze ${fmtTime(r.track.bronze)} | Silver ${fmtTime(r.track.silver)} | Gold ${r.track.isUserGold ? "" : "~"}${fmtTime(r.refGold)} | Target ${r.fastestCustom > 0 ? "" : "~"}${fmtTime(r.targetSec)}`;
  const physStr = r.track.phys
    ? `Physics 1D: Top ${r.track.phys.maxVKmh} km/h (${r.track.phys.maxV} m/s) | MinCorner ${r.track.phys.minCornerVKmh} km/h | BrakeZones ${r.track.phys.brakeZones} (MaxBrake ${r.track.phys.maxBrakeDist}m) | MaxLatLoad ${Math.round((r.track.phys.maxLatRatio || 0) * 100)}% | CornerSpread Δ${r.track.phys.cornerSpeedSpreadKmh || 0} km/h`
    : null;
  const velStr = fb.priorCount > 0 ? `${fb.dropPer10Gen >= 0 ? "-" : "+"}${Math.abs(fb.dropPer10Gen).toFixed(2)}s/10Gen` : "-";
  const obsSummary = r.activeObs && r.activeObs.length > 0
    ? `On-Site Fix: ${r.activeObs.map(id => { const nid = normalizeObsTagId(id) || id; return (OBSERVATIONS.find(o => o.id === nid) || {}).short || id; }).join(", ")}${obsCommentText.trim() ? " | Note: " + obsCommentText.trim() : ""}`
    : (obsCommentText.trim() ? `Note: ${obsCommentText.trim()}` : null);
  const danteLine = r.danteGuard
    ? `Dante Anti-Forgetting: Lv.${r.danteGuard.level} (Gold ${r.danteGuard.danteGoldCount}/${r.danteGuard.totalTracks}, OtherMastered ${r.danteGuard.otherMastered}${r.danteGuard.isRehearsal ? ", Rehearsal" : ""}${r.danteGuard.isRegressed ? ", Regressed" : ""})`
    : null;

  return [
    `### [${currentModel}] ${r.track.name} (${r.track.mode} • ${r.track.dist} • ${r.track.archetype.label}) • Console ${APP_VERSION}`,
    `- Medals: ${medalsStr}`,
    physStr ? `- ${physStr}` : null,
    `- Brain Recommended: ${formatBrainLine(recBrain)}`,
    `- Brain Actual (${actBrain.isCustom ? "Custom" : "Auto"}): ${formatBrainLine(actBrain)}`,
    `- State: ${r.phase} [${phaseOverride.toUpperCase()}] | W: ${r.effectiveW} | Pop: ${r.effectivePop} | Gen: ${r.evalGen} | Time: ${r.timeSec > 0 ? fmtTime(r.timeSec) : (r.evalGen > 0 ? "DNF" : "-")} | Stag: ${r.stag} | Vel: ${velStr} | ShockSincePB: ${fb.shockCyclesSincePB}${fb.shockExhausted ? " [EXHAUSTED→STOP]" : ""}${fb.isMicroCreep ? ` | MicroCreep: YES (${fb.creepGens}G, -${fb.creepRatePer10Gen.toFixed(3)}s/10G < ${fb.minCreepRate.toFixed(3)})` : ""} | NextCoachGen: ${coachTargetGen || r.coachSched.targetGen}`,
    danteLine ? `- ${danteLine}` : null,
    obsSummary ? `- ${obsSummary}` : null,
    `- Brain Audit (${auditTitle}):`,
    ...auditLines,
    (r.onlineOpt && r.onlineOpt.enabled ? `- Online Slider Optimizer: ${r.onlineOpt.shortSummary}` : null),
    `- REWARDS: ${rewardsStr}`,
    `- PENALTIES: ${penaltiesStr}`,
    `- EVOLUTION: Elites ${r.elites} | Rate ${r.rate}% | Strength ${r.strength.toFixed(2)} | Crossover ${r.crossover}%`
  ].filter(Boolean).join("\n");
}

function copySettings() {
  const r = lastRec || computeRecommendation();
  copyText(buildSettingsAndBrainBlock(r), "คัดลอกค่าตั้ง + ผลตัดสินสมองแล้ว");
}

function copyRunLogs() {
  const r = lastRec || computeRecommendation();
  const logs = loadLogsForId(r.track.id);
  const txt = [
    `### Run Log: ${r.track.name} (${currentModel} • Gold ${r.track.isUserGold ? "" : "~"}${fmtTime(r.refGold)} • Target ${r.fastestCustom > 0 ? "" : "~"}${fmtTime(r.targetSec)}) [${logs.length} รอบ] • Console ${APP_VERSION}`,
    formatRunLogsAsMarkdown(r.track.id)
  ].join("\n");
  copyText(txt, `คัดลอก Run Log (${logs.length} รอบ) แล้ว`);
}

function copyFullDebugReport() {
  const r = lastRec || computeRecommendation();
  const logs = loadLogsForId(r.track.id);
  const trials = loadTrialsForId(r.track.id).filter(t => (t.model || "Virgil") === currentModel);
  const parts = [
    buildSettingsAndBrainBlock(r),
    "",
    `#### Run Log (${logs.length} รอบ)`,
    formatRunLogsAsMarkdown(r.track.id)
  ];
  if (trials.length > 0) {
    parts.push("", `#### Experiment Archive (${trials.length} สมองที่เคยทดลอง)`);
    const enr = enrichTrialsChronology(trials);
    enr.chronoList.forEach(m => {
      const tr = m.trial;
      const ch = m.pbRank === 1 ? " [👑 แชมป์]" : "";
      parts.push(`- ลองที่ #${m.displayNum}${ch}: ${formatBrainLine(tr.brain)} | PB ${tr.pb ? fmtTime(tr.pb) + " @G" + tr.pbGen : "DNF"} | Early≤30G ${tr.earlyTime ? fmtTime(tr.earlyTime) : "-"} | ${tr.maxGen}G • ${tr.shockCount || 0} Shk • MaxStag ${tr.maxStag || 0} • ${inferTrialStopReason(tr, r.targetSec)}`);
    });
  }
  const boFresh = runBayesianBrainOptimizer(r);
  lastBayesianCands = boFresh.picks || [];
  if (lastBayesianCands.length > 0) {
    const top = lastBayesianCands[0];
    parts.push("", `- Bayesian Top Pick (${top.role}): ${formatBrainLine(top.brain)} | Pred ${fmtTime(top.mu)} ± ${top.std.toFixed(2)}s | P(beat PB) ${top.pWin.toFixed(0)}%`);
  }
  copyText(parts.join("\n"), "คัดลอก Debug Report ครบชุด (สมอง + Optimizer + Lab + Log) แล้ว!");
}

function copyGridBrainReport() {
  const a = lastGridAnalysis || analyzeGridTrack();
  if (!a || !a.valid) {
    showToast("ยังไม่มีข้อมูลสนามบนกริด 16×16");
    return;
  }
  const b = a.brain;
  const p = a.phys;
  const m = a.tuneMods;
  const name = customTrackName || "Custom Grid 16×16";
  const txt = [
    `### 16×16 Grid Analysis: ${name} • Console ${APP_VERSION}`,
    `- Mode: ${a.mode} | Dist: ${a.distStr} (${a.totalDistExact.toFixed(1)}m) | Pieces: ${a.connectedCount}/${a.totalPlaced} | Archetype: ${a.archetype.label}`,
    `- Physics 1D: Est.Gold ~${fmtTime(a.estGold)} | Top ${p.maxVKmh} km/h (${p.maxV} m/s) | MinCorner ${p.minCornerVKmh} km/h | BrakeZones ${p.brakeZones} (MaxBrake ${p.maxBrakeDist}m) | MaxLatLoad ${Math.round((p.maxLatRatio || 0) * 100)}% | CornerSpread Δ${p.cornerSpeedSpreadKmh || 0} km/h`,
    `- Medals Set: Bronze ${trackMedals.bronze || "-"} | Silver ${trackMedals.silver || "-"} | Gold ${trackMedals.gold || "-"} | Target ${trackMedals.fastest || "-"}`,
    `- Virgil Brain (Comp ${b.complexity}): ${b.rays} Rays | FOV ${b.fov}° | Range ${fmtRangeStuds(b.range)} | Curve ${b.curvePreview} | ${b.sensesText} | ${b.hiddenLabel} (~${b.estWeights}w)`,
    `- Reasons:`,
    ...a.reasons.map(x => `  - ${x}`),
    `- Tune Mods: P1EndGen ${m.p1EndGen} | Progress ${fmtHalf(m.progressP1)}→${fmtHalf(m.progressP2)}→0 | Speed ${fmtHalf(m.speedP1)}→${fmtHalf(m.speedP2)}→0 | Wall ${fmtHalf(m.wallP1)}→${fmtHalf(m.wallP2)}→${fmtHalf(m.wallP3)} | Smooth ${fmtHalf(m.smoothP1)}→${fmtHalf(m.smoothP2)}→${fmtHalf(m.smoothP3)} | Road ${fmtHalf(m.roadP1)}→${fmtHalf(m.roadP2)}→${fmtHalf(m.roadP3)}`
  ].join("\n");
  copyText(txt, "คัดลอกผลวิเคราะห์สนาม & สเปกสมอง Virgil แล้ว");
}

function toggleOnlineOptimizer() {
  onlineOptEnabled = !onlineOptEnabled;
  safeSetStorage(OPT_PREF_KEY, onlineOptEnabled ? "1" : "0");
  updateConsole();
  showToast(onlineOptEnabled ? "🧬 เปิด Online Adaptive Slider Optimizer แล้ว" : "ปิด Online Optimizer (ใช้สูตรฐาน r1.3 ล้วน)");
}

// --- LEVEL 1+3: ONLINE ADAPTIVE SLIDER OPTIMIZER (INDEPENDENT RATE/STR/CROSS + CROSS-TRACK ARCHETYPE PRIOR) ---
