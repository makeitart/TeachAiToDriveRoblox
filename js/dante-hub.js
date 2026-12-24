// =========================================================================
// js/dante-hub.js — Multi-Track Portfolio Analyzer & Dante Hub View
// Dante & Virgil AI Tuning Console (Release 3.5.4)
// =========================================================================


// =========================================================================
// 5. AI TUNING CONSOLE (DIRECTLY DRIVEN BY 16x16 GRID TRACK)
// =========================================================================
let hubFilterMode = "all";

function summarizeModelLogsForTrack(trackId, model, refGold, targetSec) {
  const logs = loadLogsForId(trackId)
    .filter(l => (l.model || "Virgil") === model)
    .sort((a, b) => a.gen - b.gen);
  if (logs.length === 0) {
    return { count: 0, maxGen: 0, pb: null, pbGen: null, latestTime: null, latestGen: null, latestDnf: false, finishedCount: 0, passedGold: false, passedTarget: false, regressed: false, regressDelta: 0 };
  }
  const timed = logs.filter(l => l.time > 0 && !l.dnf);
  let pb = null, pbGen = null;
  for (const l of timed) {
    if (pb === null || l.time < pb) {
      pb = l.time;
      pbGen = l.gen;
    }
  }
  const last = logs[logs.length - 1];
  const latestDnf = !!(last.dnf || !last.time || last.time <= 0);
  const latestTime = latestDnf ? null : Number(last.time);
  const passedGold = pb !== null && refGold > 0 && pb <= refGold + 0.005;
  const passedTarget = pb !== null && targetSec > 0 && pb <= targetSec + 0.005;
  let regressed = false;
  let regressDelta = 0;
  if (pb !== null) {
    if (latestDnf && last.gen > pbGen) {
      regressed = true;
      regressDelta = 99;
    } else if (latestTime !== null && latestTime > pb + 0.08) {
      regressed = true;
      regressDelta = Number((latestTime - pb).toFixed(2));
    }
  }
  return {
    count: logs.length,
    maxGen: Number(last.gen) || 0,
    pb,
    pbGen,
    latestTime,
    latestGen: Number(last.gen) || 0,
    latestDnf,
    finishedCount: timed.length,
    passedGold,
    passedTarget,
    regressed,
    regressDelta
  };
}

function evaluateVirgilVsDante(analysis) {
  if (!analysis || !analysis.valid) {
    return { verdict: "balanced", label: "— ยังไม่สมบูรณ์", reason: "ต้องวางจุด Start เพื่อวิเคราะห์" };
  }
  const b = analysis.brain;
  const g = analysis.geo || {};
  let dScore = 0;
  let vScore = 0;

  // Dante advantages (high complexity, multi-skill, multi-surface, heavy brain already needed)
  if (b.complexity >= 8) dScore += 3;
  else if (b.complexity >= 5) dScore += 1;
  if (g.hasIce || g.hasDirt) dScore += 2;
  if ((g.surfaceTransitions || 0) >= 3) dScore += 2;
  if ((g.hairpinCount || 0) > 0 || (g.platformCount || 0) > 0 || (g.loopCount || 0) > 0 || g.hasJumpIntoCorner) dScore += 2;
  if (g.hasBothDirs && g.needBraking) dScore += 2;
  if (b.estWeights >= 80) dScore += 2;

  // Virgil advantages (pure speed/flow, tiny Direct brain, single direction, short WR sprint)
  if (g.isPureStraight) vScore += 4;
  if (!g.needBraking && !g.hasIce && !g.hasDirt && !(g.platformCount > 0)) vScore += 3;
  if (b.estWeights <= 24) vScore += 3;
  else if (b.estWeights <= 48) vScore += 1;
  if (!g.hasBothDirs && (g.totalCorners || 0) > 0) vScore += 2;
  if (analysis.totalDistExact < 400 && b.complexity <= 6 && !g.hasBothDirs) vScore += 2;

  const diff = dScore - vScore;
  if (diff >= 2) {
    const perks = [];
    if (g.hasIce || g.hasDirt) perks.push("พื้นลื่น/ดริฟต์");
    if ((g.hairpinCount || 0) > 0 || g.hasHardBraking) perks.push("เบรกหนัก/หักศอก");
    if ((g.platformCount || 0) > 0) perks.push("แพลตฟอร์มไร้กำแพง");
    if ((g.loopCount || 0) > 0) perks.push("ทางม้วน/Combo");
    if ((g.surfaceTransitions || 0) >= 3) perks.push("เปลี่ยนพื้นหลายจุด");
    if (perks.length === 0) perks.push(`ซับซ้อนสูง (Complexity ${b.complexity})`);
    return {
      verdict: "dante",
      label: "🔥 เหมาะกับ Dante",
      reason: `สนามทักษะรวม (${perks.slice(0, 2).join(" + ")}) — สมองแชร์ทักษะของ Dante คุ้มกว่าปั้นสมองใหญ่ใหม่ทุกสนาม`
    };
  }
  if (diff <= -2) {
    const perks = [];
    if (g.isPureStraight) perks.push("ทางตรงล้วน");
    else if (!g.needBraking) perks.push("กดคันเร่งมิด 0 จุดเบรก");
    if (b.estWeights <= 24) perks.push(`สมอง Direct จิ๋ว ~${b.estWeights}w`);
    if (!g.hasBothDirs && (g.totalCorners || 0) > 0) perks.push("เลี้ยวทิศเดียว");
    return {
      verdict: "virgil",
      label: "⚡ เหมาะกับ Virgil",
      reason: `${perks.slice(0, 2).join(" • ")} — Virgil คอนเวิร์จเข้า WR ไวกว่ามาก (Dante ใช้เป็นสนามเปิดหัว/ทวนได้)`
    };
  }
  return {
    verdict: "balanced",
    label: "⚖️ สูสี / ใช้คู่กันดี",
    reason: `ระดับกลาง (~${b.estWeights}w) — Virgil เฉือนนิดๆ ตอนล่า WR ส่วน Dante ใช้ปูพื้นฐาน/วนซ้อมได้ดีมาก`
  };
}

let __portfolioCacheKey = "";
let __portfolioCacheVal = null;

function buildPortfolioCacheKey() {
  const rawTracks = safeGetStorage(SAVED_TRACKS_KEY) || "";
  const pop = getUserLevelPop();
  if (!rawTracks || rawTracks === "[]") {
    const draftSig = placedPieces.map(p => `${p.t},${p.x},${p.y},${p.r},${p.s}`).join(";");
    const draftLogs = safeGetStorage(getLogKeyForId("draft")) || "";
    return `DRAFT|${pop}|${customTrackName}|${JSON.stringify(trackMedals)}|${draftSig}|${draftLogs}`;
  }
  const saved = loadSavedTracks();
  const logsSig = saved.map(t => `${t.id}:${safeGetStorage(getLogKeyForId(t.id)) || ""}`).join("§");
  return `SAVED|${pop}|${rawTracks}|${logsSig}`;
}

function analyzeTrackPortfolio() {
  const cacheKey = buildPortfolioCacheKey();
  if (__portfolioCacheVal && cacheKey === __portfolioCacheKey) {
    return __portfolioCacheVal;
  }
  const saved = loadSavedTracks();
  const entries = [];

  // Use all saved tracks; if none saved yet, preview the current draft on the 16x16 grid
  const sourceList = saved.length > 0
    ? saved.map(t => ({ ...t, isDraftFallback: false }))
    : (placedPieces.length > 0
        ? [{ id: "draft", name: customTrackName || "กริดปัจจุบัน (ยังไม่เมม)", pieces: placedPieces, medals: { ...trackMedals }, isDraftFallback: true }]
        : []);

  for (const t of sourceList) {
    const a = analyzePiecesArray(t.pieces || []);
    const m = t.medals || {};
    const goldUser = parseTime(m.gold);
    const fastUser = parseTime(m.fastest);
    const refGold = goldUser > 0 ? goldUser : (a.valid ? a.estGold : 10.0);
    const targetSec = fastUser > 0 ? fastUser : calcDefaultWrTarget(refGold);
    const virgilStats = summarizeModelLogsForTrack(t.id, "Virgil", refGold, targetSec);
    const danteStats = summarizeModelLogsForTrack(t.id, "Dante", refGold, targetSec);
    const suit = evaluateVirgilVsDante(a);

    const g = a.geo || {};
    const currScore = a.valid
      ? (a.brain.complexity * 10
        + (g.hasIce ? 26 : 0)
        + (g.hasDirt ? 12 : 0)
        + ((g.platformCount || 0) > 0 ? 30 : 0)
        + ((g.loopCount || 0) > 0 ? 18 : 0)
        + ((g.hairpinCount || 0) * 14)
        + (g.needBraking ? 10 : 0)
        + (a.totalDistExact / 120))
      : 999;

    entries.push({
      id: t.id,
      name: t.name || "Untitled Track",
      isDraftFallback: !!t.isDraftFallback,
      savedBrains: (t.savedBrains && typeof t.savedBrains === "object") ? t.savedBrains : {},
      analysis: a,
      refGold,
      isUserGold: goldUser > 0,
      targetSec,
      virgilStats,
      danteStats,
      suit,
      currScore,
      currStep: 0
    });
  }

  // Assign Curriculum Step order (#1 = easiest foundational -> #N = hardest)
  const byDiff = [...entries].sort((x, y) => x.currScore - y.currScore);
  byDiff.forEach((item, i) => { item.currStep = i + 1; });

  // Synthesize Dynamic Master Brain for Dante from ALL valid tracks in the library
  const validItems = entries.filter(e => e.analysis && e.analysis.valid);
  let danteBrain;
  const danteReasons = [];

  if (validItems.length === 0) {
    danteBrain = {
      rays: 11, fov: 135, range: 300, curvePreview: 3,
      speed: true, steering: true, slip: true, trackPos: true,
      hiddenKey: "16,10", hiddenLayers: [16, 10], hiddenLabel: "2 layers (16 → 10)",
      weights: 0, minPopComfort: 60, isCustom: false, isFallbackDefault: true
    };
    danteBrain.weights = calcWeightsForBrain(danteBrain);
    danteReasons.push("ยังไม่มีสนามในคลัง — แสดงสเปก Dante อเนกประสงค์เริ่มต้น (วาดและเมมสนามในคลังเพื่อให้ระบบคำนวณสเปก Dante ที่พอดีกับคลังสนามของคุณที่สุด)");
  } else {
    const archetypes = new Set();
    const surfaces = new Set();
    let maxRays = 5, maxFov = 100, maxRange = 160, maxCurve = 0, maxComp = 0;
    let anySpeed = false, anySteer = false, anySlip = false, anyTrackPos = false;
    let anyLeft = false, anyRight = false, anyCorners = false;
    const speedTriggers = [], slipTriggers = [], steerTriggers = [], posTriggers = [], curveTriggers = [];

    for (const item of validItems) {
      const a = item.analysis;
      const b = a.brain;
      const g = a.geo || {};
      archetypes.add(a.archetype.id);
      Object.entries(a.surfDist || {}).forEach(([sid, dist]) => { if (dist > 0) surfaces.add(sid); });

      if (b.rays > maxRays) maxRays = b.rays;
      if (b.fov > maxFov) maxFov = b.fov;
      if (b.range > maxRange) maxRange = b.range;
      if (b.curvePreview > maxCurve) { maxCurve = b.curvePreview; curveTriggers.push(item.name); }
      if (b.complexity > maxComp) maxComp = b.complexity;

      if (g.totalCorners > 0) anyCorners = true;
      if ((g.leftTurns || 0) > 0) anyLeft = true;
      if ((g.rightTurns || 0) > 0) anyRight = true;

      if (b.needSpeed) { anySpeed = true; speedTriggers.push(item.name); }
      if (b.needSteering) { anySteer = true; steerTriggers.push(item.name); }
      if (b.needSlip) { anySlip = true; slipTriggers.push(item.name); }
      if (b.needTrackPos) { anyTrackPos = true; posTriggers.push(item.name); }
    }

    // Cross-track symmetry rule: if portfolio has both left turns (e.g. Track A) & right turns (Track B), Dante needs Steering ON!
    if (!anySteer && anyLeft && anyRight && validItems.length >= 2) {
      anySteer = true;
      steerTriggers.push("รวมหลายสนามมีทั้งโค้งซ้ายและขวา");
    }

    // Generalization floors for multi-track Dante
    let rays = anyCorners ? Math.max(7, maxRays) : Math.max(5, maxRays);
    if (validItems.length >= 4 && maxComp >= 10) rays = Math.max(rays, 9);
    if (validItems.length >= 5 && maxComp >= 12) rays = Math.max(rays, 11);

    let fov = anyCorners ? Math.max(115, maxFov) : Math.max(80, maxFov);
    if (anySlip) fov = Math.max(fov, 130);
    if (maxComp >= 12 && anySlip) fov = 135;

    const range = Math.min(300, Math.max(anyCorners ? 240 : 160, maxRange));
    const curvePreview = maxCurve;

    // Track Position = Distance to center line + Angle to road (track-agnostic local geometry!):
    // Super helpful for multi-track Dante generalization (>=2 tracks, complex tracks, platforms, drift, or jumps).
    const trackPos = anyTrackPos || validItems.length >= 2 || maxComp >= 5;

    // Hidden layer capacity scaled to portfolio diversity & max complexity
    const diversityScore = maxComp + (archetypes.size * 1.5) + (Math.max(0, surfaces.size - 1) * 1.6) + Math.min(4, validItems.length * 0.6);
    const curLevelPop = getUserLevelPop();
    let hiddenKey = "8", hiddenLabel = "1 layer (8)";
    if (diversityScore <= 5.5) {
      hiddenKey = "6"; hiddenLabel = "1 layer (6)";
    } else if (diversityScore <= 9.0) {
      hiddenKey = "8"; hiddenLabel = "1 layer (8)";
    } else if (diversityScore <= 12.5) {
      hiddenKey = "12"; hiddenLabel = "1 layer (12)";
    } else if (diversityScore <= 16.5) {
      hiddenKey = "12,8"; hiddenLabel = "2 layers (12 → 8)";
    } else if (diversityScore <= 21.0 || curLevelPop < 65) {
      hiddenKey = "16,10"; hiddenLabel = "2 layers (16 → 10)";
    } else {
      hiddenKey = "20,12"; hiddenLabel = "2 layers (20 → 12)";
    }

    danteBrain = {
      rays, fov, range, curvePreview,
      speed: anySpeed, steering: anySteer, slip: anySlip, trackPos,
      hiddenKey, hiddenLayers: keyToHiddenLayers(hiddenKey), hiddenLabel,
      weights: 0, isCustom: false, isFallbackDefault: false,
      diversityScore: Number(diversityScore.toFixed(1)),
      archetypeCount: archetypes.size,
      surfaceCount: surfaces.size
    };
    danteBrain.weights = calcWeightsForBrain(danteBrain);
    danteBrain.minPopComfort = minComfortablePopForWeights(danteBrain.weights, "Dante");

    const sampleList = arr => arr.slice(0, 2).map(s => `"${s}"`).join(", ") + (arr.length > 2 ? ` +${arr.length - 2}` : "");
    danteReasons.push(`สแกนครบ ${validItems.length} สนาม (${archetypes.size} สไตล์, ${surfaces.size} พื้นผิว, ความซับซ้อนสูงสุด ${maxComp}) → แนะนำ ${hiddenLabel} (≈ ${danteBrain.weights}w • ใช้ Max Pop ตามเลเวลปัจจุบัน ${curLevelPop} คัน/Gen)`);
    danteReasons.push(`ระยะมอง ${rays} Rays / FOV ${fov}° / Range ${fmtRangeStuds(range)} / Curve ${curvePreview}${curveTriggers.length ? ` (รองรับจุดเบรกไกลสุดของ ${sampleList(curveTriggers)})` : ""}`);
    if (anySpeed) danteReasons.push(`Speed = ON (จำเป็นสำหรับ ${sampleList(speedTriggers)})`);
    else danteReasons.push(`Speed = OFF (ทุกสนามในคลังกดคันเร่งมิดได้หมด ปิดไว้ช่วยให้ Dante เทรนไวขึ้น)`);
    if (anySlip) danteReasons.push(`Slip = ON (เพราะมีพื้นลื่น Ice/Dirt ใน ${sampleList(slipTriggers)})`);
    else danteReasons.push(`Slip = OFF (คลังสนามยังไม่มี Ice/Dirt — ถ้าเพิ่มสนามน้ำแข็งภายหลังค่อยเปิด)`);
    if (anySteer) danteReasons.push(`Steering = ON (คุมการสลับโค้งซ้าย-ขวาได้นิ่งข้ามสนาม)`);
    if (trackPos) danteReasons.push(`Track pos = ON (ระยะห่างเส้นกลาง + มุมรถเทียบถนน • 2 in — เป็นค่ากลางที่ไม่ยึดติดสนาม ช่วยให้ Dante คุมไลน์และกู้ทรงข้ามทุกสนามได้นิ่งขึ้นมาก${posTriggers.length ? ` โดยเฉพาะ ${sampleList(posTriggers)}` : ""})`);
    else danteReasons.push(`Track pos = OFF (คลังยังมีแค่สนามทางเรียบง่าย 1 สนาม — ถ้าเพิ่มสนามใหม่หรือสนามดริฟต์/แพลตฟอร์ม ระบบจะเปิดให้อัตโนมัติ)`);
  }

  // Summary counts & Next Queue Decision for Dante
  const danteGoldCount = entries.filter(e => e.danteStats.passedGold).length;
  const danteFinishedCount = entries.filter(e => e.danteStats.finishedCount > 0).length;
  const virgilGoldCount = entries.filter(e => e.virgilStats.passedGold).length;
  const regressedList = entries.filter(e => e.danteStats.regressed).sort((a, b) => b.danteStats.regressDelta - a.danteStats.regressDelta);

  // Pick Next Recommended Track for Dante
  let nextQueue = null;
  if (entries.length > 0) {
    if (regressedList.length > 0) {
      const t = regressedList[0];
      nextQueue = {
        kind: "rehearsal",
        track: t,
        title: `⚠️ รีบทวนสนามเก่า: ${t.name}`,
        detail: t.danteStats.latestDnf
          ? `Dante เคยทำเวลา ${fmtTime(t.danteStats.pb)} แต่รอบล่าสุดหลุด DNF — กลับมาทวนด้วย Anti-Forgetting เพื่อดึงความจำเดิมคืน`
          : `เวลาล่าสุดตกจาก PB ${fmtTime(t.danteStats.pb)} → ${fmtTime(t.danteStats.latestTime)} (+${t.danteStats.regressDelta.toFixed(2)}s) — ทวนสั้นๆ 10–15 Gen`
      };
    } else {
      const unpassed = byDiff.filter(e => !e.danteStats.passedGold);
      if (unpassed.length > 0) {
        const t = unpassed[0];
        nextQueue = {
          kind: "expand",
          track: t,
          title: `🎯 คิวฝึกถัดไป (#${t.currStep}): ${t.name}`,
          detail: t.danteStats.count === 0
            ? `ยังไม่เคยฝึกด้วย Dante — เป็นสนามระดับความยากถัดไปที่เหมาะที่สุดในลำดับ Curriculum (${t.analysis.valid ? t.analysis.archetype.label : "Draft"})`
            : (t.danteStats.pb ? `ทำไว้ ${fmtTime(t.danteStats.pb)} (ยังห่าง Gold ${fmtTime(t.refGold)}) — เก็บ Gold สนามนี้ก่อนขยับไปสนามยากกว่า` : `รอบล่าสุดยังติด DNF — ฝึกให้ผ่านเส้นชัยสนามนี้ก่อน`)
        };
      } else {
        // All tracks passed Gold! Pick track with largest gap vs target or vs Virgil PB
        const polishSorted = [...entries].sort((a, b) => {
          const gA = (a.danteStats.pb - a.targetSec) / Math.max(1, a.targetSec);
          const gB = (b.danteStats.pb - b.targetSec) / Math.max(1, b.targetSec);
          return gB - gA;
        });
        const t = polishSorted[0];
        nextQueue = {
          kind: "polish",
          track: t,
          title: `🏆 ผ่าน Gold ครบทุกสนามแล้ว! แนะนำขัดต่อ: ${t.name}`,
          detail: `ทำได้ ${fmtTime(t.danteStats.pb)} เทียบเป้า ${fmtTime(t.targetSec)} — วนขัดเบาๆ ใน Phase 3 พร้อม Anti-Forgetting Lv.2`
        };
      }
    }
  }

  // Compute Global Anti-Forgetting Guard level
  const masteredTotal = Math.max(danteGoldCount, danteFinishedCount);
  const globalGuardLevel = masteredTotal >= 3 ? 2 : (masteredTotal >= 1 ? 1 : 0);

  __portfolioCacheKey = cacheKey;
  __portfolioCacheVal = {
    entries,
    byDiff,
    danteBrain,
    danteReasons,
    danteGoldCount,
    danteFinishedCount,
    virgilGoldCount,
    regressedList,
    nextQueue,
    globalGuardLevel
  };
  return __portfolioCacheVal;
}

function getDanteGuardForTrack(trackId) {
  const portfolio = analyzeTrackPortfolio();
  const others = portfolio.entries.filter(e => e.id !== trackId);
  const otherMastered = others.filter(e => e.danteStats.passedGold || e.danteStats.finishedCount > 0).length;
  const otherGold = others.filter(e => e.danteStats.passedGold).length;
  const curItem = portfolio.entries.find(e => e.id === trackId) || null;
  const isRehearsal = !!(curItem && curItem.danteStats.passedGold);
  const isRegressed = !!(curItem && curItem.danteStats.regressed);
  const level = otherMastered >= 3 ? 2 : (otherMastered >= 1 ? 1 : 0);
  return {
    level,
    otherMastered,
    otherGold,
    totalTracks: portfolio.entries.length,
    danteGoldCount: portfolio.danteGoldCount,
    isRehearsal,
    isRegressed,
    regressedOthers: portfolio.regressedList.filter(e => e.id !== trackId).length
  };
}

function setHubFilter(mode) {
  hubFilterMode = mode;
  ["all", "dante", "virgil", "todo"].forEach(k => {
    const btn = document.getElementById("hubF_" + k);
    if (btn) btn.classList.toggle("active", k === mode);
  });
  renderDanteHub();
}

function openTrackInConsoleWithModel(trackId, model) {
  if (trackId && trackId !== "draft") {
    loadSavedTrackById(trackId, true);
  }
  setModel(model);
  switchView("console");
  showToast(`เปิดสนามในโหมด ${model} พร้อมเทรนแล้ว!`);
}

function copyDanteBrainSpec() {
  const p = analyzeTrackPortfolio();
  const b = p.danteBrain;
  const senses = [
    `Speed ${b.speed ? "ON" : "OFF"}`,
    `Steering ${b.steering ? "ON" : "OFF"}`,
    `Slip ${b.slip ? "ON" : "OFF"}`,
    `Track pos ${b.trackPos ? "ON" : "OFF"}`
  ].join(" | ");
  const txt = [
    `[Dante Master Brain — คำนวณจาก ${p.entries.length} สนาม • Console ${APP_VERSION}]`,
    `Distance Rays: ${b.rays} | FOV: ${b.fov}° | Range: ${fmtRangeStuds(b.range)} | Curve Preview: ${b.curvePreview}`,
    `Extra Senses: ${senses}`,
    `Hidden Layers: ${b.hiddenLabel} (≈ ${b.weights} weights) | Max Pop ปัจจุบัน: ${getUserLevelPop()} คัน/Gen`
  ].join("\n");
  copyText(txt, "คัดลอกสเปกสมอง Dante แล้ว");
}

function renderDanteHub() {
  const p = analyzeTrackPortfolio();
  const b = p.danteBrain;

  const wBadge = document.getElementById("hubDanteWeightBadge");
  if (wBadge) wBadge.textContent = `${b.hiddenLabel} ≈ ${b.weights}w`;

  const brainTbl = document.getElementById("hubDanteBrainTable");
  if (brainTbl) {
    brainTbl.innerHTML = `
      <div class="brain-kv"><span>Distance Rays</span><strong class="hi">${b.rays} เส้น</strong></div>
      <div class="brain-kv"><span>Field of View</span><strong class="hi">${b.fov}°</strong></div>
      <div class="brain-kv" title="How far each ray can see, in studs (1 stud = 0.28 m)."><div class="brain-kv-label"><span>Range</span><span class="brain-kv-sub">~${studsToM(b.range)} m (${((b.range * STUD_TO_M) / 40).toFixed(1)} ช่องกริด)</span></div><strong class="hi">${b.range} studs</strong></div>
      <div class="brain-kv"><span>Curve Preview</span><strong class="${b.curvePreview === 0 ? "off" : "hi"}">${b.curvePreview}</strong></div>
      <div class="brain-kv" title="The car knows how fast it is going. (1 input)"><div class="brain-kv-label"><span>Speed Sense</span><span class="brain-kv-sub">รู้ความเร็วรถปัจจุบัน (1 in)</span></div><strong class="${b.speed ? "on" : "off"}">${b.speed ? "ON" : "OFF"}</strong></div>
      <div class="brain-kv" title="The car feels its current steering angle. (1 input)"><div class="brain-kv-label"><span>Steering Sense</span><span class="brain-kv-sub">รู้มุมพวงมาลัยปัจจุบัน (1 in)</span></div><strong class="${b.steering ? "on" : "off"}">${b.steering ? "ON" : "OFF"}</strong></div>
      <div class="brain-kv" title="The car feels how far it is sliding sideways. Helps it learn to drift. (1 input)"><div class="brain-kv-label"><span>Slip Sense</span><span class="brain-kv-sub">รู้ระยะสไลด์ข้าง/ช่วยดริฟต์ (1 in)</span></div><strong class="${b.slip ? "on" : "off"}">${b.slip ? "ON" : "OFF"}</strong></div>
      <div class="brain-kv" title="Distance to the center line and angle to the road. (2 inputs)"><div class="brain-kv-label"><span>Track Position</span><span class="brain-kv-sub">ระยะห่างเส้นกลาง + มุมเทียบถนน (2 in)</span></div><strong class="${b.trackPos ? "on" : "off"}">${b.trackPos ? "ON" : "OFF"}</strong></div>
      <div class="brain-kv" style="grid-column:1 / -1;"><div class="brain-kv-label"><span>Hidden Layers (1–24 neurons/ชั้น)</span><span class="brain-kv-sub">ใช้ Max Pop ตามเลเวลปัจจุบัน (${getUserLevelPop()} คัน/Gen)</span></div><strong class="hi">${b.hiddenLabel} (≈ ${b.weights}w)</strong></div>
    `;
  }

  const reasonsEl = document.getElementById("hubDanteReasons");
  if (reasonsEl) {
    reasonsEl.innerHTML = `<strong>เหตุผลการตั้งค่าสมอง Dante:</strong><ul class="reason-list">${p.danteReasons.map(r => `<li>${escapeHtml(r)}</li>`).join("")}</ul>`;
  }

  const gBadge = document.getElementById("hubGuardLevelBadge");
  if (gBadge) {
    gBadge.textContent = p.globalGuardLevel === 2 ? "🛡️ Guard Lv.2 (Multi-Track)"
      : (p.globalGuardLevel === 1 ? "🛡️ Guard Lv.1 (ถนอมความรู้)" : "Guard Lv.0 (เริ่มใหม่)");
    gBadge.className = p.globalGuardLevel >= 1 ? "badge green" : "badge neutral";
  }

  const kpiEl = document.getElementById("hubKpiRow");
  if (kpiEl) {
    const regCnt = p.regressedList.length;
    kpiEl.innerHTML = `
      <div class="kpi-box"><span>สนามในคลัง</span><strong>${p.entries.length}</strong><small>พร้อมวิเคราะห์</small></div>
      <div class="kpi-box"><span>Dante ผ่าน Gold</span><strong style="color:var(--accent);">${p.danteGoldCount} / ${p.entries.length}</strong><small>วิ่งจบ ${p.danteFinishedCount} สนาม</small></div>
      <div class="kpi-box"><span>Virgil ผ่าน Gold</span><strong style="color:var(--amber);">${p.virgilGoldCount} / ${p.entries.length}</strong><small>สถิติเฉพาะสนาม</small></div>
      <div class="kpi-box"><span>อาการลืมสนามเก่า</span><strong style="color:${regCnt > 0 ? "var(--red)" : "var(--green)"};">${regCnt > 0 ? regCnt + " สนาม" : "0 (ปกติ)"}</strong><small>${regCnt > 0 ? "ควรวนทวน" : "ไม่พบตกเวลา"}</small></div>
    `;
  }

  const qBox = document.getElementById("hubNextQueueBox");
  if (qBox) {
    if (!p.nextQueue) {
      qBox.className = "dante-queue-box";
      qBox.innerHTML = `
        <strong>ยังไม่มีสนามในคลัง</strong>
        <span style="font-size:0.78rem;color:var(--muted);">กลับไปแท็บ "🗺️ 16×16 Grid วาดสนาม" วาดและกด <strong>💾 เมมสนามนี้</strong> อย่างน้อย 1 สนามเพื่อเริ่มจัดคิวและคำนวณสมอง Dante</span>
      `;
    } else {
      const q = p.nextQueue;
      qBox.className = q.kind === "rehearsal" ? "dante-queue-box warn" : (q.kind === "polish" ? "dante-queue-box done" : "dante-queue-box");
      qBox.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:0.88rem;color:var(--text);">${escapeHtml(q.title)}</strong>
          <button type="button" class="primary" style="padding:6px 12px;font-size:0.78rem;" onclick="openTrackInConsoleWithModel('${q.track.id}', 'Dante')">🚀 เทรนด้วย Dante →</button>
        </div>
        <div style="font-size:0.77rem;color:#CBD5E1;line-height:1.45;">${escapeHtml(q.detail)}</div>
      `;
    }
  }

  const cntBadge = document.getElementById("hubTrackCountBadge");
  if (cntBadge) cntBadge.textContent = `${p.entries.length} สนาม`;

  // Filter & render matrix table sorted by Curriculum Step
  let rows = [...p.byDiff];
  if (hubFilterMode === "dante") rows = rows.filter(e => e.suit.verdict === "dante");
  else if (hubFilterMode === "virgil") rows = rows.filter(e => e.suit.verdict === "virgil");
  else if (hubFilterMode === "todo") rows = rows.filter(e => !e.danteStats.passedGold || e.danteStats.regressed);

  const tbody = document.getElementById("hubMatrixBody");
  if (!tbody) return;
  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="color:var(--muted);text-align:center;padding:16px;">ไม่มีสนามที่ตรงเงื่อนไขนี้</td></tr>`;
    return;
  }

  const nextId = p.nextQueue ? p.nextQueue.track.id : null;
  tbody.innerHTML = rows.map(e => {
    const a = e.analysis;
    const isNext = e.id === nextId;
    const vS = e.virgilStats;
    const dS = e.danteStats;

    const vCell = vS.pb !== null
      ? `<strong>${fmtTime(vS.pb)}</strong>${vS.passedGold ? `<br><span class="pass-tag">🥇 Gold</span>` : ""}`
      : (vS.count > 0 ? `<span class="dnf-badge">DNF</span>` : `<span style="color:#64748B;">-</span>`);

    let dCell = `<span style="color:#64748B;">ยังไม่เทรน</span>`;
    if (dS.pb !== null) {
      const diffGold = dS.pb - e.refGold;
      const statusHtml = dS.regressed
        ? (dS.latestDnf ? `<span class="regress-tag">⚠️ ล่าสุด DNF!</span>` : `<span class="regress-tag">⚠️ ตก +${dS.regressDelta.toFixed(2)}s</span>`)
        : (dS.passedGold ? `<span class="pass-tag">🥇 ผ่าน Gold</span>` : `<span style="font-size:0.68rem;color:#FDE68A;">+${diffGold.toFixed(2)}s vs Gold</span>`);
      const latestNote = (dS.latestTime !== null && Math.abs(dS.latestTime - dS.pb) > 0.009)
        ? `<div style="font-size:0.69rem;color:var(--muted);">ล่าสุด: ${fmtTime(dS.latestTime)} (G${dS.latestGen})</div>`
        : `<div style="font-size:0.69rem;color:var(--muted);">@ Gen ${dS.pbGen}</div>`;
      dCell = `<strong>${fmtTime(dS.pb)}</strong>${latestNote}${statusHtml}`;
    } else if (dS.count > 0) {
      dCell = `<span class="dnf-badge">DNF (${dS.maxGen}G)</span>`;
    }

    const sbV = e.savedBrains && e.savedBrains.Virgil;
    const sbD = e.savedBrains && e.savedBrains.Dante;
    const vSpecMini = sbV
      ? `<div style="font-size:0.69rem;color:#6EE7B7;" title="สมองใช้จริงที่เมมไว้">💾 ${escapeHtml(sbV.hiddenLabel || sbV.hiddenKey)} (${sbV.weights}w)</div>`
      : (a.valid ? `<div style="font-size:0.69rem;color:var(--muted);">${a.brain.hiddenLabel} (~${a.brain.estWeights}w)</div>` : "");
    const dSpecMini = sbD
      ? `<div style="font-size:0.69rem;color:#7DD3FC;" title="สมอง Dante ที่เมมไว้">💾 ${escapeHtml(sbD.hiddenLabel || sbD.hiddenKey)} (${sbD.weights}w)</div>`
      : "";
    const trackMetaLine = a.valid
      ? `${escapeHtml(a.mode)} • ${escapeHtml(a.distStr)} • ${escapeHtml(a.archetype.label)} • Comp ${a.brain.complexity}`
      : "ยังไม่มีจุด Start";

    return `
      <tr>
        <td><span class="curr-step-pill ${isNext ? "next" : ""}" title="ลำดับที่แนะนำให้ฝึก Dante">#${e.currStep}</span></td>
        <td>
          <div style="font-weight:800;color:var(--text);">${escapeHtml(e.name)}${e.isDraftFallback ? ` <span class="badge neutral" style="padding:1px 6px;font-size:0.62rem;">ร่าง</span>` : ""}</div>
          <div style="font-size:0.71rem;color:var(--muted);">${trackMetaLine}</div>
        </td>
        <td style="max-width:290px;">
          <span class="verdict-badge ${e.suit.verdict}">${e.suit.label}</span>
          <span class="verdict-reason">${escapeHtml(e.suit.reason)}</span>
        </td>
        <td style="font-variant-numeric:tabular-nums;white-space:nowrap;">
          <span class="m-gold">${e.isUserGold ? "" : "~"}${fmtTime(e.refGold)}</span>
        </td>
        <td style="font-variant-numeric:tabular-nums;">
          ${vCell}${vSpecMini}
        </td>
        <td style="font-variant-numeric:tabular-nums;">
          ${dCell}${dSpecMini}
        </td>
        <td>
          <div class="hub-action-btns">
            <button type="button" class="mini-launch-btn dante" onclick="openTrackInConsoleWithModel('${e.id}', 'Dante')">🔥 Dante</button>
            <button type="button" class="mini-launch-btn virgil" onclick="openTrackInConsoleWithModel('${e.id}', 'Virgil')">Virgil</button>
            <button type="button" class="mini-launch-btn" title="แชร์บิลด์สมอง + สถิติ" onclick="copyShareBuildCard('${e.id}', null, event)">📤</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

function copyHubReport() {
  const p = analyzeTrackPortfolio();
  const b = p.danteBrain;
  const header = "| คิว | สนาม | คาแรกเตอร์ | เหมาะกับ | Gold | Virgil PB | Dante PB / ล่าสุด |\n|---:|:---|:---|:---|---:|---:|:---|";
  const rows = p.byDiff.map(e => {
    const arch = e.analysis.valid ? `${e.analysis.archetype.label} (C${e.analysis.brain.complexity})` : "Draft";
    const vPb = e.virgilStats.pb !== null ? fmtTime(e.virgilStats.pb) : "-";
    const dPb = e.danteStats.pb !== null
      ? `${fmtTime(e.danteStats.pb)}${e.danteStats.regressed ? (e.danteStats.latestDnf ? " (ล่าสุด DNF!)" : ` (ตก +${e.danteStats.regressDelta.toFixed(2)}s)`) : (e.danteStats.passedGold ? " (Gold)" : "")}`
      : (e.danteStats.count > 0 ? "DNF" : "-");
    return `| #${e.currStep} | ${e.name} | ${arch} | ${e.suit.label} | ${fmtTime(e.refGold)} | ${vPb} | ${dPb} |`;
  });
  const txt = [
    `### Dante Hub Portfolio Report (${p.entries.length} สนาม | Dante Gold ${p.danteGoldCount}/${p.entries.length} | Guard Lv.${p.globalGuardLevel}) • Console ${APP_VERSION}`,
    `- Dante Master Brain: ${formatBrainLine(b)} | Max Pop ${getUserLevelPop()}`,
    ...p.danteReasons.map(x => `  - ${x}`),
    "",
    header,
    ...rows
  ].join("\n");
  copyText(txt, "คัดลอกรายงาน Dante Hub ทั้งหมดแล้ว");
}
