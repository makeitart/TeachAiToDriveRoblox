// =========================================================================
// js/tuning-engine.js — AI Coach, Closed-Loop Feedback, Shock & Online Opt
// Dante & Virgil AI Tuning Console (Release 3.5.4)
// =========================================================================


let currentModel = "Virgil";
let phaseOverride = "auto";
let phaseOverrideAutoRelease = false;
let autoStagEnabled = true;
let runStatus = "finished";     // "finished" | "dnf"
let trainingStarted = false;    // true once user clicks "▶ เริ่มเทรน (Gen 0)" or has logs
let waitingForCheckpoint = false; // true while waiting for user to return at coachTargetGen
let coachTargetGen = 10;        // next Gen auto-calculated by AI Coach
let coachTargetReason = "";     // short explanation for why this Gen was scheduled
let lastAppliedParams = null;   // flat slider snapshot currently set in-game
let prevAppliedParams = null;   // flat slider snapshot BEFORE last log (for highlighting changes!)
let selectedObsTags = [];
let obsCommentText = "";
let actualBrainCustom = null;   // null = auto-follow recommended brain (Virgil grid or Dante 512w)
let lastLoggedFix = null;       // remembers just-logged Gen's fix while waiting for next checkpoint

function buildLoggedFixFromLog(trackId, model, logEntry) {
  if (!logEntry || !Array.isArray(logEntry.tags) || logEntry.tags.length === 0) return null;
  const normTags = Array.from(new Set(logEntry.tags.map(normalizeObsTagId).filter(Boolean)));
  if (normTags.length === 0) return null;
  return {
    trackId,
    model: model || "Virgil",
    gen: Number(logEntry.gen) || 0,
    tags: normTags,
    comment: String(logEntry.comment || ""),
    dismissed: false
  };
}
let lastRec = null;

const OBSERVATIONS = [
  {
    id: "wobbly",
    label: "〰️ รถส่าย",
    short: "รถส่าย",
    keywords: ["รถส่าย", "ส่าย", "แกว่ง", "สั่น", "สะบัด", "ซิกแซก", "wobbl", "oscillat", "jitter"]
  },
  {
    id: "bad_line",
    label: "🎯 โค้งบาน",
    short: "โค้งบาน",
    keywords: ["โค้งบาน", "บานนอก", "บาน", "ไลน์กว้าง", "ไม่ชิดใน", "ท้ายปัด", "ดริฟต์หลุด", "สไลด์หลุด", "bad line", "wide"]
  },
  {
    id: "mid_corner_brake",
    label: "🛑 เบรกกลางโค้ง",
    short: "เบรกกลางโค้ง",
    keywords: ["เบรกกลางโค้ง", "เบรกในโค้ง", "เบรกเกิน", "เบรกเยอะ", "ยกคันเร่งในโค้ง", "ชะลอโค้ง", "ช้าในโค้ง", "overbrake", "mid corner brake"]
  },
  {
    id: "slow_drive",
    label: "🐢 ขับช้า",
    short: "ขับช้า",
    keywords: ["ขับช้า", "วิ่งช้า", "ไม่จม", "ไม่เต็มคันเร่ง", "ยกคันเร่ง", "ไม่เหยียบสุด", "ไม่กดสุด", "ไม่มิด", "too slow", "slow"]
  },
  {
    id: "wall_ride",
    label: "🧱 ไต่ขอบ/ไถกำแพง",
    short: "ไต่ขอบ/ไถกำแพง",
    keywords: ["ไต่ขอบ", "ไถกำแพง", "ถูขอบ", "ถูกำแพง", "พิงกำแพง", "nascar", "wall ride", "wall-ride", "wallride"]
  },
  {
    id: "hitting_wall",
    label: "💥 พุ่งอัดกำแพง/เบรกไม่ทัน",
    short: "พุ่งอัดกำแพง",
    keywords: ["ชนกำแพง", "อัดกำแพง", "เบียดกำแพง", "ชนขอบ", "แหกโค้ง", "ตกขอบ", "ตกเหว", "เบรกช้า", "เบรกไม่ทัน", "เลยโค้ง", "hit wall", "crash"]
  },
  {
    id: "stuck_cant_finish",
    label: "🚧 วิ่งไม่จบ",
    short: "วิ่งไม่จบ",
    keywords: ["วิ่งไม่จบ", "ไม่เข้าเส้น", "ไม่จบ", "ติดโค้ง", "ไปไม่ถึง", "ไม่ผ่านโค้ง", "ค้างโค้ง", "stuck", "dnf", "can't finish"]
  }
];

const LEGACY_OBS_MAP = {
  not_full_gas: "slow_drive",
  too_slow_corner: "mid_corner_brake",
  late_brake: "hitting_wall",
  spin_slide: "bad_line"
};

function normalizeObsTagId(id) {
  const mapped = LEGACY_OBS_MAP[id] || id;
  return OBSERVATIONS.some(o => o.id === mapped) ? mapped : null;
}

function detectObsTagsFromText(text) {
  const raw = String(text || "").trim().toLowerCase();
  if (!raw) return [];
  const found = [];
  for (const obs of OBSERVATIONS) {
    if (obs.id === "bad_line" && (raw.includes("ไลน์สวย") || raw.includes("ไลน์ดี"))) {
      continue;
    }
    if (obs.keywords.some(kw => raw.includes(kw))) {
      found.push(obs.id);
    }
  }
  return found;
}

function getEffectiveObsInfo() {
  const autoFromText = detectObsTagsFromText(obsCommentText);
  const merged = Array.from(new Set([...selectedObsTags, ...autoFromText]));
  const onlyAuto = autoFromText.filter(id => !selectedObsTags.includes(id));
  return { manual: [...selectedObsTags], autoFromText, onlyAuto, all: merged };
}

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

// =========================================================================
// AI COACH AUTO-SCHEDULER & SLIDER DIFF ENGINE (v20)
// =========================================================================
function extractParamsSnapshot(rec) {
  if (!rec || !rec.rewards || !rec.penalties) return null;
  const findVal = (arr, name) => {
    const item = arr.find(x => x.name === name);
    return item ? item.val : 0;
  };
  return {
    progress:  findVal(rec.rewards, "Progress"),
    finish:    findVal(rec.rewards, "Finish bonus"),
    lap:       findVal(rec.rewards, "Lap time"),
    speed:     findVal(rec.rewards, "Speed"),
    survival:  findVal(rec.rewards, "Survival"),
    smooth:    findVal(rec.penalties, "Smooth steering"),
    center:    findVal(rec.penalties, "Stay centered"),
    wall:      findVal(rec.penalties, "Wall penalty"),
    road:      findVal(rec.penalties, "Stay on the road"),
    elites:    rec.elites,
    rate:      rec.rate,
    strength:  Number(rec.strength.toFixed(2)),
    crossover: rec.crossover
  };
}

function countChangedParams(currSnap, prevSnap) {
  if (!currSnap || !prevSnap) return -1;
  let count = 0;
  for (const k of Object.keys(currSnap)) {
    if (Math.abs((Number(currSnap[k]) || 0) - (Number(prevSnap[k]) || 0)) > 0.0001) {
      count++;
    }
  }
  return count;
}

function computeCoachFirstSchedule(effectiveW, model) {
  if (model === "Dante" || effectiveW > 150) {
    return { targetGen: 20, step: 20, reason: "+20 Gen • เปิดหัวสมองใหญ่" };
  }
  if (effectiveW > 24) {
    return { targetGen: 15, step: 15, reason: "+15 Gen • เปิดหัวสมองกลาง" };
  }
  return { targetGen: 10, step: 10, reason: "+10 Gen • เปิดหัวสมองเล็ก" };
}

function computeCoachNextSchedule(opts) {
  const { lastGen, phaseKey, isDnf, stag, effectiveW, model, p1EndGen } = opts;
  const baseGen = Math.max(0, Number(lastGen) || 0);

  if (baseGen === 0 && !isDnf) {
    return computeCoachFirstSchedule(effectiveW, model);
  }

  if (isDnf && (phaseKey === "p1" || phaseKey === "idle")) {
    return { targetGen: baseGen + 10, step: 10, reason: "+10 Gen • DNF เช็กอาการไว" };
  }

  if (phaseKey === "shock") {
    const s = (model === "Dante" || effectiveW > 110) ? 15 : 10;
    return { targetGen: baseGen + s, step: s, reason: `+${s} Gen • เขย่าแล้วรีบดึงกลับ` };
  }

  if (phaseKey === "p3") {
    // Release 2.3 2-Stage Refinement: tighter +15G early (Gen < 55) so Online Optimizer activates fast!
    const isEarlyPolish = baseGen < 55;
    const defaultStep = isEarlyPolish
      ? (model === "Dante" ? 20 : 15)
      : ((model === "Dante" || effectiveW > 110) ? 25 : 20);
    if (stag > 0 && stag < 20) {
      const toShock = 20 - stag;
      if (toShock >= 5 && toShock < defaultStep) {
        return { targetGen: baseGen + toShock, step: toShock, reason: `+${toShock} Gen • นัดตรงจุดเช็ก Shock` };
      }
    }
    const lbl3 = isEarlyPolish ? "รีดไว (Optimizer ตื่นไว)" : "AFK รีดเสี้ยววิ";
    return { targetGen: baseGen + defaultStep, step: defaultStep, reason: `+${defaultStep} Gen • ${lbl3}` };
  }

  // Phase 1 or Phase 2
  let step = (model === "Dante" || effectiveW > 150) ? 15 : 10;
  if (phaseKey === "p1" && p1EndGen && p1EndGen > baseGen) {
    const diffToP2 = p1EndGen - baseGen;
    if (diffToP2 >= 8 && diffToP2 <= 15) step = diffToP2;
  }
  const lbl = phaseKey === "p1" ? "เปิดหัว/หาไลน์" : "บีบไลน์ Apex";
  return { targetGen: baseGen + step, step, reason: `+${step} Gen • ${lbl}` };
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

function computeAutoStagnantInfo(trackId, model, curGen, curTimeSec) {
  const allLogs = loadLogsForId(trackId);
  const allModelLogs = allLogs
    .filter(l => (l.model || "Virgil") === model)
    .sort((a, b) => a.gen - b.gen);
  const timedModelLogs = allModelLogs.filter(l => l.time > 0);
  const priorAllLogs = allModelLogs.filter(l => l.gen < curGen);
  const priorTimedLogs = timedModelLogs.filter(l => l.gen < curGen);

  // Case 1: No finished lap logged before curGen
  if (priorTimedLogs.length === 0) {
    if (curTimeSec > 0) {
      if (priorAllLogs.length > 0) {
        return {
          hasRef: true,
          autoStag: 0,
          bestTime: null,
          bestGen: null,
          status: "pb",
          hint: `🔥 วิ่งเข้าเส้นชัยครั้งแรก! (${fmtTime(curTimeSec)}) → ค้าง 0 Gen`
        };
      }
      if (timedModelLogs.length > 0) {
        return {
          hasRef: false,
          autoStag: 0,
          bestTime: timedModelLogs[0].time,
          bestGen: timedModelLogs[0].gen,
          status: "first",
          hint: `จุดอ้างอิงแรก (${fmtTime(timedModelLogs[0].time)} @ Gen ${timedModelLogs[0].gen})`
        };
      }
      return { hasRef: false, autoStag: 0, bestTime: null, bestGen: null, status: "no_log", hint: "บันทึก Log แรกเพื่อให้ระบบคำนวณ Gen ค้างอัตโนมัติ" };
    }

    // Current run is DNF (timeSec <= 0) and no prior finished lap exists
    if (curGen > 0) {
      const stagCalc = Math.max(0, curGen);
      const status = stagCalc >= 20 ? "shock" : (stagCalc >= 10 ? "warn" : "normal");
      return {
        hasRef: priorAllLogs.length > 0,
        autoStag: stagCalc,
        bestTime: null,
        bestGen: null,
        status,
        hint: `🚧 ยังวิ่งไม่จบเลย (DNF มาแล้ว ${stagCalc} Gen)`
      };
    }
    return { hasRef: false, autoStag: 0, bestTime: null, bestGen: null, status: "no_log", hint: "บันทึก Log แรกได้ทั้งแบบมีเวลาหรือ DNF (ใส่ 0)" };
  }

  // Case 2: At least one finished lap exists prior to curGen
  let bestTime = Infinity;
  let bestGen = 0;
  for (const l of priorTimedLogs) {
    if (l.time < bestTime - 0.005) {
      bestTime = l.time;
      bestGen = l.gen;
    }
  }

  if (!curTimeSec || curTimeSec <= 0) {
    const stagCalc = Math.max(0, curGen - bestGen);
    const status = stagCalc >= 20 ? "shock" : (stagCalc >= 10 ? "warn" : "normal");
    return {
      hasRef: true,
      autoStag: stagCalc,
      bestTime,
      bestGen,
      status,
      hint: `🚧 DNF (ยังไม่ผ่านสถิติ ${fmtTime(bestTime)} @ Gen ${bestGen}) → ค้าง ${stagCalc} Gen`
    };
  }

  if (curTimeSec < bestTime - 0.005) {
    const diff = (bestTime - curTimeSec).toFixed(2);
    return {
      hasRef: true,
      autoStag: 0,
      bestTime,
      bestGen,
      status: "pb",
      hint: `🔥 เร็วกว่าเดิม -${diff}s (เทียบ ${fmtTime(bestTime)} @ Gen ${bestGen}) → ค้าง 0 Gen`
    };
  }

  const stagCalc = Math.max(0, curGen - bestGen);
  const status = stagCalc >= 20 ? "shock" : (stagCalc >= 10 ? "warn" : "normal");
  return {
    hasRef: true,
    autoStag: stagCalc,
    bestTime,
    bestGen,
    status,
    hint: `เทียบสถิติ ${fmtTime(bestTime)} @ Gen ${bestGen} → ค้างมาแล้ว ${stagCalc} Gen`
  };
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

// =========================================================================
// ACTUAL BRAIN IN-GAME CONFIG (AUTO-FILLED FROM GRID / DANTE, OVERRIDABLE)
// =========================================================================
function hiddenLayersToKey(layers) {
  if (!Array.isArray(layers) || layers.length === 0) return "direct";
  return layers.join(",");
}

function keyToHiddenLayers(key) {
  if (!key || key === "direct") return [];
  return String(key).split(",").map(Number).filter(n => !isNaN(n) && n > 0);
}

function calcWeightsForBrain(b) {
  const hidden = keyToHiddenLayers(b.hiddenKey);
  const numIn = (Number(b.rays) || 0)
    + (b.speed ? 1 : 0)
    + (b.steering ? 1 : 0)
    + (b.slip ? 1 : 0)
    + (b.trackPos ? 2 : 0)
    + (Number(b.curvePreview) || 0);
  let w = 0;
  let prev = numIn;
  for (const h of hidden) {
    w += (prev + 1) * h;
    prev = h;
  }
  w += (prev + 1) * 2;
  return w;
}

function getRecommendedBrainObj(track, model) {
  if (model === "Dante") {
    const p = analyzeTrackPortfolio();
    const db = p.danteBrain;
    return {
      rays: db.rays, fov: db.fov, range: db.range, curvePreview: db.curvePreview,
      speed: !!db.speed, steering: !!db.steering, slip: !!db.slip, trackPos: !!db.trackPos,
      hiddenKey: db.hiddenKey, hiddenLayers: [...db.hiddenLayers], weights: db.weights,
      hiddenLabel: db.hiddenLabel, isCustom: false
    };
  }
  const a = lastGridAnalysis || analyzeGridTrack();
  if (a && a.valid && a.brain) {
    const b = a.brain;
    const hk = hiddenLayersToKey(b.hiddenLayers);
    return {
      rays: b.rays, fov: b.fov, range: b.range, curvePreview: b.curvePreview,
      speed: !!b.needSpeed, steering: !!b.needSteering, slip: !!b.needSlip, trackPos: !!b.needTrackPos,
      hiddenKey: hk, hiddenLayers: [...b.hiddenLayers], weights: b.estWeights, isCustom: false
    };
  }
  return {
    rays: 7, fov: 105, range: 280, curvePreview: 1,
    speed: false, steering: false, slip: false, trackPos: false,
    hiddenKey: "direct", hiddenLayers: [], weights: 18, isCustom: false
  };
}

function getEffectiveActualBrain(track, model) {
  const rec = getRecommendedBrainObj(track, model);
  if (!actualBrainCustom) return rec;
  const b = {
    rays: Math.max(1, Math.min(21, parseInt(actualBrainCustom.rays, 10) || rec.rays)),
    fov: Math.max(30, Math.min(360, parseInt(actualBrainCustom.fov, 10) || rec.fov)),
    range: Math.max(50, Math.min(500, parseInt(actualBrainCustom.range, 10) || rec.range)),
    curvePreview: Math.max(0, Math.min(3, parseInt(actualBrainCustom.curvePreview, 10) || 0)),
    speed: !!actualBrainCustom.speed,
    steering: !!actualBrainCustom.steering,
    slip: !!actualBrainCustom.slip,
    trackPos: !!actualBrainCustom.trackPos,
    hiddenKey: actualBrainCustom.hiddenKey || "direct",
    isCustom: true
  };
  b.hiddenLayers = keyToHiddenLayers(b.hiddenKey);
  b.weights = calcWeightsForBrain(b);
  return b;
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
  const activeSenses = [ab.speed ? "Spd" : null, ab.steering ? "Str" : null, ab.slip ? "Slp" : null, ab.trackPos ? "Pos" : null].filter(Boolean);
  const senseStr = activeSenses.length ? activeSenses.join("+") : "0 sense";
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

function hiddenKeyToLabel(key) {
  if (!key || key === "direct") return "None (Direct)";
  const parts = String(key).split(",").filter(Boolean);
  if (parts.length === 1) return `1 layer (${parts[0]})`;
  return `${parts.length} layers (${parts.join(" → ")})`;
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
  const senses = [
    `Speed ${brainObj.speed ? "ON" : "OFF"}`,
    `Steering ${brainObj.steering ? "ON" : "OFF"}`,
    `Slip ${brainObj.slip ? "ON" : "OFF"}`,
    `Track pos ${brainObj.trackPos ? "ON" : "OFF"}`
  ].join(" | ");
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
        brainObj = { rays: 7, fov: 105, range: 280, curvePreview: 1, speed: false, steering: false, slip: false, trackPos: false, hiddenKey: "direct", hiddenLabel: "None (Direct)", weights: 18 };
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

// =========================================================================
// CLOSED-LOOP FEEDBACK ENGINE (VELOCITY GATE, ESCALATION LV.2, OVER-CORRECTION,
// SMART SHOCK COUNTER & BRAIN AUDIT)
// =========================================================================
const OPPOSITE_OBS_PAIRS = [
  ["hitting_wall", "slow_drive"],
  ["hitting_wall", "mid_corner_brake"],
  ["wall_ride", "slow_drive"],
  ["wall_ride", "mid_corner_brake"],
  ["wobbly", "slow_drive"],
  ["wobbly", "mid_corner_brake"],
  ["bad_line", "slow_drive"],
  ["bad_line", "mid_corner_brake"]
];

// Adaptive regression threshold by track length (6.5s track -> 0.02s, 15s -> 0.042s, 30s -> 0.08s)
function calcRegressionThreshold(refGold) {
  const g = Number(refGold) || 10.0;
  return Number(Math.max(0.02, Math.min(0.08, g * 0.0028)).toFixed(3));
}

function countShockBlocks(rows) {
  let count = 0;
  let prevWasShock = false;
  let lastShockGen = -999;
  for (const l of (rows || [])) {
    const isShockRow = l.phaseKey === "shock" || (typeof l.summary === "string" && l.summary.startsWith("Mini Shock"));
    if (isShockRow) {
      if (!prevWasShock && l.gen - lastShockGen >= 5) {
        count++;
      }
      lastShockGen = l.gen;
    }
    prevWasShock = isShockRow;
  }
  return { count, lastShockGen };
}

function evaluateClosedLoopFeedback(params) {
  const { track, model, gen, timeSec, stag, stagInfo, effectiveW, effectivePop, gapGoldPct, gapTargetPct, targetSec, activeObs, actualBrain } = params;
  const allLogs = loadLogsForId(track.id);
  const allModelLogs = allLogs
    .filter(l => (l.model || "Virgil") === model)
    .sort((a, b) => a.gen - b.gen);
  const priorLogs = allModelLogs.filter(l => l.gen < gen);
  const priorTimedLogs = priorLogs.filter(l => l.time > 0);

  // Count consecutive DNF streak (including current Gen if timeSec <= 0 && gen > 0)
  let dnfStreak = (gen > 0 && timeSec <= 0) ? 1 : 0;
  if (dnfStreak > 0) {
    for (let i = priorLogs.length - 1; i >= 0; i--) {
      if (!priorLogs[i].time || priorLogs[i].time <= 0) dnfStreak++;
      else break;
    }
  }
  const neverFinishedYet = (timeSec <= 0 && priorTimedLogs.length === 0);

  // 1. Velocity / Learning Rate from finished Run Log points only
  const series = priorTimedLogs.map(l => ({ gen: l.gen, time: l.time }));
  if (timeSec > 0 && (series.length === 0 || gen > series[series.length - 1].gen)) {
    series.push({ gen, time: timeSec });
  }
  let dropPer10Gen = 0;
  let lastStepDrop = 0;
  let lastStepGens = 0;
  if (series.length >= 2) {
    const recent = series.slice(-3);
    const first = recent[0];
    const last = recent[recent.length - 1];
    const dg = Math.max(1, last.gen - first.gen);
    dropPer10Gen = ((first.time - last.time) / dg) * 10;

    const prev = series[series.length - 2];
    lastStepDrop = prev.time - last.time;
    lastStepGens = Math.max(1, last.gen - prev.gen);
  }
  const holdPhase1ForMomentum = (dropPer10Gen >= 0.25 && lastStepDrop >= 0.05) || (lastStepDrop >= 0.12 && lastStepGens <= 5);

  // 1b. Micro-Creep Detector (v26.1 + r3.2: check Target/Gold against TRUE PB so temporary dips don't misclassify!)
  const refPbForGoals = (stagInfo && stagInfo.bestTime > 0)
    ? (timeSec > 0 ? Math.min(timeSec, stagInfo.bestTime) : stagInfo.bestTime)
    : (timeSec > 0 ? timeSec : null);
  const bestGapTargetPct = (refPbForGoals !== null && targetSec > 0)
    ? Math.max(0, (refPbForGoals - targetSec) / targetSec)
    : gapTargetPct;
  const bestGapGoldPct = (refPbForGoals !== null && track.gold > 0)
    ? (refPbForGoals - track.gold) / track.gold
    : gapGoldPct;
  const stillNotAtTarget = (bestGapTargetPct === null || bestGapTargetPct > 0.002);
  let anchorGen = series.length > 0 ? series[0].gen : 0;
  let anchorTime = series.length > 0 ? series[0].time : 0;
  let runningBestTime = series.length > 0 ? series[0].time : Infinity;
  for (let i = 1; i < series.length; i++) {
    const pt = series[i];
    const prevPt = series[i - 1];
    const spanG = Math.max(1, pt.gen - anchorGen);
    const stepG = Math.max(1, pt.gen - prevPt.gen);
    const totalDrop = anchorTime - pt.time;
    const pbDrop = runningBestTime - pt.time;
    const stepDrop = prevPt.time - pt.time;
    const minR = Math.max(0.008, anchorTime * 0.0012);
    const sigStep = Math.max(0.02, anchorTime * 0.0025);
    const spanRate = (totalDrop / spanG) * 10;
    const stepRate = (Math.max(0, pbDrop) / stepG) * 10;
    const isBreakoutPB = (pbDrop >= sigStep - 0.0001) || (pbDrop >= 0.015 && stepRate >= minR * 1.25);
    if (isBreakoutPB || (pt.time < runningBestTime - 0.005 && spanRate >= minR && spanG <= 30)) {
      anchorGen = pt.gen;
      anchorTime = pt.time;
    }
    if (pt.time < runningBestTime) runningBestTime = pt.time;
  }
  const justBrokePB = (stagInfo && stagInfo.status === "pb") || (timeSec > 0 && stag === 0);
  const creepGens = (series.length >= 2 && timeSec > 0) ? Math.max(0, gen - anchorGen) : 0;
  const creepDrop = (series.length >= 2 && timeSec > 0) ? Math.max(0, anchorTime - timeSec) : 0;
  const creepRatePer10Gen = creepGens > 0 ? (creepDrop / creepGens) * 10 : 0;
  const minCreepRate = Math.max(0.008, (anchorTime || timeSec || 6.5) * 0.0012);
  // Release 3.4.1: If the car is CURRENTLY dropping at a healthy pace (e.g. -0.01s/10G), do NOT false-trigger Micro-Creep from an old anchor!
  const lastStepRate10 = lastStepGens > 0 ? (lastStepDrop / lastStepGens) * 10 : 0;
  const activelyClimbing = !!(
    justBrokePB &&
    (lastStepRate10 >= minCreepRate - 0.0005 || dropPer10Gen >= minCreepRate - 0.0005)
  );
  const isMicroCreep = !!(
    timeSec > 0 &&
    stillNotAtTarget &&
    gapGoldPct !== null &&
    gapGoldPct <= 0.06 &&
    creepGens >= 40 &&
    creepRatePer10Gen < minCreepRate &&
    !activelyClimbing
  );

  // 2. Smart Shock Counter (Release 3.4.1: consecutive Shock rows = 1 Shock block, plus lifetime cap + cooldown)
  const bestGen = (stagInfo && stagInfo.bestGen !== null) ? stagInfo.bestGen : 0;
  const maxTotalShocks = model === "Dante" ? 4 : 3;

  const allShockBlocks = countShockBlocks(priorLogs);
  const totalShocksInRun = allShockBlocks.count;
  const lastShockGenOverall = allShockBlocks.lastShockGen;
  const gensSinceLastShock = lastShockGenOverall >= 0 ? Math.max(0, gen - lastShockGenOverall) : 999;

  const shockRefGen = isMicroCreep ? Math.min(anchorGen, bestGen || anchorGen) : bestGen;
  const logsSinceRef = (!isMicroCreep && justBrokePB) ? [] : priorLogs.filter(l => l.gen > shockRefGen);
  const shockCyclesSincePB = countShockBlocks(logsSinceRef).count;
  // Release 2.3+ / 3.0.1: Read Archive once for Hyperband Early-Stopping & duplicate-suggestion guard
  const archTargetSec = targetSec || track.wr || calcDefaultWrTarget(track.gold);
  const archSameModel = loadTrialsForId(track.id)
    .filter(t => (t.model || "Virgil") === model && t.brain);
  const testedDoneMap = new Map();
  archSameModel.forEach(tr => {
    const sr = inferTrialStopReason(tr, archTargetSec);
    if (sr !== "early_stop") testedDoneMap.set(brainSigKey(tr.brain), tr);
  });
  const isPatchAlreadyTested = (patch) => {
    const cand = { ...actualBrain, ...patch };
    if (patch.hiddenKey !== undefined) cand.hiddenLayers = keyToHiddenLayers(patch.hiddenKey);
    return testedDoneMap.has(brainSigKey(cand));
  };
  const archTimed = archSameModel.filter(t => t.pb && t.pb > 0);
  const bestArchivePb = archTimed.length > 0 ? Math.min(...archTimed.map(t => t.pb)) : null;
  const activeBestTime = (stagInfo && stagInfo.bestTime)
    ? (timeSec > 0 ? Math.min(timeSec, stagInfo.bestTime) : stagInfo.bestTime)
    : (timeSec > 0 ? timeSec : null);
  const activeBestGen = (stagInfo && stagInfo.bestTime && (!timeSec || timeSec >= stagInfo.bestTime - 0.005))
    ? stagInfo.bestGen
    : (timeSec > 0 ? gen : null);
  const isNewTrackRecord = !!(bestArchivePb !== null && activeBestTime !== null && activeBestTime < bestArchivePb - 0.004);
  const isBeatenOrTiedByArchive = !!(bestArchivePb !== null && activeBestTime !== null && activeBestTime >= bestArchivePb - 0.004);

  // Release 3.1: Evaluate lastPriorLog, Post-Shock Settle Gate & Fix Regression FIRST so Early-Stop NEVER clashes!
  const recent2Logs = priorLogs.slice(-2);
  const lastPriorLog = priorLogs.length > 0 ? priorLogs[priorLogs.length - 1] : null;
  const lastPriorNormTags = (lastPriorLog && Array.isArray(lastPriorLog.tags))
    ? lastPriorLog.tags.map(normalizeObsTagId).filter(Boolean)
    : [];
  const lastPriorWasShock = !!(lastPriorLog && (
    lastPriorLog.phaseKey === "shock" ||
    (typeof lastPriorLog.summary === "string" && lastPriorLog.summary.startsWith("Mini Shock"))
  ));
  const justExitedShock = !!(lastPriorWasShock && gen > (Number(lastPriorLog.gen) || 0));
  const postShockSettle = !!(justExitedShock && !justBrokePB);
  const postShockBreakout = !!(justExitedShock && justBrokePB);
  const minShockCooldown = (model === "Dante" || effectiveW > 110) ? 30 : 25;
  const shockCooldownActive = !!(
    justExitedShock ||
    (totalShocksInRun > 0 && gensSinceLastShock < minShockCooldown) ||
    (isMicroCreep && justBrokePB && totalShocksInRun > 0 && gensSinceLastShock < 40)
  );

  const regThreshold = calcRegressionThreshold(track.gold || 10.0);
  const prevPenaltyFixTags = lastPriorNormTags.filter(t => t === "wobbly" || t === "bad_line" || t === "hitting_wall");
  const prevPenaltyBumped = !!(lastPriorLog && lastPriorLog.recParams && lastPriorLog.prevParams && (
    (lastPriorLog.recParams.smooth > lastPriorLog.prevParams.smooth + 0.1) ||
    (lastPriorLog.recParams.road > lastPriorLog.prevParams.road + 0.1) ||
    (lastPriorLog.recParams.wall > lastPriorLog.prevParams.wall + 0.1)
  ));
  const stepSlowdown = (timeSec > 0 && lastPriorLog && lastPriorLog.time > 0 && !lastPriorLog.dnf)
    ? Number((timeSec - lastPriorLog.time).toFixed(3))
    : 0;
  const prevWasWallRideFix = lastPriorNormTags.includes("wall_ride");
  const isFixRegression = !!(
    timeSec > 0 &&
    !prevWasWallRideFix &&
    stepSlowdown >= regThreshold &&
    (prevPenaltyFixTags.length > 0 || prevPenaltyBumped)
  );
  const fixRegressionDelta = isFixRegression ? Number(stepSlowdown.toFixed(2)) : 0;
  const fixRegressionTags = isFixRegression ? prevPenaltyFixTags : [];

  // Non-record brains stop early after Shock 1 ONLY after completing >=1 Phase-3 settle round (NOT immediately upon exiting Shock or during Fix Regression!)
  const earlyStopShock1 = !!(
    model !== "Dante" &&
    isBeatenOrTiedByArchive &&
    !justBrokePB &&
    !justExitedShock &&
    !isFixRegression &&
    (shockCyclesSincePB >= 1 || totalShocksInRun >= 2) &&
    (stag >= 20 || isMicroCreep) &&
    lastStepDrop < 0.005
  );
  const hitShockQuota = (shockCyclesSincePB >= 2) || (totalShocksInRun >= maxTotalShocks);
  const shockLevel = (shockCyclesSincePB >= 1 || totalShocksInRun >= (maxTotalShocks - 1) || stag >= 35 || (isMicroCreep && creepGens >= 65 && totalShocksInRun >= 1)) ? 2 : 1;
  const shockExhausted = earlyStopShock1 || (
    !justExitedShock &&
    !isFixRegression &&
    (isMicroCreep || (!justBrokePB && stag >= 20)) &&
    hitShockQuota
  );

  // 3. Observation Escalation (Lv.2) & Over-correction Back-off
  const escalatedTags = [];
  const backoffs = [];

  for (const tagId of activeObs) {
    // Check if exact same symptom appeared in last 2 prior logs (>= 3 Gens ago to ignore 1-Gen playback lag)
    const repeatedRecently = recent2Logs.some(l => (gen - l.gen) >= 3 && Array.isArray(l.tags) && l.tags.map(normalizeObsTagId).includes(tagId));
    const bigImprovement = (lastStepDrop >= 0.35);
    if (repeatedRecently && !bigImprovement) {
      escalatedTags.push(tagId);
    }

    // Check if previous log had an opposite symptom -> Over-correction!
    if (lastPriorLog && Array.isArray(lastPriorLog.tags)) {
      const prevNormTags = lastPriorLog.tags.map(normalizeObsTagId);
      for (const [a, b] of OPPOSITE_OBS_PAIRS) {
        if (tagId === b && prevNormTags.includes(a)) {
          backoffs.push({ prev: a, curr: b });
        } else if (tagId === a && prevNormTags.includes(b)) {
          backoffs.push({ prev: b, curr: a });
        }
      }
    }
  }

  // 4. Brain Audit Loop (Underfitting / Over-parameterized / Sensor Blindness)
  const auditIssues = []; // { sev: 'crit'|'warn'|'info', title, detail }
  const activeObsNormSet = new Set((activeObs || []).map(normalizeObsTagId).filter(Boolean));
  const timeImprovedNow = !!(timeSec > 0 && (justBrokePB || lastStepDrop >= 0.005));
  const isSymptomRelevant = (tagId) => {
    if (activeObsNormSet.has(tagId)) return true;
    if (timeImprovedNow) return false;
    return lastPriorNormTags.includes(tagId);
  };

  const tagFreq = {};
  priorLogs.slice(-3).forEach(l => {
    if (Array.isArray(l.tags)) {
      l.tags.forEach(t => { const nt = normalizeObsTagId(t); if (nt) tagFreq[nt] = (tagFreq[nt] || 0) + 1; });
    }
  });
  activeObsNormSet.forEach(nt => { tagFreq[nt] = (tagFreq[nt] || 0) + 1; });
  const activeCountOf = (tagId) => isSymptomRelevant(tagId) ? (tagFreq[tagId] || 0) : 0;

  const isDirect = actualBrain.hiddenLayers.length === 0 && effectiveW <= 28;
  const is1Layer = actualBrain.hiddenLayers.length === 1;
  const abInputCount = (Number(actualBrain.rays) || 0)
    + (actualBrain.speed ? 1 : 0)
    + (actualBrain.steering ? 1 : 0)
    + (actualBrain.slip ? 1 : 0)
    + (actualBrain.trackPos ? 2 : 0)
    + (Number(actualBrain.curvePreview) || 0);
  const upgrade1LNodes = abInputCount >= 9 ? 6 : 4;
  const trackComp = (lastGridAnalysis && lastGridAnalysis.valid) ? lastGridAnalysis.brain.complexity : 0;

  // 4a. Brain Ceiling & Saturation (Release 2.2: wait for Shock Lv.2 to finish, and DEFER next-brain choice to Bayesian Lab — zero contradiction!)
  const stillSlowerThanGold = (bestGapGoldPct !== null && bestGapGoldPct > 0.005);
  const ceilingStuck = (!justBrokePB && (shockExhausted || stag >= 55)) || (isMicroCreep && shockExhausted);
  const stuckDesc = (isMicroCreep && stag < 20)
    ? `คืบช้า -${creepRatePer10Gen.toFixed(3)}s/10G มา ${creepGens} Gen`
    : `ไม่ทุบ PB ${stag} Gen`;
  const pbDisplayStr = activeBestTime !== null
    ? `${fmtTime(activeBestTime)}${activeBestGen !== null ? ` @G${activeBestGen}` : ""}`
    : (timeSec > 0 ? fmtTime(timeSec) : "-");
  const labPointer = model === "Dante"
    ? `คงเวลาปัจจุบันหรือสลับไปฝึก/ทวนสนามอื่นใน Dante Hub`
    : `เก็บเข้าคลังแล้วไปเลือกสเปกใหม่ในแท็บ 🧪 Brain Lab`;

  if (ceilingStuck && !(isDirect && track.tuneMods && track.tuneMods.isPureStraight && !stillSlowerThanGold)) {
    const layerDesc = isDirect ? `Direct (${effectiveW}w)` : (is1Layer ? `1 Layer (${actualBrain.hiddenLayers[0] || 4} โหนด, ${effectiveW}w)` : `2 Layers (${effectiveW}w)`);
    if (stillSlowerThanGold) {
      const gapRef = activeBestTime !== null ? activeBestTime : timeSec;
      const gapSecTxt = gapRef > 0 ? ` +${(gapRef - track.gold).toFixed(2)}s` : "";
      auditIssues.push({
        sev: "crit",
        isCeiling: true,
        text: `สมอง ${layerDesc} ตันที่ PB ${pbDisplayStr} (ช้ากว่า Gold${gapSecTxt} • Shock รวม ${Math.max(shockCyclesSincePB, totalShocksInRun)} รอบ) → ${labPointer}`
      });
    } else if (stillNotAtTarget) {
      const fastFailNote = earlyStopShock1
        ? `⚡ Early-Stop หลังพักฟื้นจาก Shock 1: สมอง ${layerDesc} ทำ PB ดีสุด ${pbDisplayStr} (ยังไม่แซงแชมป์คลัง ${fmtTime(bestArchivePb)}) → ตัดจบไม่ต้องรอ Shock 2 แล้ว${labPointer}`
        : `สมอง ${layerDesc} อิ่มตัวที่ PB ${pbDisplayStr} (Shock รวม ${Math.max(shockCyclesSincePB, totalShocksInRun)} รอบ / ${stuckDesc}) → ปิดจ๊อบ หรือ${labPointer}`;
      auditIssues.push({
        sev: "warn",
        isCeiling: true,
        text: fastFailNote
      });
    } else {
      auditIssues.push({
        sev: "warn",
        isCeiling: true,
        text: `🏆 ทะลุเป้าเร็วสุดแล้วและอิ่มตัว (Shock ${shockCyclesSincePB} รอบ / ${stuckDesc}) → กด "📦 เก็บเข้าคลัง" แล้วปิดจ๊อบสนามนี้ได้เลย!`
      });
    }
  } else if (isDirect && !(track.tuneMods && track.tuneMods.isPureStraight) && stillSlowerThanGold && gen >= 120 && gapGoldPct > 0.008) {
    auditIssues.push({
      sev: "crit",
      isCeiling: true,
      text: `สมอง Direct (${effectiveW}w) รันถึง Gen ${gen} แล้วยังช้ากว่า Gold → หยุดแล้ว${labPointer}`
    });
  } else if (model !== "Dante" && bestArchivePb !== null && activeBestTime !== null && gen >= 40 && stag >= 15 && shockCyclesSincePB === 0 && (activeBestTime - bestArchivePb) >= 0.12) {
    auditIssues.push({
      sev: "warn",
      isCeiling: true,
      text: `⏱️ Early-Stop แนะนำ (Hyperband): ถึง Gen ${gen} ยังตามหลังแชมป์คลังอยู่ +${(activeBestTime - bestArchivePb).toFixed(2)}s (${fmtTime(activeBestTime)} vs ${fmtTime(bestArchivePb)}) และเริ่มค้าง ${stag}G → ตัดจบเก็บเข้าคลังแล้วลองตัวถัดไปได้เลยเพื่อประหยัดเวลา`
    });
  }

  // 4a-extra. Neuron Bottleneck Detector (Release 1.2: e.g. 10 inputs crushed into 4 hidden neurons!)
  if (is1Layer && actualBrain.hiddenLayers[0] <= 4 && abInputCount >= 9 && stillSlowerThanGold && (gen >= 35 || shockCyclesSincePB >= 1) && !isPatchAlreadyTested({ hiddenKey: "6" })) {
    const alreadyCrit1L = auditIssues.some(x => x.text.includes("สมอง 1 Layer"));
    if (!alreadyCrit1L) {
      auditIssues.push({
        sev: "crit",
        text: `คอขวดนิวรอน (Underfitting): มี Input ถึง ${abInputCount} เส้นแต่บีบลงเหลือแค่ ${actualBrain.hiddenLayers[0]} โหนด ทำให้แยกจังหวะโค้งไม่ทัน (Gen ${gen} ยังไม่ผ่าน Gold) → ขยายเป็น 1 Layer (6 โหนด)`
      });
    }
  }

  // 4b. Over-parameterized / Brain vs Current Level Max Pop mismatch
  if (model === "Virgil" && track.hasGrid && effectiveW > Math.max(40, track.defaultW * 1.9)) {
    if (gen >= 15 && priorLogs.length >= 2 && dropPer10Gen < 0.12 && gapGoldPct !== null && gapGoldPct > 0.05) {
      auditIssues.push({
        sev: "warn",
        text: `สมองใหญ่เกินความซับซ้อนสนาม (${effectiveW}w เทียบที่แนะนำ ~${track.defaultW}w) ทำให้พัฒนาการอืด (${dropPer10Gen.toFixed(2)}s/10 Gen) กับฝูงปัจจุบัน (${effectivePop} คัน) → ลองลดนิวรอน/ปิดเซ็นเซอร์ส่วนเกิน`
      });
    }
  }
  const minPopComfort = minComfortablePopForWeights(effectiveW, model);
  if (effectivePop > 0 && effectivePop < minPopComfort - 8) {
    auditIssues.push({
      sev: "info",
      text: `สมองขนาด ${effectiveW}w ค่อนข้างใหญ่สำหรับฝูงตามเลเวลปัจจุบัน (${effectivePop} คัน/Gen • จะลื่นขึ้นเมื่อเลเวลอัปถึง ~${minPopComfort} คัน) → ระหว่างนี้แนะนำลดนิวรอนลงเล็กน้อยหรือรัน Gen มากขึ้น`
    });
  }

  // 4c. Sensor Blindness (only warns if symptom is STILL active/relevant >= 2x AND proposed tweak is NOT already tested in Archive)
  const hitWallCnt = activeCountOf("hitting_wall");
  if (hitWallCnt >= 2) {
    const nextCrv = actualBrain.curvePreview + 1;
    const untestedRange = [280, 300].find(rng => rng > actualBrain.range && !isPatchAlreadyTested({ range: rng }));
    if (!actualBrain.speed && !isPatchAlreadyTested({ speed: true })) {
      auditIssues.push({ sev: "crit", text: `ตาบอดความเร็ว: ชน/ไถกำแพงซ้ำ ${hitWallCnt} รอบ แต่ Speed Sense ยังปิด (OFF) → เปิด Speed = ON ในสมอง` });
    } else if (actualBrain.curvePreview < 2 && !(track.tuneMods && track.tuneMods.isPureStraight) && !isPatchAlreadyTested({ curvePreview: nextCrv })) {
      auditIssues.push({ sev: "warn", text: `เห็นโค้งช้าไป: ชน/ไถกำแพงซ้ำ ${hitWallCnt} รอบทั้งที่เปิด Speed แล้ว → เพิ่ม Curve Preview จาก ${actualBrain.curvePreview} → ${nextCrv}` });
    } else if (actualBrain.range < 260 && untestedRange) {
      auditIssues.push({ sev: "warn", text: `ระยะส่องสั้นไป: ชน/ไถกำแพงซ้ำ ${hitWallCnt} รอบ (Range ${fmtRangeStuds(actualBrain.range)}) → ขยาย Range เป็น ${fmtRangeStuds(untestedRange)}` });
    }
  }

  const midBrakeCnt = activeCountOf("mid_corner_brake");
  if (midBrakeCnt >= 2 && !(track.tuneMods && track.tuneMods.isPureStraight)) {
    const nextCrv = actualBrain.curvePreview + 1;
    if (actualBrain.curvePreview < 2 && !isPatchAlreadyTested({ curvePreview: nextCrv })) {
      auditIssues.push({ sev: "warn", text: `เบรกกลางโค้งซ้ำ ${midBrakeCnt} รอบ → ลองเพิ่ม Curve Preview เป็น ${nextCrv} เพื่อให้วางไลน์ก่อนเข้าโค้งแทนที่จะตกใจเบรกกลางโค้ง` });
    } else if (!actualBrain.speed && track.tuneMods && track.tuneMods.needBraking && !isPatchAlreadyTested({ speed: true })) {
      auditIssues.push({ sev: "warn", text: `เบรกกลางโค้งซ้ำ ${midBrakeCnt} รอบแต่ Speed = OFF → ลองเปิด Speed = ON ให้รถกะจังหวะชะลอได้แม่นขึ้น` });
    }
  }

  const stuckCnt = activeCountOf("stuck_cant_finish");
  if (track.tuneMods && track.tuneMods.hasPlatform && !actualBrain.trackPos && (hitWallCnt >= 2 || stuckCnt >= 2) && !isPatchAlreadyTested({ trackPos: true })) {
    auditIssues.push({ sev: "crit", text: `แพลตฟอร์มไร้กำแพงตกขอบซ้ำ แต่ Track position ยังปิด (OFF) → เปิด Track position = ON เพื่อรับรู้ระยะห่างเส้นกลางและมุมเทียบถนน` });
  }

  const wobblyCnt = activeCountOf("wobbly");
  if (wobblyCnt >= 2) {
    if (track.isSlip && !actualBrain.slip && !isPatchAlreadyTested({ slip: true })) {
      auditIssues.push({ sev: "crit", text: `รถส่าย/ปัดซ้ำ ${wobblyCnt} รอบบนพื้นลื่น แต่ Slip Sense ยังปิด (OFF) → เปิด Slip = ON` });
    } else if (!actualBrain.steering && !isPatchAlreadyTested({ steering: true })) {
      auditIssues.push({ sev: "warn", text: `รถส่ายซ้ำ ${wobblyCnt} รอบแม้ปรับ Smooth แล้ว → ลองเปิด Steering Sense = ON เพื่อให้รถรับรู้มุมล้อตัวเอง` });
    }
  }

  const badLineCnt = activeCountOf("bad_line");
  if (badLineCnt >= 2 && !(track.tuneMods && track.tuneMods.isPureStraight)) {
    const targetMinFov = track.isSlip ? 125 : 115;
    const fovOptions = track.isSlip ? [125, 130, 135] : [115, 120, 125];
    const untestedFov = fovOptions.find(f => f > actualBrain.fov && !isPatchAlreadyTested({ fov: f }));
    const nextCrv = actualBrain.curvePreview + 1;
    if (track.isSlip && !actualBrain.slip && !isPatchAlreadyTested({ slip: true })) {
      auditIssues.push({ sev: "crit", text: `โค้งบานซ้ำ ${badLineCnt} รอบบนพื้นลื่น แต่ Slip Sense ยังปิด (OFF) → เปิด Slip = ON` });
    } else if (actualBrain.rays < 7 && !isPatchAlreadyTested({ rays: actualBrain.rays + 2 })) {
      auditIssues.push({ sev: "warn", text: `โค้งบานซ้ำ ${badLineCnt} รอบ (ใช้แค่ ${actualBrain.rays} Rays) → ลองเพิ่ม Distance Rays เป็น ${actualBrain.rays + 2} เส้น` });
    } else if (actualBrain.fov < targetMinFov && untestedFov) {
      auditIssues.push({ sev: "warn", text: `มุมมองแคบตอนพับเข้าโค้ง: โค้งบานซ้ำ ${badLineCnt} รอบ (FOV ${actualBrain.fov}°) → ขยาย FOV เป็น ${untestedFov}°` });
    } else if (actualBrain.curvePreview < 2 && !isPatchAlreadyTested({ curvePreview: nextCrv })) {
      auditIssues.push({ sev: "warn", text: `โค้งบานซ้ำ ${badLineCnt} รอบ → ลองเพิ่ม Curve Preview เป็น ${nextCrv} เพื่อวางไลน์ล่วงหน้า` });
    }
  }

  if (stuckCnt >= 2) {
    const untestedFov = [125, 130].find(f => f > actualBrain.fov && !isPatchAlreadyTested({ fov: f }));
    if (actualBrain.fov < 115 && untestedFov) {
      auditIssues.push({ sev: "crit", text: `วิ่งไม่จบซ้ำ ${stuckCnt} รอบ (FOV ${actualBrain.fov}°) → ขยาย FOV เป็น ${untestedFov}°+ และเพิ่ม Rays` });
    } else if (isDirect && !isPatchAlreadyTested({ hiddenKey: "4" })) {
      auditIssues.push({ sev: "crit", text: `วิ่งไม่จบซ้ำ ${stuckCnt} รอบด้วยสมอง Direct → ลองเพิ่ม 1 Hidden Layer (4 โหนด)` });
    }
  }

  if (neverFinishedYet && gen >= 15 && (dnfStreak >= 2 || gen >= 25)) {
    const alreadyWarnedStuck = auditIssues.some(x => x.text.includes("วิ่งไม่จบซ้ำ"));
    if (!alreadyWarnedStuck) {
      const untestedFov = [120, 125, 130].find(f => f > actualBrain.fov && !isPatchAlreadyTested({ fov: f }));
      if (actualBrain.fov < 115 && !(track.tuneMods && track.tuneMods.isPureStraight) && untestedFov) {
        auditIssues.push({ sev: "crit", text: `ยังไม่เข้าเส้นชัยเลยถึง Gen ${gen} (DNF ${dnfStreak} รอบ, FOV ${actualBrain.fov}°) → ขยาย FOV เป็น ${untestedFov}° และเพิ่ม Rays` });
      } else if (isDirect && !(track.tuneMods && track.tuneMods.isPureStraight) && !isPatchAlreadyTested({ hiddenKey: "4" })) {
        auditIssues.push({ sev: "warn", text: `ยังไม่เข้าเส้นชัยเลยถึง Gen ${gen} ด้วยสมอง Direct → ถ้าติ๊กอาการแล้วยังไม่ผ่านโค้ง ลองขยับเป็น 1 Hidden Layer (4 โหนด)` });
      } else {
        auditIssues.push({ sev: "warn", text: `ยังไม่เข้าเส้นชัยเลยถึง Gen ${gen} (DNF ${dnfStreak} รอบ) → ลองติ๊กอาการที่เห็น (เช่น ชน/ไถกำแพง, โค้งบาน, รถส่าย) เพื่อให้ระบบปรับสูตรแก้ตรงจุด` });
      }
    }
  }

  const worstSev = auditIssues.some(x => x.sev === "crit") ? "crit"
    : (auditIssues.some(x => x.sev === "warn") ? "warn" : "ok");

  return {
    priorCount: priorTimedLogs.length,
    dnfStreak,
    neverFinishedYet,
    dropPer10Gen: Number(dropPer10Gen.toFixed(2)),
    lastStepDrop: Number(lastStepDrop.toFixed(2)),
    holdPhase1ForMomentum,
    anchorGen,
    anchorTime,
    creepGens,
    creepDrop: Number(creepDrop.toFixed(2)),
    creepRatePer10Gen: Number(creepRatePer10Gen.toFixed(4)),
    minCreepRate: Number(minCreepRate.toFixed(4)),
    isMicroCreep,
    shockCyclesSincePB,
    totalShocksInRun,
    maxTotalShocks,
    gensSinceLastShock,
    shockCooldownActive,
    shockLevel,
    shockExhausted,
    earlyStopShock1,
    bestArchivePb,
    testedDoneSigs: Array.from(testedDoneMap.keys()),
    justExitedShock,
    postShockSettle,
    postShockBreakout,
    activeBestTime,
    activeBestGen,
    regThreshold,
    isFixRegression,
    fixRegressionDelta,
    fixRegressionTags,
    escalatedTags,
    backoffs,
    auditIssues,
    worstSev
  };
}

function getActiveTrackFromGrid() {
  const a = lastGridAnalysis || analyzeGridTrack();
  const label = customTrackName || "Custom Grid 16×16";
  const bronzeSec = parseTime(trackMedals.bronze);
  const silverSec = parseTime(trackMedals.silver);
  const goldSec = parseTime(trackMedals.gold);
  const fastestSec = parseTime(trackMedals.fastest);
  const logId = activeSavedTrackId || "draft";

  if (a && a.valid) {
    const b = a.brain;
    const raysStr = b.rays === 3 ? "3 เส้น (หรือต่ำสุดเกม)" : `${b.rays} เส้น`;
    return {
      hasGrid: true,
      id: logId,
      name: label,
      mode: a.mode,
      archetype: a.archetype,
      phys: a.phys,
      dist: a.distStr,
      exactDist: a.totalDistExact,
      bronze: bronzeSec > 0 ? bronzeSec : null,
      silver: silverSec > 0 ? silverSec : null,
      gold: goldSec > 0 ? goldSec : a.estGold,
      isUserGold: goldSec > 0,
      estGold: a.estGold,
      fastest: fastestSec > 0 ? fastestSec : null,
      wr: fastestSec > 0 ? fastestSec : calcDefaultWrTarget(goldSec > 0 ? goldSec : a.estGold),
      defaultW: b.estWeights,
      isSlip: a.tuneMods.isSlip,
      tuneMods: a.tuneMods,
      vSpec: {
        rays: `${raysStr} • FOV ${b.fov}° • Range ${fmtRangeStuds(b.range)}`,
        senses: b.sensesText,
        layers: `${b.hiddenLabel} • ~${b.estWeights}w (1–24 neurons/ชั้น • ใช้ Max Pop ตามเลเวล)`,
        focus: a.reasons[0] || (a.hazards[0] ? a.hazards[0].text : "วิเคราะห์จากกริด 16×16")
      }
    };
  }
  return {
    hasGrid: false,
    id: logId,
    name: `${label} (ยังไม่ได้วาด)`,
    mode: "-",
    archetype: { id: "none", label: "ยังไม่ได้วาดสนาม", badgeClass: "badge neutral" },
    phys: null,
    dist: "0 m",
    exactDist: 0,
    bronze: bronzeSec > 0 ? bronzeSec : null,
    silver: silverSec > 0 ? silverSec : null,
    gold: goldSec > 0 ? goldSec : 10.0,
    isUserGold: goldSec > 0,
    estGold: 10.0,
    fastest: fastestSec > 0 ? fastestSec : null,
    wr: fastestSec > 0 ? fastestSec : calcDefaultWrTarget(goldSec > 0 ? goldSec : 10.0),
    defaultW: 16,
    isSlip: false,
    tuneMods: null,
    vSpec: {
      rays: "ยังไม่มีข้อมูลกริด — กลับไปวาดสนามบน 16×16 Grid ก่อน",
      senses: "-",
      layers: "-",
      focus: "คุณยังสามารถกรอก Weights / Gen / Lap Time เพื่อคำนวณค่าจูนด้วยมือได้ทันที"
    }
  };
}

function getMedalStatus(track, timeSec) {
  if (!timeSec || timeSec <= 0) return { text: "", cls: "badge neutral" };
  if (track.fastest && timeSec <= track.fastest) return { text: "🏆 ทะลุเป้าเร็วสุดแล้ว!", cls: "badge green" };
  if (track.isUserGold && timeSec <= track.gold) return { text: "🥇 ผ่าน Gold แล้ว", cls: "badge green" };
  if (track.silver && timeSec <= track.silver) return { text: "🥈 ผ่าน Silver", cls: "badge amber" };
  if (track.bronze && timeSec <= track.bronze) return { text: "🥉 ผ่าน Bronze", cls: "badge amber" };
  if (!track.isUserGold && track.hasGrid && timeSec <= track.gold) return { text: "🥇 ผ่าน Est. Gold", cls: "badge green" };
  return { text: "กำลังไล่เหรียญ", cls: "badge neutral" };
}

function getBrainTier(effectiveW, model) {
  if (effectiveW > 150) return { id: "dante", label: "Deep / Large (>150w)", minRate: 1, maxRate: 15 };
  if (effectiveW <= 24) return { id: "direct", label: "Direct (<=24w)", minRate: 8, maxRate: 35 };
  if (effectiveW <= 70) return { id: "mid1", label: "1-Layer กลาง (25–70w)", minRate: 3, maxRate: 25 };
  return { id: "large1", label: "1-Layer ใหญ่ (71–150w)", minRate: 2, maxRate: 20 };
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

function markNewBest() {
  document.getElementById("stagInput").value = 0;
  setPhaseOverride("auto");
  const timeEl = document.getElementById("timeInput");
  timeEl.focus();
  timeEl.select();
  showToast("พร้อมพิมพ์เวลา NEW BEST แล้ว (ระบบจะล้าง Stagnant เป็น 0 อัตโนมัติ)");
}

function bumpGen(delta) {
  const genEl = document.getElementById("genInput");
  const stagEl = document.getElementById("stagInput");
  genEl.value = Math.max(0, Math.floor(parseFloat(genEl.value) || 0)) + delta;
  if (!autoStagEnabled) {
    stagEl.value = Math.max(0, Math.floor(parseFloat(stagEl.value) || 0)) + delta;
  }
  updateConsole();
  saveDraftState();
  showToast(`บวก Gen +${delta} แล้ว (อัปเดต Stagnant ตามจริงอัตโนมัติ)`);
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

function calcForPhase(ctx, phaseKey) {
  const { track, effectiveW, effectivePop, sqrtW, popFactor, tier, isSlipTrack, gapGoldPct, gapTargetPct, stag, gen } = ctx;
  const mods = track.tuneMods || null;

  let phase = "Phase 1 — Explore";
  let badgeClass = "badge";
  let alertClass = "alert-box";
  let kScale = currentModel === "Dante" ? 0.80 : 0.95;
  let rawStrength = 0.16;
  let rawCrossover = 10;
  let elites = 1;

  let progressReward = mods ? mods.progressP1 : 1.0;
  let finishReward = 2.0;
  let lapReward = 10.0;
  let speedReward = mods ? mods.speedP1 : 1.5;
  let survivalReward = 0.0;

  let smoothPenalty = mods ? mods.smoothP1 : 0.0;
  let centerPenalty = mods ? mods.centerP1 : 0.0;
  let wallPenalty = mods ? mods.wallP1 : (isSlipTrack ? 1.5 : 1.0);
  let roadPenalty = mods ? mods.roadP1 : 0.0;
  let note = "";

  if (phaseKey === "idle") {
    phase = "รอรับค่าพารามิเตอร์";
    alertClass = "alert-box info";
    kScale = currentModel === "Dante" ? 0.80 : 0.95;
    rawStrength = (mods && mods.isPureStraight) ? 0.12 : 0.16;
    rawCrossover = (mods && mods.isPureStraight) ? 5 : (currentModel === "Dante" ? 15 : 10);
    note = track.hasGrid
      ? `รับผลวิเคราะห์จาก "${track.name}" (${track.archetype.label} • ${track.mode} • ${track.dist} • ~${effectiveW}w) — ค่าด้านล่างปรับเป็นสูตร Phase 1 ของสนามนี้แล้ว กรอก Gen / Best Lap Time หรือกดแถบ Phase ด้านบนได้เลย`
      : `ยังไม่ได้วาดสนามบนกริด 16×16 — กลับไปแท็บ "16×16 Grid วาดสนาม" เพื่อวิเคราะห์สนาม หรือกรอกตัวเลขในช่องซ้ายเพื่อคำนวณค่าจูนได้เลย`;
  } else if (phaseKey === "shock") {
    const isShockLv2 = !!(ctx.feedback && ctx.feedback.shockLevel >= 2);
    const inWrZone = (gapGoldPct !== null && gapGoldPct <= 0.005);
    phase = isShockLv2 ? "Mini Shock Lv.2 — เขย่าแรงขึ้น" : "Mini Shock — เขย่าทะลุหลุม";
    badgeClass = "badge red";
    alertClass = "alert-box danger";
    kScale = (currentModel === "Dante" ? 0.65 : 0.78) + (isShockLv2 ? 0.10 : 0);
    rawStrength = ((currentModel === "Dante" ? 0.13 : 0.11) + (isShockLv2 ? 0.03 : (stag >= 30 ? 0.02 : 0))) * (0.95 + 0.05 * popFactor);
    rawCrossover = (tier.id === "direct" ? 10 : 15) + (isShockLv2 ? 5 : 0);
    elites = 1;
    // In WR-Zone (already faster than Gold), keep Progress = 0 so 100% of shock energy hunts for faster WR lines!
    progressReward = (inWrZone || (mods && mods.isPureStraight)) ? 0.0 : 0.5;
    finishReward = inWrZone ? 2.0 : 2.5;
    speedReward = (mods && mods.hasLoop) ? 0.5 : 0.0;
    survivalReward = 0.0;
    wallPenalty = mods ? mods.wallP3 : (isSlipTrack ? 1.0 : 0.5);
    smoothPenalty = inWrZone ? (mods ? mods.smoothP3 : 0.0) : (mods ? mods.smoothP2 : 0.0);
    centerPenalty = 0.0;
    roadPenalty = mods ? mods.roadP3 : 0.0;
    note = isShockLv2
      ? `โหมดเขย่าหลุม Lv.2${inWrZone ? " (WR-Zone: ล็อก Progress=0 โฟกัสเวลาล้วน)" : ""} — เพิ่มแรง Rate/Strength/Crossover แต่ล็อก Elites = 1 ปล่อยรัน 10–15 Gen ถ้ารอบนี้ยังไม่หลุดให้ดูคำแนะนำอัปเกรดสมองใน Brain Audit`
      : `โหมดเขย่าหลุมรอบที่ 1${inWrZone ? " (WR-Zone: ล็อก Progress=0 ล่าไลน์เร็วกว่าเดิม)" : ""} — ล็อก Elites = 1 กันแชมป์เดิมหาย ปล่อยรัน 10–15 Gen เพื่อโยนลูกหลานอีก ${Math.max(1, effectivePop - 1)} คันออกไปหาไลน์ใหม่`;
  } else if (phaseKey === "p3") {
    // Release 1.3: 3-Stage WR Polish (3a Fast Push >1.2% -> 3 Fine Polish 0.6–1.2% -> 3b Micro-Polish <=0.6%)
    const effTargetGap = gapTargetPct !== null ? gapTargetPct : 0.010;
    const isFastPush  = (gapTargetPct !== null && gapTargetPct > 0.012);
    const isUltraFine = (gapTargetPct !== null && gapTargetPct <= 0.006 && stag < 15);
    phase = isUltraFine
      ? "Phase 3b — WR Micro-Polish (0.02)"
      : (isFastPush ? "Phase 3a — Fast WR Push (กดเวลาไว)" : "Phase 3 — WR Polish (รีดเสี้ยววิ)");
    badgeClass = "badge green";
    alertClass = "alert-box green";
    const baseK3 = currentModel === "Dante" ? 0.25 : (tier.id === "direct" ? 0.34 : 0.28);
    kScale = isUltraFine ? (baseK3 * 0.85) : (isFastPush ? (baseK3 * 1.20) : baseK3);
    rawStrength = isUltraFine
      ? 0.02
      : (isFastPush ? (0.035 + Math.min(0.03, effTargetGap * 1.4)) : 0.03);
    if (currentModel === "Dante") {
      rawCrossover = isUltraFine ? 0 : 5;
      elites = 2;
    } else {
      rawCrossover = (isFastPush && effTargetGap > 0.015 && tier.id !== "direct") ? 5 : 0;
      elites = 1;
    }
    progressReward = 0.0;
    finishReward = mods ? mods.finishP3 : 2.0;
    speedReward = 0.0;
    survivalReward = 0.0;
    wallPenalty = mods ? mods.wallP3 : (isSlipTrack ? 1.0 : 0.5);
    smoothPenalty = mods ? mods.smoothP3 : 0.0;
    centerPenalty = 0.0;
    roadPenalty = mods ? mods.roadP3 : 0.0;
    const dispSt = snap(rawStrength, 0.01, 0.02, 0.30).toFixed(2);
    note = isUltraFine
      ? `Phase 3b (รีด WR ระดับเสี้ยววิสุดท้าย!): ใกล้เป้า ≤0.6% → กด Strength เหลือ ${dispSt} + Crossover 0% + ปิด Progress/Speed/Road เพื่อขัดน้ำหนักทีละ ~1–2 เส้นแบบไม่พังไลน์`
      : (isFastPush
        ? `Phase 3a (เพิ่งผ่าน Gold แต่ยังห่างเป้า >1.2%): ใช้แรงสุ่มคล่องตัว (${dispSt}) เพื่อให้เวลาไหลลงไว ไม่คืบช้าทีละ 0.01s`
        : `Phase 3 (รีดเสี้ยววิ WR): ปิด Progress / Speed / Survival${roadPenalty === 0 ? " / Stay on road" : ""} = 0 และกด Strength ${dispSt} + Crossover ${rawCrossover}% เพื่อรีดเวลาต่อรอบล้วนๆ`);
  } else if (phaseKey === "p2") {
    phase = "Phase 2 — Apex Tune (บีบไลน์)";
    badgeClass = "badge amber";
    alertClass = "alert-box";
    kScale = currentModel === "Dante" ? 0.50 : 0.60;
    const posGap = gapGoldPct !== null ? Math.max(0, gapGoldPct) : 0.035;
    rawStrength = (0.06 + Math.min(0.05, posGap * 0.8)) * (0.95 + 0.05 * popFactor);
    rawCrossover = (mods && mods.isPureStraight) || tier.id === "direct" ? 0 : (currentModel === "Dante" ? 10 : 5);
    elites = 1;
    progressReward = mods ? mods.progressP2 : 0.5;
    finishReward = mods ? mods.finishP2 : 2.5;
    // Keep Speed = 0.5 until very close to Gold (<=1.5%) so the car locks in full-throttle before cutting Speed reward!
    speedReward = mods
      ? (gapGoldPct !== null && gapGoldPct <= 0.015 && !mods.hasLoop ? 0.0 : mods.speedP2)
      : ((gapGoldPct !== null && gapGoldPct <= 0.015) ? 0.0 : 0.5);
    survivalReward = 0.0;
    wallPenalty = mods ? mods.wallP2 : (isSlipTrack ? 1.0 : 0.5);
    smoothPenalty = mods ? mods.smoothP2 : 0.0;
    centerPenalty = 0.0;
    roadPenalty = mods ? mods.roadP2 : 0.0;
    note = (mods && mods.isPureStraight)
      ? `Phase 2 (ทางตรงล้วน): ปิด Progress / Speed / Stay centered = 0 แล้วคง Smooth steering = ${fmtHalf(smoothPenalty)} เพื่อให้รถพุ่งตรงนิ่งสุด`
      : (mods && mods.isHeavyBraking)
        ? `Phase 2 (บีบจุดเบรก): ปิด Speed = 0 แล้วเพื่อไม่ให้รถเร่งพุ่งชนกำแพงก่อนเข้าหักศอก เน้นคุมจังหวะเบรกและตัด Apex`
        : `Phase 2 (บีบไลน์ Apex): ลดแรงสุ่มลงและคง Finish ${fmtHalf(finishReward)} เพื่อให้รถกล้าเลียเคิร์บในมากขึ้น เช็กใน BRAIN-LIVE ถ้าแถบ GAS เต็มหลอดแล้วปิด Speed = 0 ได้เลย`;
  } else {
    phase = "Phase 1 — Explore (เปิดหัว)";
    badgeClass = "badge";
    alertClass = "alert-box info";
    kScale = currentModel === "Dante" ? 0.80 : 0.95;
    rawStrength = ((mods && mods.isPureStraight) ? 0.12 : 0.16) * popFactor;
    rawCrossover = (mods && mods.isPureStraight) ? 5 : (currentModel === "Dante" ? 15 : 10);
    elites = 1;
    progressReward = mods ? mods.progressP1 : 1.0;
    finishReward = mods ? mods.finishP1 : 3.0;
    speedReward = mods ? mods.speedP1 : 1.5;
    survivalReward = 0.0;
    wallPenalty = mods ? mods.wallP1 : (isSlipTrack ? 1.5 : 1.0);
    smoothPenalty = mods ? mods.smoothP1 : 0.0;
    centerPenalty = mods ? mods.centerP1 : 0.0;
    roadPenalty = mods ? mods.roadP1 : 0.0;
    note = (mods && mods.isPureStraight)
      ? `Phase 1 (ทางตรงล้วน): ดัน Speed = ${fmtHalf(speedReward)} + Smooth steering = ${fmtHalf(smoothPenalty)} + Stay centered = ${fmtHalf(centerPenalty)} เพื่อดัดให้พุ่งตรงเต็มหลอดไวที่สุด (ถึง Gen ${mods.p1EndGen} สลับ Phase 2 ได้เลย)`
      : (mods && mods.isHeavyBraking)
        ? `Phase 1 (สนามเบรกหนัก): ดัน Finish = ${fmtHalf(finishReward)} + Progress = ${fmtHalf(progressReward)} + Wall = ${fmtHalf(wallPenalty)} เพื่อให้คันที่วิ่งจบชนะ DNF ขาดลอยแม้มีเฉี่ยวชนช่วงแรก`
        : `Phase 1 (เปิดหัว): ใช้ Finish ${fmtHalf(finishReward)} + Mutation กว้าง${roadPenalty > 0 ? " + Stay on road " + fmtHalf(roadPenalty) : ""} เพื่อดัดให้ฝูงเข้าเส้นชัยและเหยียบ GAS เต็มหลอดไวที่สุด`;
  }

  if (currentModel === "Dante" && isSlipTrack && smoothPenalty === 0) smoothPenalty = 0.5;

  // Dante Multi-Track Anti-Forgetting Guard: preserve prior tracks' weights as Dante conquers more tracks!
  if (currentModel === "Dante" && ctx.danteGuard && ctx.danteGuard.level > 0) {
    const gLv = ctx.danteGuard.level;
    if (phaseKey === "p1" || phaseKey === "idle") {
      kScale *= (gLv >= 2 ? 0.74 : 0.86);
      rawStrength *= (gLv >= 2 ? 0.72 : 0.84);
      rawCrossover = Math.min(rawCrossover, gLv >= 2 ? 5 : 10);
      elites = Math.max(elites, gLv >= 2 && effectivePop >= 60 ? 3 : 2);
    } else if (phaseKey === "p2") {
      kScale *= (gLv >= 2 ? 0.78 : 0.88);
      rawStrength *= (gLv >= 2 ? 0.78 : 0.88);
      rawCrossover = Math.min(rawCrossover, 5);
      elites = Math.max(elites, 2);
    } else if (phaseKey === "p3") {
      rawCrossover = Math.min(rawCrossover, 5);
      elites = Math.max(elites, gLv >= 2 && effectivePop >= 60 ? 3 : 2);
    } else if (phaseKey === "shock") {
      // Even during Mini Shock, keep Elites >= 2 & moderate strength so old track pathways survive!
      kScale *= (gLv >= 2 ? 0.84 : 0.92);
      rawStrength = Math.min(rawStrength, gLv >= 2 ? 0.11 : 0.13);
      elites = Math.max(elites, 2);
    }
  }

  // Release 2.1 Level-1+3 Online Adaptive Slider Optimizer (Independent Rate/Strength/Crossover + Cross-Track Prior)
  const optAdj = (!ctx.ignoreObs && ctx.onlineOpt && ctx.onlineOpt.active && phaseKey !== "idle" && phaseKey !== "shock")
    ? ctx.onlineOpt
    : null;
  const baseTargetFlips = kScale * sqrtW * popFactor;
  const baseRateSnap = snap((baseTargetFlips / effectiveW) * 100, 1, tier.minRate, tier.maxRate);
  const baseStrengthSnap = snap(rawStrength, 0.01, 0.02, 0.30);
  const baseCrossSnap = snap(rawCrossover, 5, 0, 30);

  let effKScale = kScale;
  let effRawStrength = rawStrength;
  let effRawCrossover = rawCrossover;
  let optApplied = false;
  if (optAdj) {
    effKScale = kScale * optAdj.multK;
    effRawStrength = rawStrength * optAdj.multS;
    if (optAdj.deltaCross && tier.id !== "direct" && !(mods && mods.isPureStraight) && !(phaseKey === "p3" && gapTargetPct !== null && gapTargetPct <= 0.006)) {
      effRawCrossover = Math.max(0, Math.min(20, rawCrossover + optAdj.deltaCross));
    }
  }

  const targetFlips = effKScale * sqrtW * popFactor;
  const rawRate = (targetFlips / effectiveW) * 100;

  const elitesSnapped = snap(elites, 1, 1, Math.max(1, Math.floor(effectivePop / 5)));
  let rate = snap(rawRate, 1, tier.minRate, tier.maxRate);
  let strength = snap(effRawStrength, 0.01, 0.02, 0.30);
  let crossover = snap(effRawCrossover, 5, 0, 30);

  // Sparse-update gate: suppress low-confidence tiny 1-tick jitters so user isn't nagged unnecessarily
  if (optAdj) {
    const dRate = Math.abs(rate - baseRateSnap);
    const dStr = Math.abs(strength - baseStrengthSnap);
    const dCross = Math.abs(crossover - baseCrossSnap);
    if (optAdj.confidence < 0.35 && dRate <= 1 && dStr <= 0.0101 && dCross === 0) {
      rate = baseRateSnap;
      strength = baseStrengthSnap;
      crossover = baseCrossSnap;
    } else if (dRate > 0 || dStr > 0.0001 || dCross > 0) {
      optApplied = true;
    }
  }

  // Baseline snapped values (before live on-site observation overrides)
  const base = {
    progress: snap(progressReward, 0.5, 0, 10),
    finish:   snap(finishReward, 0.5, 0, 10),
    lap:      snap(lapReward, 0.5, 0, 10),
    speed:    snap(speedReward, 0.5, 0, 10),
    survival: snap(survivalReward, 0.5, 0, 10),
    smooth:   snap(smoothPenalty, 0.5, 0, 10),
    center:   snap(centerPenalty, 0.5, 0, 10),
    wall:     snap(wallPenalty, 0.5, 0, 10),
    road:     snap(roadPenalty, 0.5, 0, 10),
    elites:   elitesSnapped,
    rate,
    strength,
    crossover
  };

  // Apply Live On-Site Observation Adjustments (skip when calculating clean P3 preview)
  const activeObs = (!ctx.ignoreObs && Array.isArray(ctx.obsTags)) ? ctx.obsTags : [];
  let adj = { ...base };
  const fieldNotes = [];
  const brainHints = [];

  const fb = ctx.feedback || { escalatedTags: [], backoffs: [] };
  const escalatedSet = new Set(fb.escalatedTags || []);
  const backoffCurrSet = new Set((fb.backoffs || []).map(x => x.curr));
  const hasLoop = !!(mods && mods.hasLoop);
  const hasPlat = !!(mods && mods.hasPlatform);
  const hasIce = !!(mods && mods.hasIce);
  const fixRegSet = new Set(fb.fixRegressionTags || []);

  // Release 3.0.1: Fix Regression Auto-Recovery (when previous round's handling/line penalty slowed the car down!)
  if (!ctx.ignoreObs && fb.isFixRegression) {
    const prevNames = (fb.fixRegressionTags || []).map(id => {
      const nid = normalizeObsTagId(id) || id;
      return (OBSERVATIONS.find(o => o.id === nid) || {}).short || id;
    });
    const causeTxt = prevNames.length > 0 ? `แก้อาการ "${prevNames.join(" + ")}"` : "เพิ่ม Penalty";
    if (activeObs.length === 0) {
      if (!hasIce) adj.smooth = Math.min(adj.smooth, base.smooth, 0.0);
      if (!hasPlat) adj.road = Math.min(adj.road, base.road, 0.0);
      adj.wall = Math.min(adj.wall, base.wall);
      fieldNotes.push({
        type: "backoff",
        text: `เวลาช้าลง +${fb.fixRegressionDelta.toFixed(2)}s หลัง${causeTxt}รอบก่อน (Penalty เปลี่ยนสมการ Fitness ทำให้รถเลือกคันเนียนแต่ช้ากว่า) → ถอย Penalty กลับสูตรฐานอัตโนมัติ และคง Rate/Strength ไว้`
      });
    } else if ((fb.backoffs || []).length === 0) {
      fieldNotes.push({
        type: "backoff",
        text: `เวลาช้าลง +${fb.fixRegressionDelta.toFixed(2)}s หลัง${causeTxt}รอบก่อน → คุมเพดาน Penalty ไม่ให้กดแรงขึ้น (ไม่ดันเป็น Lv.2) เพื่อป้องกันรถช้าลงกว่าเดิม`
      });
    }
  }

  if (activeObs.length > 0) {
    const has = id => activeObs.includes(id);
    const isLv2 = id => escalatedSet.has(id) && !backoffCurrSet.has(id) && !(fb.isFixRegression && fixRegSet.has(id));
    const isBackoff = id => backoffCurrSet.has(id) || (fb.isFixRegression && fixRegSet.has(id));
    const isUnsafe = has("hitting_wall") || has("wall_ride");
    const ab = ctx.actualBrain || null;
    const doneSigSet = new Set((fb && Array.isArray(fb.testedDoneSigs)) ? fb.testedDoneSigs : []);
    const isHintPatchDone = (patch) => {
      if (!ab) return false;
      const cand = { ...ab, ...patch };
      if (patch.hiddenKey !== undefined) cand.hiddenLayers = keyToHiddenLayers(patch.hiddenKey);
      return doneSigSet.has(brainSigKey(cand));
    };

    // Release 3.4.1: Consolidate Over-correction back-off pairs into 1 clean bullet
    if (Array.isArray(fb.backoffs) && fb.backoffs.length > 0) {
      const prevNames = Array.from(new Set(fb.backoffs.map(bo => {
        const pNid = normalizeObsTagId(bo.prev) || bo.prev;
        return (OBSERVATIONS.find(o => o.id === pNid) || {}).short || bo.prev;
      })));
      const currNames = Array.from(new Set(fb.backoffs.map(bo => {
        const cNid = normalizeObsTagId(bo.curr) || bo.curr;
        return (OBSERVATIONS.find(o => o.id === cNid) || {}).short || bo.curr;
      })));
      fieldNotes.push({
        type: "backoff",
        text: `ตรวจพบ Over-correction (รอบก่อนแก้ "${prevNames.join(" / ")}" แรงไปจนเกิด "${currNames.join(" / ")}") → ถอยค่าสไลเดอร์กลับมาจุดกึ่งกลางอัตโนมัติ`
      });
    }

    if (has("wobbly")) {
      const lv2 = isLv2("wobbly");
      const bo = isBackoff("wobbly");
      adj.smooth = bo
        ? Math.min(hasIce ? 1.0 : 0.5, Math.max(0.5, adj.smooth))
        : Math.min(2.0, Math.max(0.5, adj.smooth + (lv2 ? 1.0 : 0.5)));
      adj.strength = Math.max(0.03, adj.strength - (bo ? 0.01 : (lv2 ? 0.02 : 0.01)));
      if (lv2) adj.crossover = Math.max(0, adj.crossover - 5);
      fieldNotes.push({
        type: bo ? "backoff" : (lv2 ? "lv2" : "normal"),
        text: bo
          ? `〰️ รถส่าย (คุมเบาเพื่อไม่ให้รถช้าลง) → คง Smooth steering แค่ ${fmtHalf(adj.smooth)} (ถ้ายังช้ากว่า PB แนะนำไม่ต้องติ๊กส่าย ปล่อยส่ายนิดๆ เพื่อเอาเวลา)`
          : `〰️ รถส่าย${lv2 ? " (ซ้ำรอบ 2 → เพิ่ม Smooth แรงขึ้น + ลด Crossover)" : ""} → Smooth steering เป็น ${fmtHalf(adj.smooth)} และลด Strength -${lv2 ? "0.02" : "0.01"}`
      });
      if (ab && !ab.steering && !isSlipTrack && !isHintPatchDone({ steering: true })) {
        brainHints.push(`เช็กสมองจริง: ตอนนี้ Steering = OFF — ถ้ายังส่ายอยู่ แนะนำเปิด Steering Sense = ON`);
      }
    }

    if (has("bad_line")) {
      const lv2 = isLv2("bad_line");
      const bo = isBackoff("bad_line");
      adj.center = 0.0;
      adj.progress = lv2 ? 0.0 : Math.max(0.0, adj.progress - 0.5);
      if (!isUnsafe) adj.wall = Math.min(adj.wall, hasIce ? 1.0 : 0.5);
      if ((phaseKey === "p1" || phaseKey === "p2") && !hasPlat && !bo) adj.road = Math.max(0.5, adj.road);
      if (bo && !hasPlat) adj.road = 0.0;
      if (isSlipTrack && !bo) adj.smooth = Math.min(2.0, Math.max(0.5, adj.smooth + (lv2 ? 0.5 : 0.0)));
      adj.rate = adj.rate + (bo ? 1 : (lv2 ? 4 : 2));
      adj.strength = adj.strength + (bo ? 0.01 : (lv2 ? 0.04 : 0.02));
      if (lv2) adj.crossover = Math.min(20, adj.crossover + 5);
      adj.elites = 1;
      fieldNotes.push({
        type: bo ? "backoff" : (lv2 ? "lv2" : "normal"),
        text: bo
          ? `🎯 โค้งบาน (ถอย Penalty กันรถช้าลง) → ปิด Stay on road = 0 และขยับ Rate +1% / Strength +0.01 แบบเบาแทน`
          : `🎯 โค้งบาน${lv2 ? " (ซ้ำรอบ 2 → เขย่าหาไลน์ใหม่แรงขึ้น)" : ""} → ปิด Stay centered = 0, ลด Progress${(phaseKey === "p1" || phaseKey === "p2") && !hasPlat ? ", เปิด Stay on road 0.5 ดึงเข้าถนน" : ""} และเพิ่ม Rate +${lv2 ? 4 : 2}% / Strength +${lv2 ? "0.04" : "0.02"}`
      });
      if (ab && isSlipTrack) {
        const needSlp = !ab.slip && !isHintPatchDone({ slip: true });
        const needFov = ab.fov < 120 && !isHintPatchDone({ fov: 125 });
        if (needSlp || needFov) {
          brainHints.push(`เช็กสมองจริง: พื้นลื่นแต่ ${needSlp ? "Slip = OFF" : ""}${needSlp && needFov ? ", " : ""}${needFov ? `FOV = ${ab.fov}°` : ""} — แนะนำเปิด Slip / ถ่าง FOV 125°+`);
        }
      }
    }

    if (has("mid_corner_brake")) {
      const lv2 = isLv2("mid_corner_brake");
      const bo = isBackoff("mid_corner_brake");
      if (!isUnsafe) adj.wall = bo ? Math.max(0.5, adj.wall - 0.5) : Math.min(adj.wall, hasIce ? 1.0 : 0.5);
      if (!has("wobbly") && !hasIce) adj.smooth = 0.0;
      if (!hasPlat) adj.road = 0.0;
      adj.center = 0.0;
      adj.speed = Math.min(2.0, adj.speed + (bo ? 0.5 : (lv2 ? 1.0 : 0.5)));
      adj.strength = adj.strength + (bo ? 0.01 : (lv2 ? 0.04 : 0.02));
      if (lv2) adj.rate = adj.rate + 2;
      fieldNotes.push({
        type: lv2 ? "lv2" : "normal",
        text: `🛑 เบรกกลางโค้ง${lv2 ? " (ซ้ำรอบ 2 → คลาย Wall + ดัน Speed/Rate)" : ""} → ${!isUnsafe ? `ลด Wall เหลือ ${fmtHalf(adj.wall)} + ` : ""}ดัน Speed +${fmtHalf(bo ? 0.5 : (lv2 ? 1.0 : 0.5))} และ Strength ให้กล้าแบกความเร็วไหลผ่านโค้ง`
      });
    }

    if (has("slow_drive")) {
      const lv2 = isLv2("slow_drive");
      const bo = isBackoff("slow_drive");
      const spdAdd = bo ? 0.5 : (lv2 ? 1.5 : (adj.speed < 1.0 ? 1.0 : 0.5));
      adj.speed = Math.min(lv2 ? 3.0 : 2.5, adj.speed + spdAdd);
      adj.survival = 0.0;
      if (!has("wobbly") && !hasIce) adj.smooth = 0.0;
      if (!hasPlat) adj.road = 0.0;
      if (!isUnsafe && !bo) adj.wall = Math.max(0.5, adj.wall - 0.5);
      adj.strength = adj.strength + (bo ? 0.01 : (lv2 ? 0.04 : 0.02));
      if (lv2) adj.rate = adj.rate + 2;
      fieldNotes.push({
        type: lv2 ? "lv2" : "normal",
        text: `🐢 ขับช้า${lv2 ? " (ซ้ำรอบ 2 → เร่งแก้แรงขึ้น)" : ""} → ดัน Speed +${fmtHalf(spdAdd)}${!isUnsafe && !bo ? " + คลาย Wall" : ""} + Strength ${bo ? "+0.01" : (lv2 ? "+0.04 / Rate +2%" : "+0.02")}`
      });
    }

    if (has("wall_ride")) {
      const lv2 = isLv2("wall_ride");
      const bo = isBackoff("wall_ride");
      const targetRoad = bo ? 1.0 : (lv2 ? 2.5 : 1.5);
      adj.road = Math.min(3.5, Math.max(targetRoad, adj.road + (lv2 ? 1.0 : 1.5)));
      adj.wall = Math.min(2.5, Math.max(1.0, adj.wall + (lv2 ? 1.0 : 0.5)));
      if (!has("slow_drive") && !has("mid_corner_brake")) adj.speed = Math.min(adj.speed, hasLoop ? 0.5 : 0.0);
      adj.rate = adj.rate + (bo ? 1 : (lv2 ? 3 : 2));
      adj.strength = adj.strength + (bo ? 0.01 : (lv2 ? 0.03 : 0.02));
      adj.elites = 1;
      fieldNotes.push({
        type: lv2 ? "lv2" : "normal",
        text: `🧱 ไต่ขอบ/ไถกำแพง${lv2 ? " (ซ้ำรอบ 2 → อัด Stay on road แรงขึ้นเพื่อดัดนิสัย)" : ""} → ดัน Stay on the road เป็น ${fmtHalf(adj.road)} + Wall ${fmtHalf(adj.wall)} และเขย่า Rate/Str เล็กน้อย (พักถอย Penalty ชั่วคราว 1 รอบ)`
      });
    }

    if (has("hitting_wall")) {
      const lv2 = isLv2("hitting_wall");
      const bo = isBackoff("hitting_wall");
      const wallAdd = bo ? 0.5 : (lv2 ? 1.5 : 1.0);
      adj.wall = Math.min(3.0, Math.max(bo ? 1.5 : 2.0, adj.wall + wallAdd));
      if (hasPlat) adj.road = Math.min(3.5, Math.max(1.0, adj.road + (lv2 ? 1.0 : 0.5)));
      if (!has("slow_drive") && !has("mid_corner_brake")) adj.speed = hasLoop ? 0.5 : 0.0;
      if (lv2) {
        adj.smooth = Math.min(1.5, Math.max(0.5, adj.smooth + 0.5));
        adj.strength = Math.max(0.03, adj.strength - 0.02);
      }
      fieldNotes.push({
        type: lv2 ? "lv2" : "normal",
        text: `💥 พุ่งอัดกำแพง/เบรกไม่ทัน${lv2 ? " (ซ้ำรอบ 2 → อัด Wall เต็ม 3.0 + เพิ่ม Smooth)" : ""} → ดัน Wall เป็น ${fmtHalf(adj.wall)}${hasPlat ? ` + Stay on road ${fmtHalf(adj.road)}` : ""} และกด Speed = ${fmtHalf(adj.speed)} (ไม่บวก Progress เพิ่ม)`
      });
      if (ab) {
        const needSpd = !ab.speed && !isHintPatchDone({ speed: true });
        const needCrv = ab.curvePreview < 2 && !isHintPatchDone({ curvePreview: ab.curvePreview + 1 });
        const needFov = ab.fov < 120 && !isHintPatchDone({ fov: 125 });
        const hints = [needSpd ? "Speed = OFF" : null, needCrv ? `Curve Preview = ${ab.curvePreview}` : null, needFov ? `FOV = ${ab.fov}°` : null].filter(Boolean);
        if (hints.length > 0) {
          brainHints.push(`เช็กสมองจริง: ตอนนี้ ${hints.join(", ")} — ถ้าพุ่งอัดโค้งหักศอกทุก Gen แนะนำเปิดเพิ่ม/ถ่าง FOV ≥ 120°`);
        }
      }
    }

    if (has("stuck_cant_finish")) {
      const lv2 = isLv2("stuck_cant_finish");
      adj.progress = Math.min(3.5, Math.max(lv2 ? 2.0 : 1.5, adj.progress + (lv2 ? 1.5 : 1.0)));
      adj.finish = Math.min(6.0, Math.max(lv2 ? 4.0 : 3.0, adj.finish + (lv2 ? 2.0 : 1.0)));
      adj.speed = lv2 ? (hasLoop ? 1.0 : 0.0) : Math.min(adj.speed, hasLoop ? 1.5 : 0.5);
      adj.rate = adj.rate + (lv2 ? 5 : 3);
      adj.strength = adj.strength + (lv2 ? 0.06 : 0.04);
      adj.crossover = adj.crossover + (lv2 ? 10 : 5);
      adj.elites = 1;
      fieldNotes.push({
        type: lv2 ? "lv2" : "normal",
        text: `🚧 วิ่งไม่จบ${lv2 ? " (ซ้ำรอบ 2 → อัด Progress/Finish + เขย่า Rate +5%)" : ""} → ดัน Progress & Finish สูง + เร่ง Mutation หาทางทะลุโค้งก่อน`
      });
    }

    // Re-snap all adjusted sliders to exact game steps and safe bounds
    adj.progress  = snap(adj.progress, 0.5, 0, 10);
    adj.finish    = snap(adj.finish, 0.5, 0, 10);
    adj.lap       = snap(adj.lap, 0.5, 0, 10);
    adj.speed     = snap(adj.speed, 0.5, 0, 10);
    adj.survival  = snap(adj.survival, 0.5, 0, 10);
    adj.smooth    = snap(adj.smooth, 0.5, 0, 10);
    adj.center    = snap(adj.center, 0.5, 0, 10);
    adj.wall      = snap(adj.wall, 0.5, 0, 10);
    adj.road      = snap(adj.road, 0.5, 0, 10);
    adj.elites    = snap(adj.elites, 1, 1, Math.max(1, Math.floor(effectivePop / 5)));
    adj.rate      = snap(adj.rate, 1, tier.minRate, Math.min(40, tier.maxRate + 5));
    adj.strength  = snap(adj.strength, 0.01, 0.02, 0.30);
    adj.crossover = snap(adj.crossover, 5, 0, 30);
  }

  const dOf = (a, b) => Number((a - b).toFixed(4));

  const rewards = [
    { name: "Progress",     val: adj.progress, delta: dOf(adj.progress, base.progress) },
    { name: "Finish bonus", val: adj.finish,   delta: dOf(adj.finish, base.finish) },
    { name: "Lap time",     val: adj.lap,      delta: dOf(adj.lap, base.lap) },
    { name: "Speed",        val: adj.speed,    delta: dOf(adj.speed, base.speed) },
    { name: "Survival",     val: adj.survival, delta: dOf(adj.survival, base.survival) }
  ];

  const penalties = [
    { name: "Smooth steering",  val: adj.smooth, delta: dOf(adj.smooth, base.smooth) },
    { name: "Stay centered",    val: adj.center, delta: dOf(adj.center, base.center) },
    { name: "Wall penalty",     val: adj.wall,   delta: dOf(adj.wall, base.wall) },
    { name: "Stay on the road", val: adj.road,   delta: dOf(adj.road, base.road) }
  ];

  return {
    phaseKey, phase, badgeClass, alertClass, note,
    kScale, targetFlips, rawRate, rawStrength,
    elites: adj.elites, rate: adj.rate, strength: adj.strength, crossover: adj.crossover,
    evoDeltas: {
      elites: dOf(adj.elites, base.elites),
      rate: dOf(adj.rate, base.rate),
      strength: dOf(adj.strength, base.strength),
      crossover: dOf(adj.crossover, base.crossover)
    },
    rewards, penalties,
    activeObs, fieldNotes, brainHints, optApplied
  };
}

function computeRecommendation(opts) {
  const o = opts || {};
  const track = getActiveTrackFromGrid();
  const wRaw = Math.max(0, parseFloat(document.getElementById("weightsInput").value) || 0);
  const popRaw = Math.max(0, parseFloat(document.getElementById("popInput").value) || 0);
  const inputGen = Math.max(0, Math.floor(parseFloat(document.getElementById("genInput").value) || 0));
  const rawTimeTxt = (document.getElementById("timeInput").value || "").trim();
  const inputTimeSec = (runStatus === "dnf") ? 0 : parseTime(rawTimeTxt);
  const fastestCustom = parseTime(document.getElementById("targetInput").value);

  const allModelLogs = loadLogsForId(track.id)
    .filter(l => (l.model || "Virgil") === currentModel)
    .sort((a, b) => a.gen - b.gen);
  const lastLog = allModelLogs.length > 0 ? allModelLogs[allModelLogs.length - 1] : null;
  const isCoachActive = trainingStarted || allModelLogs.length > 0;
  const obsInfo = getEffectiveObsInfo();

  // Determine whether we are:
  //  (a) Pre-start / Gen 0 initial setup
  //  (b) Waiting for user to return at coachTargetGen (show active instructions from last log!)
  //  (c) Evaluating user's freshly typed result / DNF / symptom (or committing via logRun)
  const hasPendingInput = (runStatus === "dnf") || (inputTimeSec > 0) || (obsInfo.all.length > 0);
  const isPreStart = !!o.forceGen0 || (!isCoachActive && !o.forceEvalInput);
  const isWaitingMode = !o.forceEvalInput && !isPreStart && waitingForCheckpoint && !hasPendingInput;
  const isLivePreview = !o.forceEvalInput && !isPreStart && !isWaitingMode && hasPendingInput;

  let evalGen = inputGen;
  let evalTimeSec = inputTimeSec;
  let effectiveObsTags = obsInfo.all;
  let usingLoggedCarryover = false;

  if (isPreStart) {
    evalGen = 0;
    evalTimeSec = 0;
    effectiveObsTags = [];
  } else if (isWaitingMode) {
    if (lastLog) {
      evalGen = Number(lastLog.gen) || 0;
      evalTimeSec = (lastLog.dnf || !lastLog.time || lastLog.time <= 0) ? 0 : Number(lastLog.time);
      const fixMatchesLast = !!(lastLoggedFix && lastLoggedFix.trackId === track.id && lastLoggedFix.model === currentModel && lastLoggedFix.gen === evalGen);
      if (fixMatchesLast) {
        if (!lastLoggedFix.dismissed && Array.isArray(lastLoggedFix.tags) && lastLoggedFix.tags.length > 0) {
          effectiveObsTags = lastLoggedFix.tags;
          usingLoggedCarryover = true;
        } else {
          effectiveObsTags = [];
        }
      } else if (Array.isArray(lastLog.tags) && lastLog.tags.length > 0) {
        // Release 3.4.1: Auto-recover carryover tags from lastLog so Waiting Mode ALWAYS matches lastAppliedParams!
        const recoveredTags = Array.from(new Set(lastLog.tags.map(normalizeObsTagId).filter(Boolean)));
        if (recoveredTags.length > 0) {
          effectiveObsTags = recoveredTags;
          usingLoggedCarryover = true;
        } else {
          effectiveObsTags = [];
        }
      } else {
        effectiveObsTags = [];
      }
    } else {
      // Started at Gen 0 and waiting for first checkpoint (e.g. Gen 10)
      evalGen = 0;
      evalTimeSec = 0;
      effectiveObsTags = [];
    }
  }

  // Auto-calculate Stagnant Gens from Run Log history
  const stagInfo = computeAutoStagnantInfo(track.id, currentModel, evalGen, evalTimeSec);
  const stagEl = document.getElementById("stagInput");
  let stag = Math.max(0, Math.floor(parseFloat(stagEl ? stagEl.value : "0") || 0));
  if (autoStagEnabled) {
    stag = stagInfo.autoStag;
    if (stagEl && document.activeElement !== stagEl) {
      stagEl.value = String(stag);
    }
  }

  // Priority: Gold from user input -> else if fastest target set, ~3% above fastest -> else physics estGold
  const refGold = track.isUserGold
    ? track.gold
    : (fastestCustom > 0 ? Number((fastestCustom * 1.03).toFixed(2)) : track.gold);
  const targetSec = fastestCustom > 0 ? fastestCustom : track.wr;

  const actualBrain = getEffectiveActualBrain(track, currentModel);
  const defaultW = actualBrain.weights || (currentModel === "Dante" ? 512 : track.defaultW);
  const effectiveW = wRaw > 0 ? wRaw : defaultW;
  const effectivePop = popRaw > 0 ? popRaw : getUserLevelPop();
  const sqrtW = Math.sqrt(effectiveW);
  // (1 + lambda)-ES scaling: with Elites >= 1, larger Pop supports slightly wider parallel exploration; smaller Pop stays tighter
  const popFactor = Math.max(0.88, Math.min(1.18, Math.pow(effectivePop / 40, 0.16)));
  const tier = getBrainTier(effectiveW, currentModel);
  const isSlipTrack = track.isSlip;

  const gapGoldPct = evalTimeSec > 0 ? (evalTimeSec - refGold) / refGold : null;
  const gapTargetPct = evalTimeSec > 0 ? Math.max(0, (evalTimeSec - targetSec) / targetSec) : null;
  const medalStatus = getMedalStatus(track, evalTimeSec);
  const p1EndGen = track.tuneMods ? track.tuneMods.p1EndGen : 25;

  // Closed-Loop Feedback Engine & Dante Multi-Track Anti-Forgetting Guard
  const danteGuard = currentModel === "Dante" ? getDanteGuardForTrack(track.id) : null;
  const feedback = evaluateClosedLoopFeedback({
    track, model: currentModel, gen: evalGen, timeSec: evalTimeSec, stag, stagInfo,
    effectiveW, effectivePop, gapGoldPct, gapTargetPct, targetSec,
    activeObs: effectiveObsTags, actualBrain
  });

  let autoPhaseKey = "p1";
  let momentumHeldP1 = false;
  const isDnfEval = (evalGen > 0 && evalTimeSec <= 0);
  if (evalGen === 0 && evalTimeSec === 0 && effectiveObsTags.length === 0) {
    // If Dante is returning to rehearse a track it already conquered, start gently in Phase 2 instead of harsh P1!
    autoPhaseKey = (danteGuard && danteGuard.isRehearsal) ? "p2" : "p1";
  }
  else if (effectiveObsTags.includes("stuck_cant_finish") || (isDnfEval && feedback.neverFinishedYet)) autoPhaseKey = "p1";
  else if ((stag >= 20 || feedback.isMicroCreep) && !feedback.shockExhausted && !feedback.isFixRegression && !feedback.shockCooldownActive && (evalTimeSec > 0 || (stagInfo && stagInfo.bestTime))) autoPhaseKey = "shock";
  else if (((((feedback.isFixRegression || feedback.justExitedShock) && stagInfo && stagInfo.bestTime > 0) ? (Math.min(evalTimeSec, stagInfo.bestTime) - refGold) / refGold : gapGoldPct) !== null) && ((((feedback.isFixRegression || feedback.justExitedShock) && stagInfo && stagInfo.bestTime > 0) ? (Math.min(evalTimeSec, stagInfo.bestTime) - refGold) / refGold : gapGoldPct) <= 0.005)) autoPhaseKey = "p3";
  else if (gapGoldPct !== null && gapGoldPct <= 0.06) autoPhaseKey = "p2";
  else if (evalGen >= p1EndGen) {
    if (feedback.holdPhase1ForMomentum) {
      autoPhaseKey = "p1";
      momentumHeldP1 = true;
    } else {
      autoPhaseKey = "p2";
    }
  } else {
    autoPhaseKey = "p1";
  }

  const activePhaseKey = phaseOverride === "auto" ? autoPhaseKey : phaseOverride;
  const onlineOpt = computeOnlineSliderOptimizer({
    track, model: currentModel, allModelLogs,
    effectiveW, effectivePop, phaseKey: activePhaseKey,
    evalGen, evalTimeSec, stag, refGold, targetSec,
    includeEvalPoint: !!(isLivePreview || o.forceEvalInput),
    evalTags: effectiveObsTags
  });
  const ctx = {
    track, wRaw, effectiveW, popRaw, effectivePop,
    gen: evalGen, evalGen, inputGen,
    timeSec: evalTimeSec, inputTimeSec,
    stag, stagInfo, p1EndGen,
    fastestCustom, targetSec, refGold, sqrtW, popFactor, tier, isSlipTrack,
    gapGoldPct, gapTargetPct, medalStatus,
    obsTags: effectiveObsTags, obsInfo, usingLoggedCarryover,
    actualBrain, feedback, momentumHeldP1, danteGuard, onlineOpt,
    isCoachActive, isPreStart, isWaitingMode, isLivePreview, lastLog, allModelLogs
  };

  const res = calcForPhase(ctx, activePhaseKey);
  if (isDnfEval && feedback.neverFinishedYet && activePhaseKey === "p1") {
    res.note = `🚧 ยังวิ่งไม่จบ (DNF @ Gen ${evalGen}) → คง Phase 1 เพื่อหาทางเข้าเส้นชัยให้ได้ก่อน`;
  } else if (feedback.shockExhausted && phaseOverride === "auto") {
    const reasonTxt = (feedback.isMicroCreep && stag < 20)
      ? `คืบช้า -${feedback.creepRatePer10Gen.toFixed(3)}s/10G มา ${feedback.creepGens} Gen`
      : `ค้าง ${stag} Gen`;
    res.note = feedback.earlyStopShock1
      ? `⚡ Early-Stop (Hyperband): ผ่าน Shock 1 แล้วยังไม่แซงแชมป์คลัง (${fmtTime(feedback.bestArchivePb)}) → ตัดจบไม่ต้องเผา Gen รอ Shock 2 — กดเก็บเข้าคลังและลองตัวเต็งถัดไปใน Lab ได้เลย!`
      : `🛑 ครบโควตา Mini Shock 2 รอบแล้ว (${reasonTxt}) → หยุดเขย่าและดึงกลับ ${activePhaseKey === "p3" ? "Phase 3" : "Phase 2"} แล้ว (ดูสเปกถัดไปใน Bayesian Lab)`;
  } else if (activePhaseKey === "shock" && feedback.isMicroCreep && stag < 20) {
    res.note = `🐌 ตรวจพบอาการ Micro-creep (คืบแค่ -${feedback.creepDrop.toFixed(2)}s ใน ${feedback.creepGens} Gen • -${feedback.creepRatePer10Gen.toFixed(3)}s/10G) → สับเข้า Mini Shock${feedback.shockLevel >= 2 ? " Lv.2" : ""} อัตโนมัติเพื่อเขย่าหาไลน์ใหม่`;
  } else if (feedback.isFixRegression && phaseOverride === "auto") {
    res.note = `⚖️ เวลาช้าลง +${feedback.fixRegressionDelta.toFixed(2)}s หลังแก้อาการรอบก่อน → ถอย Penalty กลับสูตรฐานแล้ว ปล่อยรันต่อ 1 ช่วงให้รถดึง PB กลับมา`;
  } else if (feedback.postShockBreakout && phaseOverride === "auto") {
    res.note = `🔥 หลุดหลุมจาก Mini Shock แล้ว! ดึงกลับ ${activePhaseKey === "p3" ? "Phase 3" : "Phase 2"} เพื่อขัดไลน์ใหม่ต่อ (เข้าช่วงพักคูลดาวน์ไม่เขย่าซ้ำติดกัน)`;
  } else if (feedback.postShockSettle && phaseOverride === "auto") {
    res.note = `✨ เพิ่งออกจาก Mini Shock → ดึงกลับ ${activePhaseKey === "p3" ? "Phase 3" : "Phase 2"} แล้ว ปล่อยรัน 1 ช่วงให้ไลน์นิ่งและดึงเวลา PB คืนมาก่อนค่อยประเมินต่อ`;
  } else if (momentumHeldP1 && activePhaseKey === "p1") {
    res.note = `🚀 เวลายังไหลลงแรง (-${feedback.dropPer10Gen.toFixed(2)}s / 10 Gen) → ชะลอ Phase 2 ไว้ก่อน ปล่อยรัน Phase 1 ต่อ`;
  }
  const p3Preview = calcForPhase({ ...ctx, ignoreObs: true }, "p3");

  // Compute suggested next schedule for this state
  const coachSched = (evalGen === 0 && !lastLog)
    ? computeCoachFirstSchedule(effectiveW, currentModel)
    : computeCoachNextSchedule({
        lastGen: evalGen,
        phaseKey: activePhaseKey,
        isDnf: isDnfEval,
        stag,
        effectiveW,
        model: currentModel,
        p1EndGen
      });

  const expFlips = ((res.rate / 100) * effectiveW).toFixed(2);
  const gapGoldStr = gapGoldPct !== null ? `${gapGoldPct >= 0 ? "+" : ""}${(gapGoldPct * 100).toFixed(2)}%` : "-";
  const gapTargetSecStr = evalTimeSec > 0 ? `${(evalTimeSec - targetSec) >= 0 ? "+" : ""}${(evalTimeSec - targetSec).toFixed(2)}s` : "-";
  const physLine = track.phys
    ? `Physics 1D: Top ${track.phys.maxVKmh} km/h (${track.phys.maxV} m/s) | Min Corner ${track.phys.minCornerVKmh} km/h | Brake ${track.phys.brakeZones} (${track.phys.maxBrakeDist}m) | LatLoad ${Math.round((track.phys.maxLatRatio || 0) * 100)}% | CornerSpread Δ${track.phys.cornerSpeedSpreadKmh || 0} km/h\n`
    : "";
  const dgNote = danteGuard
    ? ` | Dante Guard Lv.${danteGuard.level} (จำสนามอื่น ${danteGuard.otherMastered} สนาม${danteGuard.isRehearsal ? ", Rehearsal" : ""})`
    : "";
  const creepMath = feedback.isMicroCreep ? ` | 🐌 MicroCreep (${feedback.creepGens}G, -${feedback.creepRatePer10Gen.toFixed(3)}s/10G < ${feedback.minCreepRate.toFixed(3)})` : "";
  const fbLine = `Feedback Loop: Velocity ${feedback.dropPer10Gen >= 0 ? "-" : "+"}${Math.abs(feedback.dropPer10Gen).toFixed(2)}s/10Gen | Shock ${feedback.totalShocksInRun}/${feedback.maxTotalShocks} (Plateau ${feedback.shockCyclesSincePB})${feedback.shockExhausted ? " [STOP]" : (feedback.shockCooldownActive ? " [COOLDOWN]" : "")}${creepMath} | Next Coach Gen: ${coachSched.targetGen} (${coachSched.reason})${dgNote}\n`;
  const obsLine = effectiveObsTags.length > 0
    ? `On-Site Fix: ${effectiveObsTags.map(id => (OBSERVATIONS.find(o => o.id === id) || {}).short || id).join(", ")}${obsCommentText.trim() ? ` ("${obsCommentText.trim()}")` : ""}\n`
    : "";
  const goldSourceLbl = track.isUserGold ? "Gold จริง" : (fastestCustom > 0 ? "คำนวณจากเป้าเร็วสุด" : "est. จากกริด");
  const targetSourceLbl = fastestCustom > 0 ? "เป้าที่กรอก" : (refGold < 10 ? "est. 98% Gold" : (refGold < 20 ? "est. 97% Gold" : "est. 96% Gold"));
  const mathText =
    `Console: ${APP_VERSION} | Track: ${track.name} [${track.archetype.label}] (${track.mode} • ${track.dist} [จริง ${track.exactDist.toFixed(1)}m])\n` +
    physLine +
    fbLine +
    obsLine +
    `Model: ${currentModel} | Tier: ${tier.label} | Mode: ${phaseOverride === "auto" ? "Auto" : "Manual (" + phaseOverride.toUpperCase() + ")"} | W: ${effectiveW} (√W=${sqrtW.toFixed(2)}) | Pop: ${effectivePop} | Stagnant: ${stag}${autoStagEnabled ? " (Auto)" : " (Manual)"}\n` +
    `Phase k = ${res.kScale.toFixed(2)} → Target flips = ${res.targetFlips.toFixed(2)} เส้น/คัน → Raw Rate = ${res.rawRate.toFixed(2)}% → Final Rate: ${res.rate}% (~${expFlips}w/คัน)\n` +
    `Strength: ${res.strength.toFixed(2)} | Crossover: ${res.crossover}% | Elites: ${res.elites}` +
    (onlineOpt && onlineOpt.enabled ? ` | 🧬 OnlineOpt: ${onlineOpt.shortSummary}\n` : `\n`) +
    `Gold: ${fmtTime(refGold)} (${goldSourceLbl}, Gap ${gapGoldStr}) | ⚡ เป้าเร็วสุด: ${fmtTime(targetSec)} (${targetSourceLbl}, ส่วนต่าง ${gapTargetSecStr})`;

  return { ...ctx, ...res, p3Preview, autoPhaseKey, coachSched, mathText };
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
    const dSenses = [
      dRec.speed ? "Speed ON" : null,
      dRec.steering ? "Steering ON" : null,
      dRec.slip ? "Slip ON" : null,
      dRec.trackPos ? "Track pos ON" : null
    ].filter(Boolean);
    brainSpecHtml = `
      <div class="spec-list">
        <div><strong>Rays / FOV / Range:</strong> <span>${dRec.rays} เส้น • FOV ${dRec.fov}° • Range ${fmtRangeStuds(dRec.range)}</span></div>
        <div><strong>Extra Senses:</strong> <span>${dSenses.length ? dSenses.join(", ") : "OFF หมด"} • Curve preview = ${dRec.curvePreview}</span></div>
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

function getLogKeyForId(trackId) { return LOG_KEY_PREFIX + (trackId || "draft"); }
function loadLogsForId(trackId) {
  try { return JSON.parse(safeGetStorage(getLogKeyForId(trackId)) || "[]"); } catch { return []; }
}
function saveLogsForId(trackId, logs) {
  safeSetStorage(getLogKeyForId(trackId), JSON.stringify(logs));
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
function collectEmpiricalPairsFromTrials(trialsList, effectiveW, phaseKey, weightMult) {
  let count = 0;
  let empStrSum = 0, empKSum = 0, empCrossSum = 0, empW = 0, empCrossW = 0;
  const logWNow = Math.log2(Math.max(4, effectiveW));
  for (const tr of (trialsList || [])) {
    if (!Array.isArray(tr.points) || tr.points.length < 2) continue;
    const trW = (tr.brain && tr.brain.weights) || effectiveW;
    const wSim = Math.exp(-0.5 * Math.pow((Math.log2(Math.max(4, trW)) - logWNow) / 0.85, 2));
    for (let i = 1; i < tr.points.length; i++) {
      const p0 = tr.points[i - 1], p1 = tr.points[i];
      const dg = p1.g - p0.g;
      if (dg <= 0 || dg > 40 || !p0.t || !p1.t || p0.d || p1.d) continue;
      if (p0.p && phaseKey && p0.p !== phaseKey) continue;
      const dt = p0.t - p1.t;
      if (dt >= 0.01 && p0.s > 0 && p0.r > 0) {
        const gainWt = Math.min(2.0, (dt / dg) * 25) * wSim * weightMult;
        empStrSum += p0.s * gainWt;
        const expFlips = (p0.r / 100) * trW;
        const impliedK = expFlips / Math.sqrt(Math.max(4, trW));
        empKSum += impliedK * gainWt;
        empW += gainWt;
        if (typeof p0.c === "number" && p0.c >= 0) {
          empCrossSum += p0.c * gainWt;
          empCrossW += gainWt;
        }
        count++;
      }
    }
  }
  return { count, empStrSum, empKSum, empCrossSum, empW, empCrossW };
}

function computeOnlineSliderOptimizer(params) {
  const { track, model, allModelLogs, effectiveW, phaseKey, stag, refGold, targetSec, evalGen, evalTimeSec, includeEvalPoint, evalTags } = params;
  if (!onlineOptEnabled) {
    return { enabled: false, active: false, multK: 1, multS: 1, deltaCross: 0, confidence: 0, transitionsCount: 0, archivePairs: 0, crossTrackPairs: 0, reason: "ปิดอยู่", shortSummary: "OFF" };
  }

  // 1. Collect consecutive transitions from ACTIVE run (only same-brain rows within ±15% weights!)
  // Release 3.2: Include live-preview / committing point & exclude overwritten future/duplicate gen so Preview == Post-Commit 100%!
  const baseFiltered = (allModelLogs || [])
    .filter(l => !l.weights || Math.abs(l.weights - effectiveW) <= Math.max(6, effectiveW * 0.15))
    .filter(l => !includeEvalPoint || !(evalGen > 0) || l.gen < evalGen)
    .sort((a, b) => a.gen - b.gen);
  const cleanLogs = [...baseFiltered];
  if (includeEvalPoint && evalGen > 0) {
    cleanLogs.push({
      gen: evalGen,
      time: evalTimeSec > 0 ? evalTimeSec : 0,
      dnf: !(evalTimeSec > 0),
      weights: effectiveW,
      tags: Array.isArray(evalTags) ? evalTags : [],
      recParams: null,
      prevParams: null
    });
  }

  const transitions = [];
  for (let i = 1; i < cleanLogs.length; i++) {
    const prev = cleanLogs[i - 1];
    const curr = cleanLogs[i];
    const dg = curr.gen - prev.gen;
    if (dg <= 0 || dg > 40) continue;
    const prevOk = prev.time > 0 && !prev.dnf;
    const currOk = curr.time > 0 && !curr.dnf;
    if (!prevOk && !currOk) {
      transitions.push({ dg, dt: 0, v10: 0, success: false, strong: false, regressed: false, r: prev.recParams ? prev.recParams.rate : null, s: prev.recParams ? prev.recParams.strength : null });
      continue;
    }
    if (!prevOk && currOk) {
      transitions.push({ dg, dt: 0.5, v10: 0.5, success: true, strong: true, regressed: false, r: prev.recParams ? prev.recParams.rate : null, s: prev.recParams ? prev.recParams.strength : null });
      continue;
    }
    if (prevOk && !currOk) {
      transitions.push({ dg, dt: -0.25, v10: -0.25, success: false, strong: false, regressed: true, r: prev.recParams ? prev.recParams.rate : null, s: prev.recParams ? prev.recParams.strength : null });
      continue;
    }
    const dt = prev.time - curr.time; // positive = faster!
    const v10 = (dt / dg) * 10;
    const gapRem = Math.max(0.03, prev.time - (targetSec || refGold * 0.98));
    const expV10 = Math.max(0.010, Math.min(0.15, gapRem * 0.22));
    const regThresh = calcRegressionThreshold(refGold || 10.0);
    const prevNorm = Array.isArray(prev.tags) ? prev.tags.map(normalizeObsTagId).filter(Boolean) : [];
    const prevWasPenaltyFix = prevNorm.some(t => t === "wobbly" || t === "bad_line" || t === "hitting_wall")
      || !!(prev.recParams && prev.prevParams && (
        (prev.recParams.smooth > prev.prevParams.smooth + 0.1) ||
        (prev.recParams.road > prev.prevParams.road + 0.1) ||
        (prev.recParams.wall > prev.prevParams.wall + 0.1)
      ));
    const isSlower = dt <= -regThresh;
    transitions.push({
      dg, dt, v10,
      success: dt >= 0.005,
      strong: v10 >= expV10,
      regressed: isSlower && !prevWasPenaltyFix,
      fitnessShift: isSlower && prevWasPenaltyFix,
      r: prev.recParams ? prev.recParams.rate : null,
      s: prev.recParams ? prev.recParams.strength : null
    });
  }

  // 2. Same-track empirical memory from Archived Trials
  const sameTrials = loadTrialsForId(track.id).filter(t => (t.model || "Virgil") === model);
  const sameEmp = collectEmpiricalPairsFromTrials(sameTrials, effectiveW, phaseKey, 1.0);

  // 3. Cross-track Archetype Warm-Start Prior (Level 3 Calibrator when same-track data is sparse)
  let crossEmp = { count: 0, empStrSum: 0, empKSum: 0, empCrossSum: 0, empW: 0, empCrossW: 0 };
  const curArchId = track.archetype && track.archetype.id;
  if (curArchId && curArchId !== "none" && sameEmp.count < 4) {
    const savedTracks = loadSavedTracks();
    const otherTrials = [];
    for (const st of savedTracks) {
      if (st.id === track.id) continue;
      const stArchLbl = st.summary && st.summary.archetypeLabel;
      if (stArchLbl && track.archetype && stArchLbl === track.archetype.label) {
        const trs = loadTrialsForId(st.id).filter(t => (t.model || "Virgil") === model);
        otherTrials.push(...trs);
      }
    }
    if (otherTrials.length > 0) {
      crossEmp = collectEmpiricalPairsFromTrials(otherTrials, effectiveW, phaseKey, 0.45);
    }
  }

  const archivePairs = sameEmp.count;
  const crossTrackPairs = crossEmp.count;
  const totalEmpPairs = archivePairs + crossTrackPairs;

  if (transitions.length < 2 && !(transitions.length >= 1 && (archivePairs >= 2 || crossTrackPairs >= 3)) && archivePairs < 3 && crossTrackPairs < 4) {
    return {
      enabled: true, active: false, multK: 1, multS: 1, deltaCross: 0, confidence: 0,
      transitionsCount: transitions.length, archivePairs, crossTrackPairs,
      reason: `รอข้อมูลเพิ่ม (${transitions.length}/2 ช่วง) — ใช้สูตรฐาน Release 1.3`,
      shortSummary: `Warmup (${transitions.length}/2)`
    };
  }

  // 4. Independent 1/5th Success Rule over recent 4 transitions (exponentially weighted)
  let multK = 1.0;
  let multS = 1.0;
  let deltaCross = 0;
  let sr = 0;
  let strongSr = 0;
  const reasonParts = [];

  if (transitions.length >= 1) {
    const recent = transitions.slice(-4);
    let wSum = 0, sSum = 0, stSum = 0, regSum = 0;
    recent.forEach((tr, idx) => {
      const wt = tr.fitnessShift ? (Math.pow(1.45, idx) * 0.25) : Math.pow(1.45, idx);
      wSum += wt;
      if (tr.success) sSum += wt;
      if (tr.strong) stSum += wt;
      if (tr.regressed) regSum += wt;
    });
    sr = wSum > 0 ? (sSum / wSum) : 0;
    strongSr = wSum > 0 ? (stSum / wSum) : 0;
    const regRate = wSum > 0 ? (regSum / wSum) : 0;
    const lastTr = recent[recent.length - 1];

    if (lastTr.fitnessShift) {
      // Slowdown immediately after applying a handling/line penalty -> Fitness shifted, NOT over-mutation!
      multK = 1.0;
      multS = 1.0;
      reasonParts.push(`เวลาถอยหลังใส่ Penalty รอบก่อน → คง Rate/Str (ถอย Penalty กลับสูตรฐาน)`);
    } else if (regRate >= 0.35 && lastTr.regressed) {
      // Over-mutating / breaking genomes -> cut Rate harder than Strength
      multK = 0.86;
      multS = 0.92;
      reasonParts.push(`พบอาการเวลาถอย/DNF → ลด Rate -14% กันสมองแตก`);
    } else if (sr >= 0.65 && strongSr >= 0.45 && lastTr.success) {
      // Riding a strong downward slope -> modestly widen step-size (1/5th rule)
      multS = 1.12;
      multK = 1.08;
      reasonParts.push(`Success ${Math.round(sr * 100)}% (ไหลแรง → เร่งก้าว +12%)`);
    } else if (sr < 0.25 && !lastTr.success && stag >= 8) {
      if (phaseKey === "p3") {
        // Close to WR & stalling -> shrink Strength faster than Rate for surgical polish
        multS = 0.82;
        multK = 0.92;
        reasonParts.push(`Success ${Math.round(sr * 100)}% ในโซน WR → บีบ Strength ละเอียดขึ้น`);
      } else {
        // Still exploring / Phase 1-2 & flat -> widen Rate first to jump local basins
        multK = 1.16;
        multS = 1.12;
        reasonParts.push(`Success ${Math.round(sr * 100)}% ใน P1/P2 → ขยาย Rate +16% หาไลน์ใหม่`);
      }
    } else {
      reasonParts.push(`Success ${Math.round(sr * 100)}% (จังหวะกำลังดี)`);
    }
  }

  // 5. Blend Empirical Rate, Strength & Crossover Memory (Same-Track + Cross-Track Archetype Prior)
  const totalEmpW = sameEmp.empW + crossEmp.empW;
  if (totalEmpPairs >= 3 && totalEmpW > 0) {
    const empAvgS = (sameEmp.empStrSum + crossEmp.empStrSum) / totalEmpW;
    const empAvgK = (sameEmp.empKSum + crossEmp.empKSum) / totalEmpW;
    const refS = phaseKey === "p3" ? 0.035 : (phaseKey === "p2" ? 0.08 : 0.16);
    const refK = phaseKey === "p3" ? 0.30 : (phaseKey === "p2" ? 0.58 : 0.92);

    const maxPull = archivePairs >= 3 ? 0.22 : 0.10; // tight ±10% cap if only cross-track prior
    const ratioS = Math.max(1 - maxPull, Math.min(1 + maxPull, empAvgS / refS));
    const ratioK = Math.max(1 - maxPull, Math.min(1 + maxPull, empAvgK / refK));
    const blend = archivePairs >= 3 ? Math.min(0.34, archivePairs / 14) : Math.min(0.24, crossTrackPairs / 18);

    multS = multS * (1 - blend) + (multS * ratioS) * blend;
    multK = multK * (1 - blend) + (multK * ratioK) * blend;

    const totalCrossW = sameEmp.empCrossW + crossEmp.empCrossW;
    if (archivePairs >= 4 && totalCrossW > 0 && (phaseKey === "p2" || phaseKey === "p3")) {
      const empAvgC = (sameEmp.empCrossSum + crossEmp.empCrossSum) / totalCrossW;
      const refC = phaseKey === "p3" ? 0 : 5;
      if (empAvgC - refC >= 3.5) deltaCross = 5;
      else if (refC - empAvgC >= 3.5) deltaCross = -5;
    }

    if (archivePairs >= 3) reasonParts.push(`สถิติเก่าสนามนี้ ${archivePairs} ช่วง`);
    else if (crossTrackPairs >= 4) reasonParts.push(`Cross-Track Prior ${crossTrackPairs} ช่วง`);
  }

  // Strict Trust-Region Bounds around Release 1.3 Prior
  multK = Math.max(0.75, Math.min(1.28, Number(multK.toFixed(3))));
  multS = Math.max(0.75, Math.min(1.28, Number(multS.toFixed(3))));
  const confidence = Math.min(0.95, (transitions.length * 0.22) + (Math.min(6, archivePairs) * 0.06) + (Math.min(4, crossTrackPairs) * 0.03));
  const isMeaningful = Math.abs(multK - 1) > 0.02 || Math.abs(multS - 1) > 0.02 || deltaCross !== 0;

  return {
    enabled: true,
    active: true,
    multK,
    multS,
    deltaCross,
    confidence: Number(confidence.toFixed(2)),
    transitionsCount: transitions.length,
    archivePairs,
    crossTrackPairs,
    successRate: Math.round(sr * 100),
    reason: reasonParts.join(" • ") || "สมดุลตามฐาน",
    shortSummary: isMeaningful
      ? `Rate ×${multK.toFixed(2)} | Str ×${multS.toFixed(2)}${deltaCross ? ` | Cross ${deltaCross > 0 ? "+" : ""}${deltaCross}%` : ""} (SR ${Math.round(sr * 100)}%, ${transitions.length}G+${archivePairs}Arc${crossTrackPairs ? "+" + crossTrackPairs + "XTrk" : ""})`
      : `Hold ×1.00 (SR ${Math.round(sr * 100)}%, ${transitions.length}G+${archivePairs}Arc)`
  };
}
