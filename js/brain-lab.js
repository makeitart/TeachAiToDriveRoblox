// =========================================================================
// js/brain-lab.js — Bayesian GP+EI Brain Optimizer & WR Analytics (fANOVA)
// Dante & Virgil AI Tuning Console (Release 3.6.7)
// =========================================================================


// =========================================================================
// RELEASE 2.0 ENGINE: EXPERIMENT ARCHIVE + ONLINE SLIDER OPTIMIZER +
// BAYESIAN BRAIN ARCHITECTURE OPTIMIZER (GAUSSIAN PROCESS + EI)
// =========================================================================
function getArchiveKeyForId(trackId) { return ARCHIVE_KEY_PREFIX + (trackId || "draft"); }

function loadTrialsForId(trackId) {
  try {
    const raw = safeGetStorage(getArchiveKeyForId(trackId));
    const arr = JSON.parse(raw || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveTrialsForId(trackId, trials) {
  safeSetStorage(getArchiveKeyForId(trackId), JSON.stringify(Array.isArray(trials) ? trials : []));
}

function mergeTrialsForId(trackId, incoming) {
  const local = loadTrialsForId(trackId);
  const byId = new Map();
  local.forEach(t => { if (t && t.id) byId.set(t.id, t); });
  (incoming || []).forEach(t => {
    if (t && t.id && t.brain) byId.set(t.id, t);
  });
  const merged = Array.from(byId.values());
  saveTrialsForId(trackId, merged);
}

// --- LEVEL 2: HETEROSCEDASTIC BAYESIAN BRAIN OPTIMIZER (8D ARD GP + PER-TRIAL NOISE + FRICTION OBJECTIVE) ---
function stdNormPdf(z) {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

function stdNormCdf(z) {
  // Abramowitz & Stegun 7.1.26 approximation (max error < 1.5e-7)
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly = (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  const erf = 1 - poly * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

// 9D ARD lengthscales: [rays, fov, range, curve, speed, steering, slip, trackPos, hiddenCap]
const GP_LS = [0.55, 0.45, 0.65, 0.65, 1.15, 1.15, 1.15, 1.15, 0.35];

function brainToFeatureVec(b) {
  const hl = Array.isArray(b.hiddenLayers) ? b.hiddenLayers : keyToHiddenLayers(b.hiddenKey);
  const hSum = hl.reduce((a, c) => a + c, 0);
  const cap = Math.log2(1 + hSum + (hl.length >= 2 ? 8 : 0)) / Math.log2(40);
  return [
    ((Number(b.rays) || 7) - 3) / 8,
    ((Number(b.fov) || 105) - 60) / 80,
    ((Number(b.range) || 200) - 100) / 200,
    (Number(b.curvePreview) || 0) / 3,
    b.speed ? 1 : 0,
    b.steering ? 1 : 0,
    b.slip ? 1 : 0,
    b.trackPos ? 1 : 0,
    cap
  ];
}

function brainSigKey(b) {
  if (!b) return "";
  const rawLayers = (b.hiddenKey && b.hiddenKey !== "direct")
    ? keyToHiddenLayers(b.hiddenKey)
    : (Array.isArray(b.hiddenLayers) ? b.hiddenLayers : []);
  const hk = hiddenLayersToKey(rawLayers);
  const rays = Math.round(Number(b.rays) || 0);
  const fov = Math.round(Number(b.fov) || 0);
  const rng = Math.round(Number(b.range) || 200);
  const crv = Math.round(Number(b.curvePreview) || 0);
  return `${rays}|${fov}|${rng}|${crv}|${b.speed?1:0}${b.steering?1:0}${b.slip?1:0}${b.trackPos?1:0}|${hk}`;
}

function getBrainChangedAxes(cand, ref) {
  const axes = [];
  if (Number(cand.rays) !== Number(ref.rays)) axes.push("rays");
  if (Number(cand.fov) !== Number(ref.fov)) axes.push("fov");
  if (Math.round(Number(cand.range) || 200) !== Math.round(Number(ref.range) || 200)) axes.push("range");
  if (Number(cand.curvePreview) !== Number(ref.curvePreview)) axes.push("curve");
  if (!!cand.speed !== !!ref.speed) axes.push("speed");
  if (!!cand.steering !== !!ref.steering) axes.push("steering");
  if (!!cand.slip !== !!ref.slip) axes.push("slip");
  if (!!cand.trackPos !== !!ref.trackPos) axes.push("trackPos");
  if ((cand.hiddenKey || "direct") !== (ref.hiddenKey || "direct")) axes.push("hidden");
  return axes;
}

// Assign stable chronological trialNum (#1 = first tried -> #N = newest), pbRank, and step-by-step PB delta!
function enrichTrialsChronology(trialsList) {
  const chrono = [...(trialsList || [])].sort((a, b) => {
    const na = Number(a.trialNum) || 0;
    const nb = Number(b.trialNum) || 0;
    if (na > 0 && nb > 0 && na !== nb) return na - nb;
    const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
    const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
    if (ta !== tb) return ta - tb;
    return String(a.id || "").localeCompare(String(b.id || ""));
  });

  let runningBest = Infinity;
  let pbBreaks = 0;
  const byIdMeta = new Map();
  chrono.forEach((tr, idx) => {
    const displayNum = idx + 1;
    const prevBest = runningBest < Infinity ? runningBest : null;
    let brokePb = false;
    let deltaVsPrevBest = null;
    if (tr.pb && tr.pb > 0 && !tr.excludedFromLab) {
      if (prevBest === null) {
        runningBest = tr.pb;
        brokePb = true;
        pbBreaks++;
      } else {
        deltaVsPrevBest = Number((tr.pb - prevBest).toFixed(2));
        if (tr.pb < prevBest - 0.004) {
          runningBest = tr.pb;
          brokePb = true;
          pbBreaks++;
        }
      }
    }
    byIdMeta.set(tr.id, {
      trial: tr,
      displayNum,
      prevBest,
      runningBest: runningBest < Infinity ? runningBest : null,
      brokePb,
      deltaVsPrevBest,
      pbRank: 999
    });
  });

  const byPb = [...chrono].sort((a, b) => {
    const pa = (a.pb && a.pb > 0 && !a.excludedFromLab) ? a.pb : 9999;
    const pb = (b.pb && b.pb > 0 && !b.excludedFromLab) ? b.pb : 9999;
    if (pa !== pb) return pa - pb;
    return (Number(a.pbGen) || 9999) - (Number(b.pbGen) || 9999);
  });
  let validRank = 0;
  byPb.forEach((tr) => {
    const m = byIdMeta.get(tr.id);
    if (m) {
      if (tr.pb && tr.pb > 0 && !tr.excludedFromLab) {
        validRank++;
        m.pbRank = validRank;
      } else {
        m.pbRank = 999;
      }
    }
  });

  const chronoList = chrono.map(tr => byIdMeta.get(tr.id));
  const pbList = byPb.map(tr => byIdMeta.get(tr.id));
  return { chronoList, pbList, pbBreaks };
}

function setTrialsSortMode(mode) {
  trialsSortMode = mode === "pb" ? "pb" : "chrono";
  safeSetStorage(TRIALS_SORT_PREF_KEY, trialsSortMode);
  updateConsole();
}

function inferTrialStopReason(tr, targetSec) {
  if (tr && tr.stopReason) return tr.stopReason;
  if (!tr || !tr.pb || tr.pb <= 0) return "dnf_only";
  if (targetSec && tr.pb <= targetSec + 0.005) return "target_hit";
  const shocks = Number(tr.shockCount) || 0;
  const endStag = Number(tr.endStag) || 0;
  const maxGen = Number(tr.maxGen) || 0;
  if (shocks >= 2 || endStag >= 25) return "saturated";
  if (maxGen < 45 && shocks === 0 && endStag < 15) return "early_stop";
  return "normal";
}

function stopReasonBadgeHtml(reason) {
  if (reason === "target_hit") return `<span class="stop-pill target" title="ทะลุเป้าเร็วสุดแล้ว (GP ความมั่นใจสูง)">🏆 ทะลุเป้า</span>`;
  if (reason === "saturated")  return `<span class="stop-pill saturated" title="ตันจริงหลัง Shock/ค้างยาว (GP ความมั่นใจสูง)">🔒 ตันจริง</span>`;
  if (reason === "early_stop") return `<span class="stop-pill early" title="หยุดกลางคันก่อนตัน (GP ให้ค่า Error กว้าง ไม่ตัดทิ้ง)">⏱️ หยุดก่อน</span>`;
  if (reason === "dnf_only")   return `<span class="stop-pill dnf" title="วิ่งไม่จบเลย (DNF)">🚧 DNF</span>`;
  return `<span class="stop-pill normal" title="จบรอบปกติ (GP ความมั่นใจปานกลาง)">✅ ปกติ</span>`;
}

function gpRbfKernel(x1, x2, sf2) {
  let d2 = 0;
  for (let i = 0; i < GP_LS.length; i++) {
    const diff = (x1[i] - x2[i]) / GP_LS[i];
    d2 += diff * diff;
  }
  return sf2 * Math.exp(-0.5 * d2);
}

function gpCholesky(A) {
  const n = A.length;
  const L = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = 0;
      for (let k = 0; k < j; k++) sum += L[i][k] * L[j][k];
      if (i === j) L[i][j] = Math.sqrt(Math.max(1e-9, A[i][i] - sum));
      else L[i][j] = (A[i][j] - sum) / L[j][j];
    }
  }
  return L;
}

function gpSolveCholesky(L, b) {
  const n = L.length;
  const y = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < i; k++) s += L[i][k] * y[k];
    y[i] = (b[i] - s) / L[i][i];
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = 0;
    for (let k = i + 1; k < n; k++) s += L[k][i] * x[k];
    x[i] = (y[i] - s) / L[i][i];
  }
  return x;
}

function buildLiveActiveTrialPreview(r) {
  if (!r || !r.allModelLogs || r.allModelLogs.length === 0) return null;
  const modelLogs = r.allModelLogs;
  const timed = modelLogs.filter(l => l.time > 0 && !l.dnf);
  const maxGen = Math.max(...modelLogs.map(l => Number(l.gen) || 0));
  if (maxGen < 15 && timed.length === 0) return null;

  let pb = null, pbGen = null;
  timed.forEach(l => {
    if (pb === null || l.time < pb) { pb = l.time; pbGen = l.gen; }
  });
  if (pb === null && maxGen < 20) return null;

  let maxStag = 0, dnfCount = 0;
  modelLogs.forEach(l => {
    const stg = Number(l.stag) || 0;
    if (stg > maxStag) maxStag = stg;
    if (l.dnf || !l.time || l.time <= 0) dnfCount++;
  });
  const shockCount = countShockBlocks(modelLogs).count;
  const endStag = Number(modelLogs[modelLogs.length - 1].stag) || 0;
  const dnfRatio = Number((dnfCount / Math.max(1, modelLogs.length)).toFixed(2));
  let stopReason = "normal";
  if (!pb || pb <= 0) stopReason = "dnf_only";
  else if (r.targetSec && pb <= r.targetSec + 0.005) stopReason = "target_hit";
  else if (shockCount >= 2 || endStag >= 25 || (r.feedback && r.feedback.shockExhausted)) stopReason = "saturated";
  else if (maxGen < 45 && shockCount === 0 && endStag < 15) stopReason = "early_stop";

  const ab = r.actualBrain || getEffectiveActualBrain(r.track, currentModel);
  return {
    id: "__live_active__",
    isLivePreview: true,
    model: currentModel,
    brain: {
      rays: ab.rays, fov: ab.fov, range: ab.range, curvePreview: ab.curvePreview,
      speed: !!ab.speed, steering: !!ab.steering, slip: !!ab.slip, trackPos: !!ab.trackPos,
      hiddenKey: ab.hiddenKey || "direct", hiddenLabel: hiddenKeyToLabel(ab.hiddenKey), weights: ab.weights
    },
    maxGen, pb, pbGen, shockCount, maxStag, endStag, dnfRatio, stopReason
  };
}

// Release 3.6.5: Retroactive Dead-Ray helper (works on both fresh & previously archived trials!)
function getXrayDeadRaysSafe(x) {
  if (typeof getDeadRaysFromXray === "function") return getDeadRaysFromXray(x);
  if (!x) return [];
  if (Array.isArray(x.deadRays)) return x.deadRays;
  const nRays = Math.max(0, Number(x.detectedRays) || 0);
  if (nRays === 0 || !Array.isArray(x.inPcts)) return [];
  const lim = Math.min(nRays, x.inPcts.length);
  const out = [];
  for (let i = 0; i < lim; i++) if (Number(x.inPcts[i]) < 15) out.push(i + 1);
  return out;
}

function runBayesianBrainOptimizer(r) {
  const track = r.track;
  const rec = getRecommendedBrainObj(track, currentModel);
  const isSlipTrack = !!track.isSlip;
  const isPureStraight = !!(track.tuneMods && track.tuneMods.isPureStraight);
  const hasPlatform = !!(track.tuneMods && track.tuneMods.hasPlatform);
  const refGold = r.refGold || 10.0;
  const targetSec = r.targetSec || calcDefaultWrTarget(refGold);
  const allModelArchived = loadTrialsForId(track.id).filter(t => (t.model || "Virgil") === currentModel && t.brain);
  const archivedTrials = allModelArchived.filter(t => !t.excludedFromLab);
  const excludedCnt = allModelArchived.length - archivedTrials.length;

  // Include current active run as a temporary live preview point so GP sees it immediately
  const liveTrial = buildLiveActiveTrialPreview(r);
  const rawTrials = liveTrial ? [...archivedTrials, liveTrial] : [...archivedTrials];

  const timedTrials = rawTrials.filter(t => t.pb && t.pb > 0);
  const bestPb = timedTrials.length > 0 ? Math.min(...timedTrials.map(t => t.pb)) : refGold;
  const bestTrial = timedTrials.length > 0 ? timedTrials.reduce((a, b) => (b.pb < a.pb ? b : a), timedTrials[0]) : null;
  const anchorBrain = bestTrial ? bestTrial.brain : rec;

  // Calibrated unbiased 9D GP scale
  const scaleT = Math.max(0.035, refGold * 0.0075);
  const sf2 = scaleT * scaleT;
  const sn2Base = Math.pow(scaleT * 0.22, 2);
  const recF = brainToFeatureVec(rec);
  const recW = Math.max(8, rec.weights || 16);

  const priorMean = (b) => {
    const f = brainToFeatureVec(b);
    let d2 = 0;
    for (let i = 0; i < GP_LS.length; i++) {
      const diff = (f[i] - recF[i]) / GP_LS[i];
      d2 += diff * diff;
    }
    const d = Math.sqrt(d2);
    const hl = keyToHiddenLayers(b.hiddenKey);
    const nin = (Number(b.rays) || 0) + (b.speed?1:0) + (b.steering?1:0) + (b.slip?1:0) + (b.trackPos?2:0) + (Number(b.curvePreview) || 0);
    const w = calcWeightsForBrain(b);

    let m = bestPb + (scaleT * 0.10) * Math.max(0, d - 1.0);
    if (!isSlipTrack && b.slip) m += scaleT * 1.4;
    if (hl.length === 1 && hl[0] <= 4 && nin >= 9) m += scaleT * 2.2;
    if (hasPlatform && !b.trackPos) m += scaleT * 1.8;
    const wRatio = w / recW;
    if (wRatio > 1.45) m += scaleT * 0.35 * Math.pow(wRatio - 1.45, 1.3);
    return m;
  };

  const rawEffs = timedTrials.map(tr =>
    (0.00004 * (Number(tr.pbGen) || 0))
    + (0.0018 * Math.min(3, Math.max(0, Number(tr.shockCount) || 0)))
    + (0.00010 * Math.min(60, Math.max(0, Number(tr.maxStag) || 0)))
    + (0.0080 * Math.max(0, Math.min(1, Number(tr.dnfRatio) || 0)))
  );
  const meanEff = rawEffs.length > 0 ? (rawEffs.reduce((a, b) => a + b, 0) / rawEffs.length) : 0;

  const Xtr = [];
  const rtr = [];
  const sn2List = [];
  const testedSigs = new Set();
  const earlyStoppedMap = new Map();
  let saturatedCnt = 0, earlyStopCnt = 0;

  rawTrials.forEach(tr => {
    const b = tr.brain;
    const sig = brainSigKey(b);
    const stopR = inferTrialStopReason(tr, targetSec);
    if (stopR !== "early_stop" || tr.isLivePreview) {
      testedSigs.add(sig);
      earlyStoppedMap.delete(sig);
    } else {
      earlyStoppedMap.set(sig, tr);
    }

    const shocks = Math.max(0, Number(tr.shockCount) || 0);
    const maxStag = Math.max(0, Number(tr.maxStag) || 0);
    const dnfRatio = Math.max(0, Math.min(1, Number(tr.dnfRatio) || 0));

    let noiseMult = 1.6;
    if (stopR === "saturated" || stopR === "target_hit") { noiseMult = 1.0; if (!tr.isLivePreview) saturatedCnt++; }
    else if (stopR === "early_stop") { noiseMult = 4.5; if (!tr.isLivePreview) earlyStopCnt++; }
    else if (stopR === "dnf_only") { noiseMult = 3.0; }
    if (tr.isLivePreview && stopR !== "saturated" && stopR !== "target_hit") noiseMult = Math.max(noiseMult, 2.2);

    const effVal = (0.00004 * (Number(tr.pbGen) || 0)) + (0.0018 * Math.min(3, shocks)) + (0.00010 * Math.min(60, maxStag)) + (0.0080 * dnfRatio);
    const relEff = Math.max(-0.006, Math.min(0.006, effVal - meanEff));

    const yObj = (tr.pb && tr.pb > 0) ? (tr.pb + relEff) : (refGold * 1.25);

    Xtr.push(brainToFeatureVec(b));
    rtr.push(yObj - priorMean(b));
    sn2List.push(sn2Base * noiseMult);
  });

  const nTr = Xtr.length;
  let L = null, alpha = null;
  if (nTr > 0) {
    const K = Array.from({ length: nTr }, (_, i) =>
      Array.from({ length: nTr }, (_, j) => gpRbfKernel(Xtr[i], Xtr[j], sf2) + (i === j ? sn2List[i] : 0))
    );
    L = gpCholesky(K);
    alpha = gpSolveCholesky(L, rtr);
  }

  const predictGP = (xStar) => {
    if (nTr === 0) return { muR: 0, std: Math.sqrt(sf2) };
    const ks = Xtr.map(xi => gpRbfKernel(xi, xStar, sf2));
    let muR = 0;
    for (let i = 0; i < nTr; i++) muR += ks[i] * alpha[i];
    const v = new Array(nTr).fill(0);
    for (let i = 0; i < nTr; i++) {
      let s = 0;
      for (let k = 0; k < i; k++) s += L[i][k] * v[k];
      v[i] = (ks[i] - s) / L[i][i];
    }
    let v2 = 0;
    for (let i = 0; i < nTr; i++) v2 += v[i] * v[i];
    return { muR, std: Math.sqrt(Math.max(1e-6, sf2 - v2)) };
  };

  // Release 3.0: Fit TPE (Tree-structured Parzen Estimator) when >= 6 timed trials exist for Hybrid GP+TPE!
  const tpeModel = timedTrials.length >= 6 ? buildTpeModel(timedTrials) : null;

  // Release 2.3+: 9D candidate pool INCLUDING Range (±20 studs) + Champion neighborhood!
  const rayOpts = isPureStraight
    ? [3, 5]
    : Array.from(new Set([Math.max(5, rec.rays - 2), rec.rays, Math.min(11, rec.rays + 2), anchorBrain.rays]));
  const fovOpts = isPureStraight
    ? [60, 80]
    : Array.from(new Set([
        Math.max(95, rec.fov - 10), rec.fov, Math.min(135, rec.fov + 5), Math.min(135, rec.fov + 10),
        anchorBrain.fov, Math.max(95, anchorBrain.fov - 5), Math.min(135, anchorBrain.fov + 5)
      ]));
  const baseRng = Math.round(Number(anchorBrain.range || rec.range) || 200);
  const rangeOpts = isPureStraight
    ? [baseRng]
    : Array.from(new Set([
        Math.max(100, baseRng - 20),
        baseRng,
        Math.min(300, baseRng + 20),
        Math.round(Number(rec.range) || 200)
      ]));
  const crvOpts = isPureStraight
    ? [0]
    : Array.from(new Set([Math.max(1, rec.curvePreview), Math.min(3, rec.curvePreview + 1), anchorBrain.curvePreview]));
  const spdOpts = isPureStraight ? [false] : [false, true];
  const steOpts = isPureStraight ? [false] : [false, true];
  const slpOpts = isSlipTrack ? [true] : [false];
  const posOpts = hasPlatform ? [true] : (currentModel === "Dante" ? [true, false] : [rec.trackPos, ...(isSlipTrack ? [!rec.trackPos] : [])]);
  const uniqPosOpts = Array.from(new Set(posOpts));

  const recHL = keyToHiddenLayers(rec.hiddenKey);
  const anchHL = keyToHiddenLayers(anchorBrain.hiddenKey);
  let hlKeys = [];
  if (isPureStraight) {
    hlKeys = ["direct", "4"];
  } else if (recHL.length === 0) {
    hlKeys = ["direct", "4", "6"];
  } else if (recHL.length === 1) {
    const h0 = recHL[0];
    const ha = anchHL.length === 1 ? anchHL[0] : h0;
    hlKeys = Array.from(new Set([
      h0 <= 4 ? "direct" : String(Math.max(4, h0 - 2)),
      String(h0),
      String(Math.min(24, h0 + 2)),
      String(Math.min(24, h0 + 4)),
      String(ha),
      String(Math.min(24, ha + 2))
    ]));
  } else {
    hlKeys = Array.from(new Set([rec.hiddenKey, anchorBrain.hiddenKey, "12", "12,8", "16,10"]));
  }

  // Hoist eligible Champion/Active X-Ray once for both EI boost and Autopilot DOE decisions
  const refXray = (typeof hasPendingXrayData === "function" && hasPendingXrayData() && typeof isXrayEligibleForLab === "function" && isXrayEligibleForLab(pendingBrainXray, anchorBrain))
    ? pendingBrainXray
    : ((bestTrial && bestTrial.xray && typeof isXrayEligibleForLab === "function" && isXrayEligibleForLab(bestTrial.xray, anchorBrain)) ? bestTrial.xray : null);
  const refDeadRays = refXray ? getXrayDeadRaysSafe(refXray) : [];

  const cands = [];
  const seenC = new Set();

  for (const rays of rayOpts) {
    for (const fov of fovOpts) {
      for (const range of rangeOpts) {
        for (const curvePreview of crvOpts) {
          for (const speed of spdOpts) {
            for (const steering of steOpts) {
              for (const slip of slpOpts) {
                for (const trackPos of uniqPosOpts) {
                  for (const hiddenKey of hlKeys) {
                    const candBrain = {
                      rays, fov, range, curvePreview,
                      speed, steering, slip, trackPos,
                      hiddenKey, hiddenLayers: keyToHiddenLayers(hiddenKey),
                      hiddenLabel: hiddenKeyToLabel(hiddenKey)
                    };
                    candBrain.weights = calcWeightsForBrain(candBrain);
                    const sig = brainSigKey(candBrain);
                    if (seenC.has(sig) || testedSigs.has(sig)) continue;
                    seenC.add(sig);

                    const pm = priorMean(candBrain);
                    const { muR, std } = predictGP(brainToFeatureVec(candBrain));
                    const mu = pm + muR;
                    const imp = (bestPb - 0.002) - mu;
                    const z = imp / Math.max(1e-6, std);
                    let ei = imp * stdNormCdf(z) + std * stdNormPdf(z);
                    const pWin = stdNormCdf((bestPb - mu) / Math.max(1e-6, std)) * 100;
                    // Release 3.0 Hybrid GP + TPE boost when >= 8 archived trials exist!
                    const tpeLogR = tpeModel ? tpeModel.score(candBrain) : 0;
                    if (tpeModel) {
                      const tpeMult = Math.max(0.78, Math.min(1.28, 1 + 0.10 * tpeLogR));
                      ei *= tpeMult;
                    }
                    // Release 3.5.3+3.6.3: Optional Brain X-Ray Soft Priority Boost (strict brainSig + confidence >= 0.5 gate; never alters GP PB/mu!)
                    if (refXray) {
                      const confScale = Math.min(1, Math.max(0.5, Number(refXray.confidence) || 0.7));
                      const aHL = keyToHiddenLayers(anchorBrain.hiddenKey).reduce((s, v) => s + v, 0);
                      const cHL = candBrain.hiddenLayers.reduce((s, v) => s + v, 0);
                      if (refXray.hiddenState === "dead" && cHL < aHL) ei *= (1 + 0.22 * confScale);
                      if (refXray.hiddenState === "hot" && cHL > aHL) ei *= (1 + 0.22 * confScale);
                      if (refXray.outerRays === "dim" && (candBrain.rays < anchorBrain.rays || candBrain.fov !== anchorBrain.fov)) ei *= (1 + 0.15 * confScale);
                      if (refDeadRays.length > 0 && candBrain.rays < anchorBrain.rays) ei *= (1 + Math.min(0.28, 0.16 + 0.06 * (refDeadRays.length - 1)) * confScale);
                      if (Array.isArray(refXray.weakSenses)) {
                        for (const wk of refXray.weakSenses) {
                          if (wk === "curvePreview" && candBrain.curvePreview < anchorBrain.curvePreview) ei *= (1 + 0.20 * confScale);
                          else if (anchorBrain[wk] && !candBrain[wk]) ei *= (1 + 0.24 * confScale);
                        }
                      }
                    }

                    const changedAxes = getBrainChangedAxes(candBrain, anchorBrain);
                    const diffCount = changedAxes.length;
                    const diffs = [];
                    if (candBrain.hiddenKey !== anchorBrain.hiddenKey) diffs.push(`ชั้น ${candBrain.hiddenLabel}`);
                    if (candBrain.fov !== anchorBrain.fov) diffs.push(`FOV ${candBrain.fov}°`);
                    if (candBrain.rays !== anchorBrain.rays) diffs.push(`${candBrain.rays} Rays`);
                    if (candBrain.range !== anchorBrain.range) diffs.push(`Range ${candBrain.range}`);
                    if (candBrain.curvePreview !== anchorBrain.curvePreview) diffs.push(`Curve ${candBrain.curvePreview}`);
                    if (candBrain.speed !== anchorBrain.speed) diffs.push(`Speed ${candBrain.speed ? "ON" : "OFF"}`);
                    if (candBrain.steering !== anchorBrain.steering) diffs.push(`Steering ${candBrain.steering ? "ON" : "OFF"}`);
                    if (candBrain.slip !== anchorBrain.slip) diffs.push(`Slip ${candBrain.slip ? "ON" : "OFF"}`);
                    if (candBrain.trackPos !== anchorBrain.trackPos) diffs.push(`TrackPos ${candBrain.trackPos ? "ON" : "OFF"}`);
                    const earlyTr = earlyStoppedMap.get(sig);
                    const earlyHint = earlyTr ? ` • เคยหยุดก่อน @${earlyTr.maxGen || 0}G (ลองต่อให้สุดได้)` : "";
                    const diffNote = (diffs.length > 0
                      ? `ปรับจาก${bestTrial ? `แชมป์ (${anchorBrain.weights}w)` : "ฐานฟิสิกส์"}: ${diffs.slice(0, 3).join(", ")}`
                      : `ตรงสเปกฐานฟิสิกส์ (ยังไม่เคยรันจนตัน)`) + earlyHint;

                    cands.push({ brain: candBrain, mu, std, ei, pWin, diffCount, changedAxes, diffNote });
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // =========================================================================
  // RELEASE 3.6.3: SINGLE-CARD AUTOPILOT DOE ENGINE (ZERO HUMAN CHOICE NOISE)
  // Guaranteed 10-Trial Protocol:
  //   1) Baseline Anchor -> 2) Full Δ1 Active-Axis Screening (X-Ray Priority)
  //   3) Strict Consensus Verify / Tight Local Polish -> 4) Mission Complete
  // =========================================================================
  const domainMapLocal = {
    rays: rayOpts, fov: fovOpts, range: rangeOpts, curvePreview: crvOpts,
    speed: spdOpts, steering: steOpts, slip: slpOpts, trackPos: uniqPosOpts, hiddenKey: hlKeys
  };
  const basePriority = ["fov", "curvePreview", "rays", "hiddenKey", "steering", "speed", "range", "trackPos", "slip"];
  const axisLabelsShort = {
    fov: "FOV", curvePreview: "Curve", rays: "Rays", hiddenKey: "Hidden Layers",
    steering: "Steering", speed: "Speed", range: "Range", trackPos: "TrackPos", slip: "Slip"
  };
  const axisToChangedKey = { curvePreview: "curve", hiddenKey: "hidden" };
  const normAxisVal = (ax, b) => {
    const v = b[ax];
    return (ax === "speed" || ax === "steering" || ax === "slip" || ax === "trackPos") ? !!v : (ax === "hiddenKey" ? (v || "direct") : Number(v));
  };

  const activeAxes = basePriority.filter(ax => (domainMapLocal[ax] || []).length >= 2);
  const archivedTimed = timedTrials.filter(t => !t.isLivePreview);
  const axisChecklist = activeAxes.map(ax => {
    const archVals = new Set(archivedTimed.map(t => normAxisVal(ax, t.brain)));
    const allVals = new Set(timedTrials.map(t => normAxisVal(ax, t.brain)));
    const done = archVals.size >= 2;
    const inProgress = !done && allVals.size >= 2;
    return { key: ax, label: axisLabelsShort[ax] || ax, done, inProgress };
  });
  const coveredArchivedCount = axisChecklist.filter(x => x.done).length;
  const coveredTotalCount = axisChecklist.filter(x => x.done || x.inProgress).length;
  const budgetTrials = Math.min(10, Math.max(6, activeAxes.length + 3));
  const effectiveDoneCount = archivedTimed.length + ((liveTrial && liveTrial.pb > 0) ? 1 : 0);

  // Dynamic X-Ray-aware screening order: urgent X-Ray bottlenecks jump straight to the front!
  const xrayUrgentAxes = [];
  if (refXray) {
    if (refXray.hiddenState === "hot" || refXray.hiddenState === "dead") xrayUrgentAxes.push("hiddenKey");
    if (refDeadRays.length > 0 || refXray.outerRays === "dim") xrayUrgentAxes.push("rays");
    if (Array.isArray(refXray.weakSenses)) {
      refXray.weakSenses.forEach(wk => { if (activeAxes.includes(wk)) xrayUrgentAxes.push(wk); });
    }
  }
  const dynamicPriority = Array.from(new Set([...xrayUrgentAxes.filter(ax => activeAxes.includes(ax)), ...activeAxes]));
  const untestedActiveAxes = dynamicPriority.filter(ax => {
    const item = axisChecklist.find(x => x.key === ax);
    return item && !item.done && !item.inProgress;
  });

  const hlSumOf = (hk) => keyToHiddenLayers(hk).reduce((s, v) => s + v, 0);
  const anchorHlSum = hlSumOf(anchorBrain.hiddenKey);
  const recRangeRound = Math.round(Number(rec.range) || 200);

  // Tight Local Trust-Region Guard: prevents GP from hallucinating distant edge jumps (e.g., FOV 130° -> 105°)
  const isTightLocal = (c) => {
    if (c.diffCount > 2) return false;
    if (Math.abs(c.brain.fov - anchorBrain.fov) > 10) return false;
    if (Math.abs(c.brain.rays - anchorBrain.rays) > 2) return false;
    if (Math.abs(c.brain.range - anchorBrain.range) > 30 && Math.round(c.brain.range) !== recRangeRound) return false;
    return true;
  };

  // Build Champion replication pick (used when Mission Complete or all candidates exhausted)
  const makeReplicationPick = (targetBrain, roleStr, rationaleStr) => {
    const tb = { ...targetBrain, hiddenLayers: keyToHiddenLayers(targetBrain.hiddenKey), hiddenLabel: hiddenKeyToLabel(targetBrain.hiddenKey) };
    tb.weights = calcWeightsForBrain(tb);
    const gpC = predictGP(brainToFeatureVec(tb));
    const muC = priorMean(tb) + gpC.muR;
    const pWinC = stdNormCdf((bestPb - muC) / Math.max(1e-6, gpC.std)) * 100;
    return {
      brain: tb, mu: muC, std: gpC.std, ei: 0, pWin: pWinC,
      diffCount: 0, changedAxes: [],
      diffNote: `สเปกแชมป์ที่ยืนยันแล้ว (~${tb.weights}w) — พร้อมรันซ้ำหา Seed ใหม่ในโซน RNG`,
      role: roleStr,
      stageKey: "complete",
      rationale: rationaleStr,
      isTop1: true,
      isReplication: true
    };
  };

  let heroPick = null;
  const loc1 = cands.filter(c => c.diffCount === 1);

  if (nTr === 0 && cands.length > 0) {
    // STAGE 0: Trial #1 — Physics Baseline Anchor
    const basePick = cands.find(c => brainSigKey(c.brain) === brainSigKey(rec)) || [...cands].sort((a, b) => b.pWin - a.pWin)[0];
    heroPick = {
      ...basePick,
      role: `📍 ขั้นที่ 1/${budgetTrials}: วางฐานฟิสิกส์ (Baseline)`,
      stageKey: "baseline",
      rationale: `รันสมองฐานจากฟิสิกส์ 1D ก่อนเพื่อตั้งหมุด PB แรก จากนั้นระบบจะไล่กวาดครบทั้ง ${activeAxes.length} แกนให้อัตโนมัติ`,
      isTop1: true,
      isReplication: false
    };
  } else if (untestedActiveAxes.length > 0 && cands.length > 0) {
    // STAGE 1: Systematic Δ1 Active-Axis Screening (Runs until ALL active axes are 100% covered!)
    for (const targetAx of untestedActiveAxes) {
      const changedKey = axisToChangedKey[targetAx] || targetAx;
      const covPool = loc1.filter(c => c.changedAxes.length === 1 && c.changedAxes[0] === changedKey);
      if (covPool.length === 0) continue;

      let chosen = null;
      let xrayGuide = "";

      if (targetAx === "hiddenKey") {
        if (refXray && refXray.hiddenState === "hot") {
          const up = covPool.filter(c => hlSumOf(c.brain.hiddenKey) > anchorHlSum);
          if (up.length > 0) {
            chosen = [...up].sort((a, b) => (hlSumOf(a.brain.hiddenKey) - hlSumOf(b.brain.hiddenKey)) || (b.pWin - a.pWin) || (b.ei - a.ei))[0];
            xrayGuide = `🩻 X-Ray แชมป์ขึ้น Hidden:hot → ขยายนิวรอนขึ้น 1 ขั้นพร้อมเก็บแกน Hidden ให้ครบ`;
          }
        } else if (refXray && refXray.hiddenState === "dead") {
          const dn = covPool.filter(c => hlSumOf(c.brain.hiddenKey) < anchorHlSum);
          if (dn.length > 0) {
            chosen = [...dn].sort((a, b) => (hlSumOf(b.brain.hiddenKey) - hlSumOf(a.brain.hiddenKey)) || (b.pWin - a.pWin) || (b.ei - a.ei))[0];
            xrayGuide = `🩻 X-Ray แชมป์พบโหนดตาย → ลดขนาด Hidden ลง 1 ขั้นพร้อมเก็บแกน Hidden ให้ครบ`;
          }
        }
        if (!chosen) {
          chosen = [...covPool].sort((a, b) =>
            (Math.abs(hlSumOf(a.brain.hiddenKey) - anchorHlSum) - Math.abs(hlSumOf(b.brain.hiddenKey) - anchorHlSum)) ||
            (b.pWin - a.pWin) || (b.ei - a.ei)
          )[0];
        }
      } else if (targetAx === "rays") {
        if (refXray && (refDeadRays.length > 0 || refXray.outerRays === "dim")) {
          const dn = covPool.filter(c => c.brain.rays < anchorBrain.rays);
          if (dn.length > 0) {
            chosen = [...dn].sort((a, b) => (b.brain.rays - a.brain.rays) || (b.pWin - a.pWin))[0];
            xrayGuide = refDeadRays.length > 0
              ? `🩻 X-Ray พบ Ray ดับ (${refDeadRays.map(n => "R" + n).join(", ")}) → ลดจำนวน Rays พร้อมเก็บแกน Rays ให้ครบ`
              : `🩻 X-Ray ขอบนอกจาง → ลดจำนวน Rays พร้อมเก็บแกน Rays ให้ครบ`;
          }
        }
        if (!chosen) {
          const near = covPool.filter(c => Math.abs(c.brain.rays - anchorBrain.rays) <= 2);
          const pool = near.length > 0 ? near : covPool;
          chosen = [...pool].sort((a, b) => (b.ei - a.ei) || (b.pWin - a.pWin))[0];
        }
      } else if (targetAx === "fov") {
        const near = covPool.filter(c => Math.abs(c.brain.fov - anchorBrain.fov) <= 10);
        const pool = near.length > 0 ? near : covPool;
        chosen = [...pool].sort((a, b) => (b.ei - a.ei) || (b.pWin - a.pWin))[0];
      } else if (refXray && Array.isArray(refXray.weakSenses) && refXray.weakSenses.includes(targetAx)) {
        const offPool = covPool.filter(c => targetAx === "curvePreview" ? (c.brain.curvePreview < anchorBrain.curvePreview) : !c.brain[targetAx]);
        if (offPool.length > 0) {
          chosen = [...offPool].sort((a, b) => (b.ei - a.ei) || (b.pWin - a.pWin))[0];
          xrayGuide = `🩻 X-Ray พบ ${axisLabelsShort[targetAx]} เส้นจาง → ทดสอบปิด/ลดแกนนี้ทันที`;
        }
      }

      if (!chosen) {
        chosen = [...covPool].sort((a, b) => (b.ei - a.ei) || (b.pWin - a.pWin))[0];
      }

      const axLbl = axisLabelsShort[targetAx] || targetAx;
      const stepNum = Math.min(budgetTrials, effectiveDoneCount + 1);
      const isLastMissing = untestedActiveAxes.length === 1;
      heroPick = {
        ...chosen,
        role: `🧭 ขั้นที่ ${stepNum}/${budgetTrials}: กวาดแกน ${axLbl} (Δ1${isLastMissing ? " • ปิดครบทุกแกน!" : ""})`,
        stageKey: "screening",
        rationale: xrayGuide || `แยกปรับเฉพาะแกน ${axLbl} จากแชมป์เพียง 1 ค่า เพื่อให้ fANOVA วัดอิทธิพลได้ครบ ${coveredTotalCount + 1}/${activeAxes.length} แกนโดยไม่ปนสัญญาณ`,
        isTop1: true,
        isReplication: false
      };
      break;
    }
  }

  // STAGE 2: Post-Screening (All Active Axes 100% Covered!) -> Consensus Verify -> X-Ray Follow-up -> Tight Local Polish -> Mission Complete
  if (!heroPick && nTr > 0) {
    // 2A. Check Strict Consensus WR Brain (same locked-hidden grid as WR Analytics)
    const testedSigMap = new Map();
    timedTrials.forEach(tr => {
      const s = brainSigKey(tr.brain);
      const prev = testedSigMap.get(s);
      if (!prev || tr.pb < prev.pb) testedSigMap.set(s, tr);
    });
    const testedHiddenKeys = Array.from(new Set(timedTrials.map(t => t.brain.hiddenKey || "direct")));
    const strictCands = [];
    const seenStrict = new Set();
    for (const rays of rayOpts) {
      for (const fov of fovOpts) {
        for (const range of rangeOpts) {
          for (const curvePreview of crvOpts) {
            for (const speed of spdOpts) {
              for (const steering of steOpts) {
                for (const slip of slpOpts) {
                  for (const trackPos of uniqPosOpts) {
                    for (const hiddenKey of (testedHiddenKeys.length > 0 ? testedHiddenKeys : hlKeys)) {
                      const cb = {
                        rays, fov, range, curvePreview, speed, steering, slip, trackPos,
                        hiddenKey, hiddenLayers: keyToHiddenLayers(hiddenKey), hiddenLabel: hiddenKeyToLabel(hiddenKey)
                      };
                      cb.weights = calcWeightsForBrain(cb);
                      const s = brainSigKey(cb);
                      if (seenStrict.has(s)) continue;
                      seenStrict.add(s);
                      const gpP = predictGP(brainToFeatureVec(cb));
                      const mu = priorMean(cb) + gpP.muR;
                      const tpeS = tpeModel ? tpeModel.score(cb) : 0;
                      const testedMatch = testedSigMap.get(s) || null;
                      // Release 3.6.7: Conservative LCB penalty (0.50*std, uncapped) prevents GP from chasing RNG-level edge extrapolations
                      const extrapPen = testedMatch ? 0 : (gpP.std * 0.50);
                      const obj = mu + extrapPen - Math.max(-0.006, Math.min(0.006, tpeS * 0.0022));
                      strictCands.push({ brain: cb, mu, std: gpP.std, obj, testedMatch });
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    strictCands.sort((a, b) => a.obj - b.obj);
    const consensusTop = strictCands[0] || null;

    // 2A. If Strict Consensus WR Brain has NOT been tested yet AND predicts a meaningful gain (>= 0.015s outside RNG noise) -> Prescribe Consensus Verification!
    if (consensusTop && !consensusTop.testedMatch && !testedSigs.has(brainSigKey(consensusTop.brain)) && (bestPb - consensusTop.mu) >= 0.015) {
      const matchCand = cands.find(c => brainSigKey(c.brain) === brainSigKey(consensusTop.brain));
      if (matchCand) {
        const stepNum = effectiveDoneCount + 1;
        heroPick = {
          ...matchCand,
          role: `👑 ขั้นที่ ${stepNum}/${Math.max(budgetTrials, stepNum)}: ยืนยันสุดยอดสมอง WR (Consensus)`,
          stageKey: "verify",
          rationale: `กวาดข้อมูลครบทุกแกน (${activeAxes.length}/${activeAxes.length}) แล้ว! รันยืนยันสเปก Consensus ตัวเต็งนี้ 1 รอบเพื่อปลดเพดานความมั่นใจสูงสุด`,
          isTop1: true,
          isReplication: false
        };
      }
    }

    // 2B. Still within 10-trial budget -> Check X-Ray bottleneck follow-up on Champion, then Tight Local Polish
    if (!heroPick && effectiveDoneCount < budgetTrials && cands.length > 0) {
      let xrayFollow = null;
      let xrayFollowMsg = "";
      if (refXray) {
        if (refXray.hiddenState === "hot") {
          const up = loc1.filter(c => c.changedAxes[0] === "hidden" && hlSumOf(c.brain.hiddenKey) > anchorHlSum && c.pWin >= 35);
          if (up.length > 0) {
            xrayFollow = [...up].sort((a, b) => (hlSumOf(a.brain.hiddenKey) - hlSumOf(b.brain.hiddenKey)) || (b.pWin - a.pWin))[0];
            xrayFollowMsg = `🩻 X-Ray แชมป์ยังแน่นทุกโหนด (Hidden:hot) → ขยายนิวรอนต่ออีก 1 ขั้นเพื่อเช็กเพดาน WR`;
          }
        } else if (refXray.hiddenState === "dead") {
          const dn = loc1.filter(c => c.changedAxes[0] === "hidden" && hlSumOf(c.brain.hiddenKey) < anchorHlSum && c.pWin >= 35);
          if (dn.length > 0) {
            xrayFollow = [...dn].sort((a, b) => (hlSumOf(b.brain.hiddenKey) - hlSumOf(a.brain.hiddenKey)) || (b.pWin - a.pWin))[0];
            xrayFollowMsg = `🩻 X-Ray แชมป์ยังพบโหนดตาย → ตัดลดขนาด Hidden ลงอีก 1 ขั้น`;
          }
        } else if (refDeadRays.length > 0) {
          const dnR = loc1.filter(c => c.changedAxes[0] === "rays" && c.brain.rays < anchorBrain.rays && c.pWin >= 35);
          if (dnR.length > 0) {
            xrayFollow = [...dnR].sort((a, b) => (b.brain.rays - a.brain.rays) || (b.pWin - a.pWin))[0];
            xrayFollowMsg = `🩻 X-Ray แชมป์พบ Ray ดับ (${refDeadRays.map(n => "R" + n).join(", ")}) → ลด Rays เพื่อรีดน้ำหนักให้คลีนขึ้น`;
          }
        }
      }

      const stepNum = effectiveDoneCount + 1;
      if (xrayFollow) {
        heroPick = {
          ...xrayFollow,
          role: `🩻 ขั้นที่ ${stepNum}/${budgetTrials}: ปลดล็อกตาม X-Ray (Δ1)`,
          stageKey: "refine",
          rationale: xrayFollowMsg,
          isTop1: true,
          isReplication: false
        };
      } else {
        const tightPool = cands.filter(isTightLocal);
        const tightD1 = tightPool.filter(c => c.diffCount === 1);
        const bestAll = tightPool.length > 0 ? [...tightPool].sort((a, b) => (b.pWin - a.pWin) || (b.ei - a.ei))[0] : null;
        const bestD1 = tightD1.length > 0 ? [...tightD1].sort((a, b) => (b.pWin - a.pWin) || (b.ei - a.ei))[0] : bestAll;
        const chosenTight = (bestAll && bestD1 && (bestAll.pWin - bestD1.pWin <= 1.5)) ? bestD1 : bestAll;
        if (chosenTight && chosenTight.pWin >= 45 && (bestPb - chosenTight.mu) >= 0.010) {
          heroPick = {
            ...chosenTight,
            role: `🔬 ขั้นที่ ${stepNum}/${budgetTrials}: ขัดละเอียดใกล้แชมป์ (Local Δ${chosenTight.diffCount})`,
            stageKey: "refine",
            rationale: `เก็บครบทุกแกน (${activeAxes.length}/${activeAxes.length}) แล้ว — ใช้รอบที่เหลือขัดละเอียดเฉพาะโซนรอบแชมป์ (ไม่กระโดดข้ามค่าที่พิสูจน์แล้วว่าช้ากว่า)`,
            isTop1: true,
            isReplication: false
          };
        }
      }
    }

    // 2C. Mission Complete! Lock onto Verified Consensus / Champion for optional RNG Seed Replication
    if (!heroPick) {
      const winnerBrain = (consensusTop && consensusTop.testedMatch) ? consensusTop.brain : anchorBrain;
      heroPick = makeReplicationPick(
        winnerBrain,
        `🏆 ครบแผน ${effectiveDoneCount}/${budgetTrials} รอบ • ได้สุดยอดสมอง WR แล้ว!`,
        `เก็บข้อมูลครบทุกแกน (${activeAxes.length}/${activeAxes.length}) และยืนยันสุดยอดสมองแล้ว — ไม่ต้องเปลี่ยนสเปกเพิ่ม กดรันสเปกแชมป์ซ้ำเพื่อลุ้น Seed ใหม่ในโซน RNG หรือปิดจ๊อบสนามนี้ได้เลย`
      );
    }
  }

  // Safety fallback if cands was completely empty
  if (!heroPick) {
    heroPick = makeReplicationPick(
      anchorBrain,
      `🏆 ทดลองครบขอบเขตแล้ว • สเปกแชมป์ปัจจุบัน`,
      `ทดลองครบทุกสเปกในขอบเขตแล้ว — ใช้สเปกแชมป์นี้รันซ้ำหา Seed ใหม่ได้เลย`
    );
  }

  const picks = [heroPick];
  const autopilot = {
    stageKey: heroPick.stageKey || "refine",
    budgetTrials,
    effectiveDoneCount,
    activeAxesCount: activeAxes.length,
    coveredArchivedCount,
    coveredTotalCount,
    untestedCount: untestedActiveAxes.length,
    axisChecklist,
    anchorBrain,
    hasRefXray: !!refXray
  };

  return {
    nTrials: archivedTrials.length, excludedCnt, nTotalPoints: nTr, hasLivePreview: !!liveTrial, liveTrial,
    bestPb, bestTrial, rec, archivedTrials, timedTrials, tpeModel,
    priorMean, predictGP, autopilot,
    optDomains: { rays: rayOpts, fov: fovOpts, range: rangeOpts, curvePreview: crvOpts, speed: spdOpts, steering: steOpts, slip: slpOpts, trackPos: uniqPosOpts, hiddenKey: hlKeys },
    saturatedCnt, earlyStopCnt, mode: nTr > 0 ? (tpeModel ? "gp_tpe" : "gp") : "prior", picks
  };
}

// --- ARCHIVE ACTIONS (WITH CHRONOLOGICAL TRIAL NUM + FULL TELEMETRY) ---
function archiveCurrentRunAndReset() {
  const r = lastRec || computeRecommendation();
  const tid = r.track.id;
  const allLogs = loadLogsForId(tid);
  const modelLogs = allLogs
    .filter(l => (l.model || "Virgil") === currentModel)
    .sort((a, b) => a.gen - b.gen);

  if (modelLogs.length === 0) {
    showToast(`ยังไม่มี Run Log ของ ${currentModel} ให้เก็บเข้าคลัง`);
    return;
  }

  const ab = getEffectiveActualBrain(r.track, currentModel);
  const timed = modelLogs.filter(l => l.time > 0 && !l.dnf);
  let pb = null, pbGen = null;
  timed.forEach(l => {
    if (pb === null || l.time < pb) { pb = l.time; pbGen = l.gen; }
  });
  const earlyTimed = timed.filter(l => l.gen <= 30);
  const earlyTime = earlyTimed.length > 0 ? Math.min(...earlyTimed.map(l => l.time)) : null;
  const maxGen = Math.max(...modelLogs.map(l => Number(l.gen) || 0));

  let maxStag = 0, dnfCount = 0;
  modelLogs.forEach(l => {
    const stg = Number(l.stag) || 0;
    if (stg > maxStag) maxStag = stg;
    if (l.dnf || !l.time || l.time <= 0) dnfCount++;
  });
  const shockCount = countShockBlocks(modelLogs).count;
  const endStag = Number(modelLogs[modelLogs.length - 1].stag) || 0;
  const dnfRatio = Number((dnfCount / Math.max(1, modelLogs.length)).toFixed(2));

  const existingTrials = loadTrialsForId(tid);
  const sameModelTrials = existingTrials.filter(t => (t.model || "Virgil") === currentModel);
  const maxTrialNum = sameModelTrials.reduce((mx, t, i) => Math.max(mx, Number(t.trialNum) || (i + 1)), 0);
  const nextTrialNum = maxTrialNum + 1;
  const bestArchBefore = sameModelTrials.filter(t => t.pb && t.pb > 0).reduce((mn, t) => Math.min(mn, t.pb), Infinity);

  let stopReason = "normal";
  if (!pb || pb <= 0) stopReason = "dnf_only";
  else if (r.targetSec && pb <= r.targetSec + 0.005) stopReason = "target_hit";
  else if (shockCount >= 2 || endStag >= 25 || (!r.isLivePreview && r.feedback && r.feedback.shockExhausted) || (shockCount >= 1 && endStag >= 20 && bestArchBefore < Infinity && pb >= bestArchBefore - 0.004)) stopReason = "saturated";
  else if (maxGen < 45 && shockCount === 0 && endStag < 15) stopReason = "early_stop";

  const tagCounts = {};
  const notes = [];
  modelLogs.forEach(l => {
    if (Array.isArray(l.tags)) l.tags.forEach(t => { tagCounts[t] = (tagCounts[t] || 0) + 1; });
    if (l.comment) notes.push(l.comment);
  });
  const topTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);

  const compactPoints = modelLogs.map(l => ({
    g: l.gen,
    t: l.time || 0,
    d: !!(l.dnf || !l.time || l.time <= 0),
    r: l.recParams ? l.recParams.rate : 0,
    s: l.recParams ? l.recParams.strength : 0,
    c: l.recParams ? l.recParams.crossover : 0,
    p: l.phaseKey || "p1"
  }));

  const trial = {
    id: `trl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    trialNum: nextTrialNum,
    createdAt: new Date().toISOString(),
    model: currentModel,
    brain: {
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
      weights: ab.weights
    },
    pop: r.effectivePop,
    maxGen,
    pb,
    pbGen,
    earlyTime,
    shockCount,
    maxStag,
    endStag,
    dnfCount,
    dnfRatio,
    stopReason,
    finishedCount: timed.length,
    totalLogs: modelLogs.length,
    topTags,
    points: compactPoints,
    rawLogs: modelLogs.map(l => JSON.parse(JSON.stringify(l))),
    trackMeta: { name: r.track.name, mode: r.track.mode, dist: r.track.dist, gold: r.refGold, target: r.targetSec },
    xray: (typeof hasPendingXrayData === "function" && hasPendingXrayData() && typeof isXrayEligibleForLab === "function" && isXrayEligibleForLab(pendingBrainXray, ab)) ? JSON.parse(JSON.stringify(pendingBrainXray)) : null,
    note: notes.slice(-1)[0] || ""
  };

  saveUndoSnapshot(`ก่อนเก็บสมอง #${nextTrialNum} (${trial.brain.weights}w) เข้าคลัง`);
  existingTrials.unshift(trial);
  saveTrialsForId(tid, existingTrials);
  if (trial.xray && typeof clearPendingXray === "function") clearPendingXray(true);

  const remainingLogs = allLogs.filter(l => (l.model || "Virgil") !== currentModel);
  saveLogsForId(tid, remainingLogs);

  trainingStarted = false;
  waitingForCheckpoint = false;
  lastAppliedParams = null;
  prevAppliedParams = null;
  lastLoggedFix = null;
  autoStagEnabled = true;
  const aBtn = document.getElementById("autoStagBtn");
  if (aBtn) aBtn.classList.add("on");
  document.getElementById("genInput").value = 0;
  document.getElementById("timeInput").value = "";
  document.getElementById("stagInput").value = 0;
  runStatus = "finished";
  syncRunStatusUi();
  selectedObsTags = [];
  obsCommentText = "";
  const cEl = document.getElementById("obsCommentInput");
  if (cEl) cEl.value = "";
  renderObsUi();
  phaseOverride = "auto";
  phaseOverrideAutoRelease = false;
  ["auto", "p1", "p2", "p3", "shock"].forEach(id => {
    const tab = document.getElementById("tab_" + id);
    if (tab) tab.classList.toggle("active", id === "auto");
  });

  saveDraftState();
  updateConsole();
  showToast(`📦 เก็บสมองลองที่ #${nextTrialNum} (${trial.brain.weights}w • PB ${pb ? fmtTime(pb) : "DNF"}) เข้าคลังแล้ว!`);
  scheduleGistAutoSync();
}

function toggleManualTrialForm(force) {
  const el = document.getElementById("manualTrialForm");
  if (!el) return;
  const open = typeof force === "boolean" ? force : !el.classList.contains("open");
  el.classList.toggle("open", open);
  if (open) {
    const r = lastRec || computeRecommendation();
    const ab = getEffectiveActualBrain(r.track, currentModel);
    const ph = parseHiddenKey(ab.hiddenKey);
    document.getElementById("mtRays").value = ab.rays;
    document.getElementById("mtFov").value = ab.fov;
    document.getElementById("mtRange").value = ab.range;
    document.getElementById("mtCurve").value = ab.curvePreview;
    document.getElementById("mtLayerMode").value = ph.mode;
    document.getElementById("mtL1").value = ph.l1;
    document.getElementById("mtL2").value = ph.l2;
    onManualTrialLayerChange();
    document.getElementById("mtSpd").checked = !!ab.speed;
    document.getElementById("mtStr").checked = !!ab.steering;
    document.getElementById("mtSlp").checked = !!ab.slip;
    document.getElementById("mtPos").checked = !!ab.trackPos;
    document.getElementById("mtPb").value = "";
    document.getElementById("mtShocks").value = "1";
    document.getElementById("mtMaxStag").value = "20";
    document.getElementById("mtStopReason").value = "normal";
    document.getElementById("mtNote").value = "";
    document.getElementById("mtPb").focus();
  }
}

function onManualTrialLayerChange() {
  const m = parseInt(document.getElementById("mtLayerMode").value, 10) || 0;
  document.getElementById("mtL1Wrap").style.display = m >= 1 ? "block" : "none";
  document.getElementById("mtL2Wrap").style.display = m >= 2 ? "block" : "none";
}

function saveManualTrial() {
  const r = lastRec || computeRecommendation();
  const rawPb = (document.getElementById("mtPb").value || "").trim();
  const isDnf = rawPb === "" || rawPb.toLowerCase() === "dnf" || rawPb === "0";
  const pbSec = isDnf ? null : parseTime(rawPb);
  if (!isDnf && (!pbSec || pbSec <= 0)) {
    showToast("รูปแบบเวลา PB ไม่ถูกต้อง (เช่น 6.49 หรือ 0:06.49 หรือพิมพ์ DNF)");
    return;
  }
  const modeVal = parseInt(document.getElementById("mtLayerMode").value, 10) || 0;
  const l1Val = Math.min(24, Math.max(1, parseInt(document.getElementById("mtL1").value, 10) || 6));
  const l2Val = Math.min(24, Math.max(1, parseInt(document.getElementById("mtL2").value, 10) || 8));
  const hk = buildHiddenKey(modeVal, l1Val, l2Val);
  const brainObj = {
    rays: Math.max(1, Math.min(21, parseInt(document.getElementById("mtRays").value, 10) || 7)),
    fov: Math.max(30, Math.min(360, parseInt(document.getElementById("mtFov").value, 10) || 115)),
    range: Math.max(50, Math.min(500, parseInt(document.getElementById("mtRange").value, 10) || 200)),
    curvePreview: Math.max(0, Math.min(3, parseInt(document.getElementById("mtCurve").value, 10) || 0)),
    speed: !!document.getElementById("mtSpd").checked,
    steering: !!document.getElementById("mtStr").checked,
    slip: !!document.getElementById("mtSlp").checked,
    trackPos: !!document.getElementById("mtPos").checked,
    hiddenKey: hk,
    hiddenLabel: hiddenKeyToLabel(hk)
  };
  brainObj.weights = calcWeightsForBrain(brainObj);
  const pbGen = Math.max(0, parseInt(document.getElementById("mtPbGen").value, 10) || 0);
  const maxGen = Math.max(pbGen, parseInt(document.getElementById("mtMaxGen").value, 10) || pbGen);
  const shockCount = Math.max(0, parseInt(document.getElementById("mtShocks").value, 10) || 0);
  const maxStag = Math.max(0, parseInt(document.getElementById("mtMaxStag").value, 10) || 0);
  const stopReason = isDnf ? "dnf_only" : (document.getElementById("mtStopReason").value || "normal");
  const note = (document.getElementById("mtNote").value || "").trim();

  const trials = loadTrialsForId(r.track.id);
  const sameModel = trials.filter(t => (t.model || "Virgil") === currentModel);
  const nextTrialNum = sameModel.reduce((mx, t, i) => Math.max(mx, Number(t.trialNum) || (i + 1)), 0) + 1;

  const trial = {
    id: `trl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    trialNum: nextTrialNum,
    createdAt: new Date().toISOString(),
    model: currentModel,
    brain: brainObj,
    pop: r.effectivePop,
    maxGen,
    pb: pbSec,
    pbGen: pbSec ? pbGen : null,
    earlyTime: (pbSec && pbGen <= 30) ? pbSec : null,
    shockCount,
    maxStag,
    endStag: maxStag,
    dnfCount: isDnf ? 1 : 0,
    dnfRatio: isDnf ? 1 : 0,
    stopReason,
    finishedCount: pbSec ? 1 : 0,
    totalLogs: 1,
    topTags: [],
    points: pbSec ? [{ g: pbGen || 10, t: pbSec, d: false, r: 0, s: 0, c: 0, p: "p3" }] : [],
    note: note || "บันทึกผลเก่า"
  };

  trials.unshift(trial);
  saveTrialsForId(r.track.id, trials);
  toggleManualTrialForm(false);
  updateConsole();
  showToast(`💾 เพิ่มผลทดลอง #${nextTrialNum} (${brainObj.weights}w • ${pbSec ? fmtTime(pbSec) : "DNF"}) แล้ว!`);
  scheduleGistAutoSync();
}

function applyBrainSpecToConsole(brainObj, labelMsg) {
  if (!brainObj) return;
  actualBrainCustom = {
    rays: brainObj.rays,
    fov: brainObj.fov,
    range: brainObj.range,
    curvePreview: brainObj.curvePreview,
    speed: !!brainObj.speed,
    steering: !!brainObj.steering,
    slip: !!brainObj.slip,
    trackPos: !!brainObj.trackPos,
    hiddenKey: brainObj.hiddenKey || "direct"
  };
  const wVal = calcWeightsForBrain(actualBrainCustom);
  document.getElementById("weightsInput").value = String(wVal);
  saveDraftState();
  updateConsole();
  showToast(labelMsg || `⚡ โหลดสเปก ${wVal}w เข้าช่องสมองใช้จริงแล้ว!`);
}

function scrollToExperimentLab() {
  switchView("lab");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function applyBayesianCandidate(idx, autoArchiveFirst) {
  if (!lastBayesianCands || !lastBayesianCands[idx]) return;
  const cand = lastBayesianCands[idx];
  const pickedBrain = { ...cand.brain };
  if (autoArchiveFirst) {
    archiveCurrentRunAndReset();
  }
  const msg = cand.isReplication
    ? `🔁 โหลดสเปกแชมป์ ${pickedBrain.weights}w (${pickedBrain.hiddenLabel}) พร้อมเริ่ม Gen 0 หา Seed ใหม่!`
    : (autoArchiveFirst
      ? `📦 เก็บรอบเก่าเข้าคลัง + โหลดสเปก Autopilot ${pickedBrain.weights}w (${pickedBrain.hiddenLabel}) พร้อมเริ่ม Gen 0!`
      : `⚡ โหลดสเปก Autopilot (${pickedBrain.weights}w • ${pickedBrain.hiddenLabel}) เข้าหน้า Tuning แล้ว!`);
  applyBrainSpecToConsole(pickedBrain, msg);
  switchView("console");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function applyArchivedTrialBrain(trialId) {
  const r = lastRec || computeRecommendation();
  const tr = loadTrialsForId(r.track.id).find(x => x.id === trialId);
  if (!tr || !tr.brain) return;
  applyBrainSpecToConsole(tr.brain, `🎯 โหลดสเปกจากคลังทดลอง (${tr.brain.weights}w) แล้ว!`);
  switchView("console");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function resumeArchivedTrial(trialId) {
  const r = lastRec || computeRecommendation();
  const tid = r.track.id;
  const tr = loadTrialsForId(tid).find(x => x.id === trialId);
  if (!tr || !tr.brain) return;

  const allLogs = loadLogsForId(tid);
  const curModelLogs = allLogs.filter(l => (l.model || "Virgil") === currentModel);
  if (curModelLogs.length > 0) {
    if (!window.confirm(`ดึงสมอง ${tr.brain.weights}w (PB ${tr.pb ? fmtTime(tr.pb) : "DNF"}) กลับมารันต่อแทน Active Run ปัจจุบัน (${curModelLogs.length} รอบ) ใช่หรือไม่?\n\n(ระบบจะสำรอง Undo ให้อัตโนมัติ)`)) return;
  }
  saveUndoSnapshot(`ก่อนดึงสมอง ${tr.brain.weights}w กลับมารันต่อ`);

  // Reconstruct full lossless logs (prefer rawLogs, fallback cleanly to points for pre-3.0 trials)
  let restoredLogs = [];
  if (Array.isArray(tr.rawLogs) && tr.rawLogs.length > 0) {
    restoredLogs = tr.rawLogs.map(l => JSON.parse(JSON.stringify(l)));
  } else if (Array.isArray(tr.points) && tr.points.length > 0) {
    let bestSoFar = Infinity, bestG = 0;
    restoredLogs = tr.points.map(pt => {
      const isD = !!(pt.d || !pt.t || pt.t <= 0);
      let stg = 0;
      if (!isD && pt.t < bestSoFar - 0.005) { bestSoFar = pt.t; bestG = pt.g; }
      else if (bestSoFar < Infinity) { stg = Math.max(0, pt.g - bestG); }
      return {
        gen: pt.g, model: tr.model || currentModel, weights: tr.brain.weights,
        time: isD ? 0 : pt.t, dnf: isD, stag: stg, phaseKey: pt.p || "p3",
        tags: [], escalatedTags: [], comment: "",
        recParams: { rate: pt.r || 0, strength: pt.s || 0, crossover: pt.c || 0, elites: 1, progress: 0, finish: 2, lap: 10, speed: 0, survival: 0, smooth: 0, center: 0, wall: 0.5, road: 0 },
        prevParams: null,
        summary: `Restored | R:${pt.r || 0}% S:${Number(pt.s || 0).toFixed(2)} C:${pt.c || 0}%`
      };
    });
  }

  const otherModelLogs = allLogs.filter(l => (l.model || "Virgil") !== currentModel);
  const mergedLogs = [...otherModelLogs, ...restoredLogs].sort((a, b) => a.gen - b.gen);
  saveLogsForId(tid, mergedLogs);

  applyBrainSpecToConsole(tr.brain);
  if (tr.pop > 0) {
    const pEl = document.getElementById("popInput");
    if (pEl) pEl.value = String(tr.pop);
  }
  hydrateCoachFromModelLogs(tid, currentModel);
  saveDraftState();
  updateConsole();
  switchView("console");
  window.scrollTo({ top: 0, behavior: "smooth" });
  showToast(`↩️ ดึงสมอง ${tr.brain.weights}w (${restoredLogs.length} รอบ) กลับมารันต่อแล้ว!`);
  scheduleGistAutoSync();
}

function toggleTrialExclude(trialId) {
  const r = lastRec || computeRecommendation();
  const all = loadTrialsForId(r.track.id);
  const idx = all.findIndex(x => x.id === trialId);
  if (idx < 0) return;
  const nextVal = !all[idx].excludedFromLab;
  all[idx] = { ...all[idx], excludedFromLab: nextVal };
  saveTrialsForId(r.track.id, all);
  updateConsole();
  const w = (all[idx].brain && all[idx].brain.weights) || "?";
  showToast(nextVal
    ? `🚫 เว้นสมอง ${w}w ออกจากการคำนวณ GP/fANOVA แล้ว (ยังเก็บประวัติไว้ครบ)`
    : `✅ นำสมอง ${w}w กลับมาร่วมคำนวณ GP/fANOVA แล้ว!`);
  scheduleGistAutoSync();
}

function deleteArchivedTrial(trialId) {
  const r = lastRec || computeRecommendation();
  const target = loadTrialsForId(r.track.id).find(x => x.id === trialId);
  if (!target) return;
  const w = (target.brain && target.brain.weights) || "?";
  if (!window.confirm(`ลบผลการทดลองสมอง ${w}w (PB ${target.pb ? fmtTime(target.pb) : "DNF"}) ออกจากคลังใช่หรือไม่?\n\n(ระบบจะสำรอง Undo ให้อัตโนมัติ)`)) return;
  saveUndoSnapshot(`ก่อนลบผลทดลอง ${w}w`);
  const next = loadTrialsForId(r.track.id).filter(x => x.id !== trialId);
  saveTrialsForId(r.track.id, next);
  updateConsole();
  showToast("ลบรายการทดลองออกจากคลังแล้ว (กด ↩️ กู้คืนล่าสุด ได้)");
  scheduleGistAutoSync();
}

function renderConvergenceChart(r, enriched) {
  const box = document.getElementById("boConvergenceBox");
  const svg = document.getElementById("boConvergenceChart");
  const sumEl = document.getElementById("boConvergenceSummary");
  if (!box || !svg) return;

  const list = enriched.chronoList || [];
  const timed = list.filter(m => m.trial.pb && m.trial.pb > 0);
  if (timed.length === 0) {
    box.style.display = "none";
    return;
  }
  box.style.display = "flex";

  const firstPb = timed[0].trial.pb;
  const bestMeta = timed.reduce((a, b) => (b.trial.pb < a.trial.pb ? b : a), timed[0]);
  const totalDrop = Math.max(0, firstPb - bestMeta.trial.pb);
  if (sumEl) {
    sumEl.textContent = `ลองที่ #1 (${fmtTime(firstPb)}) → แชมป์ #${bestMeta.displayNum} (${fmtTime(bestMeta.trial.pb)}) | ลดรวม -${totalDrop.toFixed(2)}s • ทุบ PB ${enriched.pbBreaks}/${timed.length} ครั้ง`;
  }

  const W = 800, H = 110, padX = 36, padY = 18;
  const n = list.length;
  const xOf = idx => n === 1 ? W / 2 : padX + (idx / (n - 1)) * (W - padX * 2);

  const allTimes = timed.map(m => m.trial.pb).concat([r.refGold, r.targetSec].filter(v => v && v > 0));
  const minT = Math.min(...allTimes) - 0.04;
  const maxT = Math.max(...allTimes) + 0.04;
  const rangeT = Math.max(0.08, maxT - minT);
  const yOf = t => H - padY - ((maxT - t) / rangeT) * (H - padY * 2);

  const halo = `paint-order="stroke" stroke="#0B1220" stroke-width="3" stroke-linejoin="round" font-weight="700"`;
  let out = "";

  // Reference lines: Gold & Target
  const goldY = yOf(r.refGold);
  out += `<line x1="${padX}" y1="${goldY.toFixed(1)}" x2="${W - padX}" y2="${goldY.toFixed(1)}" stroke="#F59E0B" stroke-width="1.2" stroke-dasharray="5,4" opacity="0.8"/>`;
  out += `<text x="${W - padX}" y="${Math.max(12, goldY - 3).toFixed(1)}" fill="#F59E0B" font-size="10" text-anchor="end" ${halo}>Gold ${fmtTime(r.refGold)}</text>`;
  if (Math.abs(r.targetSec - r.refGold) > 0.01) {
    const fastY = yOf(r.targetSec);
    out += `<line x1="${padX}" y1="${fastY.toFixed(1)}" x2="${W - padX}" y2="${fastY.toFixed(1)}" stroke="#22D3EE" stroke-width="1.2" stroke-dasharray="4,3" opacity="0.8"/>`;
    out += `<text x="${padX + 2}" y="${Math.min(H - 4, fastY + 11).toFixed(1)}" fill="#22D3EE" font-size="10" text-anchor="start" ${halo}>⚡ เป้า ${fmtTime(r.targetSec)}</text>`;
  }

  // Raw trial PB connector (faint dashed slate)
  const rawPts = [];
  const bestStepPts = [];
  list.forEach((m, idx) => {
    const x = xOf(idx);
    if (m.trial.pb && m.trial.pb > 0) {
      rawPts.push(`${x.toFixed(1)},${yOf(m.trial.pb).toFixed(1)}`);
    }
    if (m.runningBest !== null) {
      const yB = yOf(m.runningBest);
      if (bestStepPts.length > 0) {
        const prevY = bestStepPts[bestStepPts.length - 1].split(",")[1];
        bestStepPts.push(`${x.toFixed(1)},${prevY}`);
      }
      bestStepPts.push(`${x.toFixed(1)},${yB.toFixed(1)}`);
    }
  });

  if (rawPts.length > 1) {
    out += `<polyline fill="none" stroke="#64748B" stroke-width="1.4" stroke-dasharray="3,3" points="${rawPts.join(" ")}" />`;
  }
  if (bestStepPts.length > 1) {
    out += `<polyline fill="none" stroke="#10B981" stroke-width="2.6" points="${bestStepPts.join(" ")}" />`;
  }

  // Dots & labels for each chronological trial #1, #2, #3...
  list.forEach((m, idx) => {
    const x = xOf(idx);
    const w = (m.trial.brain && m.trial.brain.weights) || "?";
    if (m.trial.pb && m.trial.pb > 0) {
      const y = yOf(m.trial.pb);
      const col = m.pbRank === 1 ? "#FACC15" : (m.brokePb ? "#10B981" : "#38BDF8");
      out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${m.pbRank === 1 ? 5.5 : 4.2}" fill="${col}" stroke="#0B1220" stroke-width="1.4"><title>ลองที่ #${m.displayNum} (${w}w): PB ${fmtTime(m.trial.pb)} @G${m.trial.pbGen || 0}</title></circle>`;
      out += `<text x="${x.toFixed(1)}" y="${Math.max(12, y - 8).toFixed(1)}" fill="${col}" font-size="10" text-anchor="middle" ${halo}>#${m.displayNum} ${fmtTime(m.trial.pb)}</text>`;
    } else {
      out += `<text x="${x.toFixed(1)}" y="${(H - 22).toFixed(1)}" fill="#EF4444" font-size="10" text-anchor="middle" ${halo}>#${m.displayNum} DNF</text>`;
    }
    out += `<text x="${x.toFixed(1)}" y="${(H - 4).toFixed(1)}" fill="#94A3B8" font-size="9.5" text-anchor="middle">#${m.displayNum} (${w}w)</text>`;
  });

  svg.innerHTML = out;
}

function copyExperimentLabReport() {
  const r = lastRec || computeRecommendation();
  const trials = loadTrialsForId(r.track.id).filter(t => (t.model || "Virgil") === currentModel);
  const enriched = enrichTrialsChronology(trials);
  const bo = runBayesianBrainOptimizer(r);
  const exclNote = bo.excludedCnt > 0 ? ` • เว้นไว้ ${bo.excludedCnt}` : "";
  const lines = [
    `### 🧪 Experiment Lab & 9D Trust-Region GP: ${r.track.name} (${currentModel}) • Console ${APP_VERSION}`,
    `- Archived Trials: ${bo.nTrials}/${trials.length} ใช้งานจริง (ตันจริง/เป้า ${bo.saturatedCnt} • หยุดก่อน ${bo.earlyStopCnt}${exclNote}) | Best PB: ${bo.nTrials > 0 ? fmtTime(bo.bestPb) : "-"} | Gold: ${fmtTime(r.refGold)}`,
    "",
    `#### 🤖 Autopilot Next Brain (1-Card DOE):`
  ];
  bo.picks.forEach((p, i) => {
    lines.push(`${i + 1}. [${p.role}] ${formatBrainLine(p.brain)} → Pred ${fmtTime(p.mu)} ± ${p.std.toFixed(2)}s (P(beat)=${p.pWin.toFixed(0)}%) • ${p.diffNote}`);
  });
  if (enriched.chronoList.length > 0) {
    lines.push("", `#### Chronological Trials (#1 → #${enriched.chronoList.length}):`);
    enriched.chronoList.forEach(m => {
      const tr = m.trial;
      const stopR = inferTrialStopReason(tr, r.targetSec);
      const champTag = tr.excludedFromLab ? " [🚫 เว้นจาก Lab]" : (m.pbRank === 1 ? " [👑 แชมป์]" : "");
      const xTxt = (typeof formatXraySummaryText === "function" && tr.xray) ? formatXraySummaryText(tr.xray) : "";
      lines.push(`- ลองที่ #${m.displayNum}${champTag}: ${formatBrainLine(tr.brain)} | PB ${tr.pb ? fmtTime(tr.pb) + " @G" + tr.pbGen : "DNF"} | Early≤30G ${tr.earlyTime ? fmtTime(tr.earlyTime) : "-"} | MaxGen ${tr.maxGen} | Shocks ${tr.shockCount || 0} | MaxStag ${tr.maxStag || 0} | Status ${stopR}${xTxt ? " | X-Ray:" + xTxt : ""}${tr.note ? " | " + tr.note : ""}`);
    });
  }
  copyText(lines.join("\n"), "📋 คัดลอกรายงาน Lab ทดลองสมอง & พัฒนาการข้ามสมองแล้ว!");
}

// =========================================================================
// RELEASE 3.0: TPE (OPTUNA-STYLE PARZEN ESTIMATOR) + FUNCTIONAL ANOVA
// PROGRESSIVE 3-STAGE WR BRAIN ANALYTICS & CONSENSUS ULTIMATE WR BRAIN
// =========================================================================
function buildTpeModel(timedTrials) {
  const sorted = [...timedTrials].sort((a, b) => a.pb - b.pb);
  const n = sorted.length;
  const nGood = Math.max(2, Math.min(n - 2, Math.ceil(n * 0.28)));
  const good = sorted.slice(0, nGood).map(t => t.brain);
  const bad = sorted.slice(nGood).map(t => t.brain);

  const contAxes = [
    { get: b => Number(b.rays) || 7, bw: 1.6, lo: 3, hi: 11 },
    { get: b => Number(b.fov) || 115, bw: 8.5, lo: 60, hi: 135 },
    { get: b => Number(b.range) || 200, bw: 22, lo: 100, hi: 300 },
    { get: b => Number(b.curvePreview) || 0, bw: 0.65, lo: 0, hi: 3 },
    { get: b => { const hl = keyToHiddenLayers(b.hiddenKey); return Math.log2(1 + hl.reduce((a, c) => a + c, 0) + (hl.length >= 2 ? 8 : 0)); }, bw: 0.55, lo: 0, hi: 5.3 }
  ];
  const binAxes = ["speed", "steering", "slip", "trackPos"];

  const kdeDensity = (val, arr, getFn, bw, span) => {
    if (!arr.length) return 1 / Math.max(1, span);
    let sum = 0;
    for (const item of arr) {
      const z = (val - getFn(item)) / bw;
      sum += Math.exp(-0.5 * z * z) / (bw * Math.sqrt(2 * Math.PI));
    }
    return (sum / arr.length) + (0.06 / Math.max(1, span));
  };

  return {
    nGood,
    nBad: bad.length,
    score(candBrain) {
      let logRatio = 0;
      for (const ax of contAxes) {
        const v = ax.get(candBrain);
        const span = ax.hi - ax.lo;
        const l = kdeDensity(v, good, ax.get, ax.bw, span);
        const g = kdeDensity(v, bad, ax.get, ax.bw, span);
        logRatio += Math.log(Math.max(1e-6, l) / Math.max(1e-6, g));
      }
      for (const k of binAxes) {
        const on = !!candBrain[k];
        const gHit = good.filter(b => !!b[k] === on).length;
        const bHit = bad.filter(b => !!b[k] === on).length;
        const pG = (gHit + 0.5) / (good.length + 1.0);
        const pB = (bHit + 0.5) / (bad.length + 1.0);
        logRatio += Math.log(pG / pB);
      }
      return Math.max(-3.0, Math.min(3.0, logRatio));
    }
  };
}

const WR_PARAM_META = [
  { key: "hiddenKey",    label: "Hidden Layers", fmt: v => hiddenKeyToLabel(v) },
  { key: "fov",          label: "Field of View", fmt: v => `${v}°` },
  { key: "rays",         label: "Distance Rays", fmt: v => `${v} Rays` },
  { key: "curvePreview", label: "Curve Preview", fmt: v => `Curve ${v}` },
  { key: "range",        label: "Ray Range",     fmt: v => `${v} studs` },
  { key: "speed",        label: "Speed Sense",   fmt: v => v ? "ON" : "OFF" },
  { key: "steering",     label: "Steering Sense",fmt: v => v ? "ON" : "OFF" },
  { key: "slip",         label: "Slip Sense",    fmt: v => v ? "ON" : "OFF" },
  { key: "trackPos",     label: "Track Position",fmt: v => v ? "ON" : "OFF" }
];

function computeWrBrainAnalytics(r, bo) {
  const archived = (bo && Array.isArray(bo.archivedTrials)) ? bo.archivedTrials : [];
  const timedArch = archived.filter(t => t.pb && t.pb > 0 && t.brain && !t.excludedFromLab);
  const excludedCnt = (bo && Number(bo.excludedCnt)) || 0;
  const nArch = timedArch.length;
  const stage = nArch >= 8 ? 3 : (nArch >= 5 ? 2 : 1);
  const anchorB = (bo && bo.bestTrial && bo.bestTrial.brain) ? bo.bestTrial.brain : (bo ? bo.rec : getRecommendedBrainObj(r.track, currentModel));

  // Build background sample set of realistic brain configs (observed + baseline) for marginalization (fANOVA)
  const bgSamples = [];
  timedArch.forEach(t => bgSamples.push(t.brain));
  if (bo && bo.rec) bgSamples.push(bo.rec);
  const domains = (bo && bo.optDomains) ? bo.optDomains : {};

  const paramStats = WR_PARAM_META.map(meta => {
    const k = meta.key;
    const obsMap = new Map();
    timedArch.forEach(tr => {
      const rawV = tr.brain[k];
      const normV = (k === "speed" || k === "steering" || k === "slip" || k === "trackPos")
        ? !!rawV
        : (k === "hiddenKey" ? (rawV || "direct") : Number(rawV));
      if (!obsMap.has(normV)) obsMap.set(normV, []);
      obsMap.get(normV).push(tr.pb);
    });
    const testedVals = Array.from(obsMap.keys());
    const isVaried = testedVals.length >= 2;
    const legalDom = domains[k] || [];
    const isTrackActive = legalDom.length >= 2 || isVaried;
    const domVals = Array.from(new Set([...legalDom, ...testedVals]));

    // Marginal Partial Dependence over bgSamples using the fitted 9D GP surrogate
    const valueProfiles = domVals.map(val => {
      let predSum = 0, stdSum = 0;
      if (bo && bo.priorMean && bo.predictGP && bgSamples.length > 0) {
        for (const bg of bgSamples) {
          const probe = { ...bg, [k]: val };
          probe.hiddenLayers = keyToHiddenLayers(probe.hiddenKey);
          probe.weights = calcWeightsForBrain(probe);
          const pm = bo.priorMean(probe);
          const gp = bo.predictGP(brainToFeatureVec(probe));
          predSum += (pm + gp.muR);
          stdSum += gp.std;
        }
      }
      const predMean = bgSamples.length > 0 ? (predSum / bgSamples.length) : (bo ? bo.bestPb : r.refGold);
      const predStd = bgSamples.length > 0 ? (stdSum / bgSamples.length) : 0.05;
      const obsTimes = obsMap.get(val) || [];
      const obsBest = obsTimes.length > 0 ? Math.min(...obsTimes) : null;
      const obsMean = obsTimes.length > 0 ? (obsTimes.reduce((a, b) => a + b, 0) / obsTimes.length) : null;
      return { val, predMean, predStd, obsBest, obsMean, obsCount: obsTimes.length };
    });

    // Functional ANOVA variance across tested values ONLY (never inflate importance for untested knobs!)
    const testedProfiles = valueProfiles.filter(p => p.obsCount > 0);
    let rawVar = 0;
    let effectSpan = 0;
    let bestProf = valueProfiles[0] || null;
    let testedBestProf = testedProfiles.length > 0 ? [...testedProfiles].sort((a, b) => a.predMean - b.predMean)[0] : null;
    let sweetSource = "prior"; // "verified" | "extrapolated" | "prior"
    let worstTestedProf = null;

    if (isVaried && testedProfiles.length >= 2) {
      const meanAll = testedProfiles.reduce((a, p) => a + p.predMean, 0) / testedProfiles.length;
      rawVar = testedProfiles.reduce((a, p) => a + Math.pow(p.predMean - meanAll, 2), 0) / testedProfiles.length;
      const sortedT = [...testedProfiles].sort((a, b) => a.predMean - b.predMean);
      effectSpan = Math.max(0, sortedT[sortedT.length - 1].predMean - sortedT[0].predMean);
      worstTestedProf = sortedT[sortedT.length - 1];
    }

    // Release 3.5.3: Zero Prior Hallucination in Sweet Spots!
    // - Untested / unvaried axes stay locked to their observed value (tagged "prior") — never jump to an untested Prior guess (e.g. Range 240)!
    // - Hidden Layers ALWAYS pick from actually tested topologies (never hallucinate untested 1L(4) into Sweet Spot)!
    if (!isVaried) {
      bestProf = testedBestProf || valueProfiles[0] || null;
      sweetSource = "prior";
    } else if (k === "hiddenKey") {
      bestProf = testedBestProf || valueProfiles[0] || null;
      sweetSource = "verified";
    } else if (valueProfiles.length > 0) {
      const globalBest = [...valueProfiles].sort((a, b) => a.predMean - b.predMean)[0];
      if (stage >= 3 && globalBest && testedBestProf && globalBest.obsCount === 0 && (testedBestProf.predMean - globalBest.predMean) >= Math.max(0.012, globalBest.predStd * 0.50)) {
        bestProf = globalBest;
        sweetSource = "extrapolated";
      } else {
        bestProf = testedBestProf || globalBest;
        sweetSource = (bestProf && bestProf.obsCount > 0) ? "verified" : "extrapolated";
      }
    }

    return {
      key: k,
      label: meta.label,
      fmt: meta.fmt,
      testedCount: testedVals.length,
      testedVals,
      isVaried,
      isTrackActive,
      rawVar,
      effectSpan,
      importancePct: 0,
      bestProf,
      testedBestProf,
      sweetSource,
      worstTestedProf,
      valueProfiles
    };
  });

  const totalVar = paramStats.reduce((a, p) => a + p.rawVar, 0);
  paramStats.forEach(p => {
    p.importancePct = (p.isVaried && totalVar > 1e-10) ? Math.round((p.rawVar / totalVar) * 100) : 0;
  });
  // Ensure varied importance sums cleanly to 100% if any variance exists
  const variedParams = paramStats.filter(p => p.isVaried);
  const pctSum = variedParams.reduce((a, p) => a + p.importancePct, 0);
  if (variedParams.length > 0 && pctSum > 0 && pctSum !== 100) {
    const topP = [...variedParams].sort((a, b) => b.rawVar - a.rawVar)[0];
    if (topP) topP.importancePct = Math.max(1, topP.importancePct + (100 - pctSum));
  }

  const activeParams = paramStats.filter(p => p.isTrackActive);
  const variedActiveParams = activeParams.filter(p => p.isVaried);
  const untestedActiveParams = activeParams.filter(p => !p.isVaried);

  const sortedByImportance = [...paramStats].sort((a, b) =>
    (b.importancePct - a.importancePct) ||
    (Number(b.isTrackActive) - Number(a.isTrackActive)) ||
    (b.testedCount - a.testedCount)
  );

  // Release 3.5.3: 3-Wave Sampling Status (Target: 8-10 high-coverage trials)
  const currentWave = nArch < 4 ? 1 : (nArch < 8 ? 2 : 3);

  // Stage 3: Strict Verified Consensus "Ultimate WR Brain" + Optional Experimental Challenger
  let consensusWr = null;
  let experimentalChallenger = null;

  if ((stage >= 3 || nArch >= 2) && bo && bo.priorMean && bo.predictGP) {
    const d = domains;
    const testedBySig = new Map();
    timedArch.forEach(tr => {
      const s = brainSigKey(tr.brain);
      const prev = testedBySig.get(s);
      if (!prev || tr.pb < prev.pb) testedBySig.set(s, tr);
    });

    const statByKey = {};
    paramStats.forEach(p => { statByKey[p.key] = p; });

    // Strict Consensus Domains:
    // 1) Hidden Layers STRICTLY locked to values actually tested in active trials (zero untested 46w hallucination!)
    // 2) Any unvaried axis (isVaried === false) is strictly locked to its observed value (zero Range 240 Prior jump!)
    // 3) Varied axes search within legal domain (tested values + adjacent GP neighborhood)
    const lockDomain = (key, fallbackVal) => {
      const st = statByKey[key];
      if (!st) return [fallbackVal];
      if (key === "hiddenKey") {
        return st.testedVals.length > 0 ? st.testedVals : [fallbackVal];
      }
      if (!st.isVaried) {
        return st.testedVals.length > 0 ? [st.testedVals[0]] : [fallbackVal];
      }
      return Array.from(new Set([...(d[key] || []), ...st.testedVals]));
    };

    const evalGrid = (gridDoms) => {
      const arr = [];
      const seen = new Set();
      for (const rays of gridDoms.rays) {
        for (const fov of gridDoms.fov) {
          for (const range of gridDoms.range) {
            for (const curvePreview of gridDoms.curvePreview) {
              for (const speed of gridDoms.speed) {
                for (const steering of gridDoms.steering) {
                  for (const slip of gridDoms.slip) {
                    for (const trackPos of gridDoms.trackPos) {
                      for (const hiddenKey of gridDoms.hiddenKey) {
                        const cb = {
                          rays, fov, range, curvePreview, speed, steering, slip, trackPos,
                          hiddenKey, hiddenLayers: keyToHiddenLayers(hiddenKey), hiddenLabel: hiddenKeyToLabel(hiddenKey)
                        };
                        cb.weights = calcWeightsForBrain(cb);
                        const sig = brainSigKey(cb);
                        if (seen.has(sig)) continue;
                        seen.add(sig);
                        const fv = brainToFeatureVec(cb);
                        const gpPred = bo.predictGP(fv);
                        const mu = bo.priorMean(cb) + gpPred.muR;
                        const std = gpPred.std;
                        const tpeScore = bo.tpeModel ? bo.tpeModel.score(cb) : 0;
                        // Release 3.6.7: Gentle TPE pull (max ±0.006s) + Conservative LCB penalty (0.50*std) for untested extrapolation
                        const testedMatch = testedBySig.get(sig) || null;
                        const extrapPen = testedMatch ? 0 : (std * 0.50);
                        const consensusObj = mu + extrapPen - Math.max(-0.006, Math.min(0.006, tpeScore * 0.0022));
                        arr.push({ brain: cb, mu, std, tpeScore, consensusObj, testedMatch });
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
      arr.sort((a, b) => a.consensusObj - b.consensusObj);
      return arr;
    };

    const strictDoms = {
      rays: lockDomain("rays", anchorB.rays),
      fov: lockDomain("fov", anchorB.fov),
      range: lockDomain("range", anchorB.range),
      curvePreview: lockDomain("curvePreview", anchorB.curvePreview),
      speed: lockDomain("speed", anchorB.speed),
      steering: lockDomain("steering", anchorB.steering),
      slip: lockDomain("slip", anchorB.slip),
      trackPos: lockDomain("trackPos", anchorB.trackPos),
      hiddenKey: lockDomain("hiddenKey", anchorB.hiddenKey)
    };

    const strictEval = evalGrid(strictDoms);
    if (strictEval.length > 0) {
      let top1 = strictEval[0];
      let top2 = strictEval[1] || null;
      const rngTie = !!(top2 && Math.abs(top2.mu - top1.mu) <= 0.015);
      let xrayTieBreakerUsed = false;
      if (rngTie && top1.testedMatch && top2 && top2.testedMatch) {
        const cleanPenalty = (x) => {
          if (!x || x.mismatch || (Number(x.confidence) || 0) < 0.7) return null;
          const deadRaysCnt = getXrayDeadRaysSafe(x).length;
          return (x.deadNodesCount || 0) * 2 + deadRaysCnt * 1.2 + ((x.weakSenses && x.weakSenses.length) || 0) + (x.outerRays === "dim" ? 0.5 : 0);
        };
        const p1 = cleanPenalty(top1.testedMatch.xray);
        const p2 = cleanPenalty(top2.testedMatch.xray);
        if (p1 !== null && p2 !== null && p2 < p1) {
          const tmpSwap = top1;
          top1 = top2;
          top2 = tmpSwap;
          strictEval[0] = top1;
          strictEval[1] = top2;
          xrayTieBreakerUsed = true;
        }
      }

      // Release 3.5.3 Calibrated Honest Confidence Engine + Hard Caps
      const activeCovRatio = activeParams.length > 0 ? (variedActiveParams.length / activeParams.length) : 1;
      const stdConf = Math.max(0.20, Math.min(1.0, 1 - (top1.std / Math.max(0.04, r.refGold * 0.012))));
      const sampleDepth = Math.min(1.0, nArch / 10);
      const testedBonus = top1.testedMatch ? 0.10 : 0.0;
      let rawConf = (0.35 * stdConf + 0.40 * activeCovRatio + 0.15 * sampleDepth + testedBonus) * 100;

      const capReasons = [];
      const hlStat = statByKey.hiddenKey;
      const hlVaried = !!(hlStat && hlStat.isVaried);

      if (stage < 3) {
        const draftCap = nArch < 5 ? 50 : 68;
        rawConf = Math.min(rawConf, draftCap);
        capReasons.push(`เก็บข้อมูลเพิ่งได้ ${nArch}/8 สมอง (โหมดดูเบื้องต้น)`);
      }
      if (variedActiveParams.length < Math.min(4, activeParams.length)) {
        rawConf = Math.min(rawConf, 55);
        capReasons.push(`เปลี่ยนค่าไปแค่ ${variedActiveParams.length}/${activeParams.length} แกนใช้งาน`);
      }
      if (!hlVaried && hlStat && hlStat.isTrackActive) {
        rawConf = Math.min(rawConf, 65);
        capReasons.push("ยังไม่เคยเทสต์เทียบขนาด Hidden Layers");
      }
      if (!top1.testedMatch) {
        rawConf = Math.min(rawConf, 78);
        capReasons.push("สเปก Consensus นี้ยังไม่เคยรันจริง (รันยืนยัน 1 รอบเพื่อปลดเพดาน)");
      }
      if (untestedActiveParams.length > 0 && capReasons.length < 3) {
        const missList = untestedActiveParams.filter(p => p.key !== "hiddenKey").map(p => p.label);
        if (missList.length > 0) capReasons.push(`แกนที่ยังไม่ได้ลองเปลี่ยนค่า: ${missList.join(", ")}`);
      }

      const confidencePct = Math.round(Math.min(95, Math.max(35, rawConf)));
      const lockedAxes = paramStats.filter(p => !p.isVaried).map(p => `${p.label}=${p.bestProf ? p.fmt(p.bestProf.val) : "-"}`);
      consensusWr = {
        ...top1,
        runnerUp: top2,
        rngTie,
        xrayTieBreakerUsed,
        confidencePct,
        capReasons,
        lockedAxes,
        activeCovRatio,
        isDraft: stage < 3
      };

      // Check unconstrained global argmin ONLY as a separate optional Experimental Challenger (compute when Stage 3 or Preview is open)
      if (stage >= 3 || wrPreviewOpen) {
      const fullDoms = {
        rays: d.rays || [anchorB.rays],
        fov: d.fov || [anchorB.fov],
        range: d.range || [anchorB.range],
        curvePreview: d.curvePreview || [anchorB.curvePreview],
        speed: d.speed || [anchorB.speed],
        steering: d.steering || [anchorB.steering],
        slip: d.slip || [anchorB.slip],
        trackPos: d.trackPos || [anchorB.trackPos],
        hiddenKey: d.hiddenKey || [anchorB.hiddenKey]
      };
      const fullEval = evalGrid(fullDoms);
      if (fullEval.length > 0) {
        const uTop = fullEval[0];
        if (brainSigKey(uTop.brain) !== brainSigKey(top1.brain) && (top1.mu - uTop.mu) >= 0.005) {
          experimentalChallenger = uTop;
        }
      }
      }
    }
  }

  return {
    nArch,
    excludedCnt,
    stage,
    currentWave,
    variedCount: variedParams.length,
    totalAxes: WR_PARAM_META.length,
    variedActiveCount: variedActiveParams.length,
    activeAxesCount: activeParams.length,
    untestedLabels: paramStats.filter(p => !p.isVaried).map(p => p.label),
    untestedActiveLabels: untestedActiveParams.map(p => p.label),
    paramStats,
    sortedByImportance,
    consensusWr,
    experimentalChallenger
  };
}

function applyUltimateWrBrain() {
  if (!lastWrAnalytics || !lastWrAnalytics.consensusWr || lastWrAnalytics.stage < 3) return;
  const b = lastWrAnalytics.consensusWr.brain;
  applyBrainSpecToConsole(b, `🏆 โหลดสุดยอดสมอง WR ที่ยืนยันแล้ว (${b.weights}w • ${b.hiddenLabel}) เข้าช่องสมองใช้จริงแล้ว!`);
  switchView("console");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function applyExperimentalWrBrain() {
  if (!lastWrAnalytics || !lastWrAnalytics.experimentalChallenger || lastWrAnalytics.stage < 3) return;
  const b = lastWrAnalytics.experimentalChallenger.brain;
  applyBrainSpecToConsole(b, `🧪 โหลดสูตรทดลองนอกกรอบ (${b.weights}w • ${b.hiddenLabel}) ไปเทสต์แล้ว!`);
  switchView("console");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function copyWrAnalyticsReport() {
  if (!lastWrAnalytics) { showToast("ยังไม่มีผลวิเคราะห์ WR Analytics"); return; }
  const r = lastRec || computeRecommendation();
  const wr = lastWrAnalytics;
  const exclStr = wr.excludedCnt > 0 ? ` • เว้นไว้ ${wr.excludedCnt}` : "";
  const lines = [
    `### 🔬 WR Brain Analytics (${r.track.name} • ${currentModel} • ${wr.nArch} สมองใช้งาน${exclStr} • Console ${APP_VERSION})`,
    `- Unlock Stage: ${wr.stage}/3 (Wave ${wr.currentWave}/3) | Active Varied Axes: ${wr.variedActiveCount}/${wr.activeAxesCount} (รวมทั้งหมด ${wr.variedCount}/${wr.totalAxes})`,
    "",
    `#### Parameter Importance (fANOVA) & Sweet Spots:`
  ];
  wr.sortedByImportance.forEach(p => {
    const srcTag = p.sweetSource === "verified" ? "[วัดจริง]" : (p.sweetSource === "extrapolated" ? "[GP พยากรณ์]" : "[คงที่/Prior]");
    const optTxt = p.bestProf ? `${p.fmt(p.bestProf.val)} ${srcTag} (pred ${fmtTime(p.bestProf.predMean)} ± ${p.bestProf.predStd.toFixed(2)}s)` : "-";
    const impTxt = p.isVaried ? `${p.importancePct}%` : (p.isTrackActive ? "ยังไม่เคยเทสต์ (0%)" : "ปิดตามสนาม (Locked)");
    lines.push(`- ${p.label}: ${impTxt} → Sweet Spot: ${optTxt}`);
  });
  if (wr.consensusWr) {
    const c = wr.consensusWr;
    lines.push(
      "",
      `#### ${c.isDraft ? "🧪 Draft Consensus WR Brain (Preview" : "🏆 Verified Consensus WR Brain ("} • Confidence ${c.confidencePct}% • Strict Hidden Lock):`,
      `- ${formatBrainLine(c.brain)}`,
      `- Predicted WR: ${fmtTime(c.mu)} ± ${c.std.toFixed(2)}s${c.testedMatch ? ` (เคยลองแล้วได้ ${fmtTime(c.testedMatch.pb)})` : " (ยังไม่เคยลองจริง!)"}`
    );
    if (c.capReasons && c.capReasons.length > 0) {
      lines.push(`- Confidence Notes: ${c.capReasons.join(" | ")}`);
    }
    if (wr.experimentalChallenger) {
      const ex = wr.experimentalChallenger;
      lines.push(`- 🧪 Experimental Challenger (นอกกรอบที่เคยเทสต์): ${formatBrainLine(ex.brain)} → Pred ${fmtTime(ex.mu)} ± ${ex.std.toFixed(2)}s`);
    }
  }
  copyText(lines.join("\n"), "📋 คัดลอกผลวิเคราะห์ WR Brain Analytics แล้ว!");
}

let wrPreviewOpen = false;
let wrPreviewTrackKey = "";

function toggleWrAnalyticsPreview() {
  wrPreviewOpen = !wrPreviewOpen;
  if (typeof lastRec !== "undefined" && lastRec) {
    renderExperimentLab(lastRec);
  } else if (typeof updateConsole === "function") {
    updateConsole();
  }
}

function buildWrFullGridHtml(wr) {
  const impBarsHtml = wr.sortedByImportance.map((p, idx) => {
    const pct = p.importancePct;
    const barW = p.isVaried ? Math.max(4, pct) : 0;
    const valLbl = p.isVaried
      ? `${pct}%`
      : (p.isTrackActive ? `<span style="color:#F59E0B;font-size:0.65rem;">ยังไม่เทสต์</span>` : `<span style="color:#64748B;font-size:0.65rem;">ล็อกตามสนาม</span>`);
    return `
      <div class="imp-row">
        <span style="color:${p.isVaried ? "#E2E8F0" : "#64748B"};font-weight:${idx < 3 && p.isVaried ? 800 : 600};">${escapeHtml(p.label)}</span>
        <div class="imp-bar-bg"><div class="imp-bar-fill ${idx === 0 && p.isVaried ? "top" : ""}" style="width:${barW}%;"></div></div>
        <strong style="text-align:right;color:${idx === 0 && p.isVaried ? "#6EE7B7" : "#CBD5E1"};font-variant-numeric:tabular-nums;">${valLbl}</strong>
      </div>
    `;
  }).join("");

  const sweetRowsHtml = wr.sortedByImportance.map(p => {
    const testedStr = p.testedVals.length > 0 ? p.testedVals.map(v => p.fmt(v)).join(", ") : "-";
    const srcBadge = p.sweetSource === "verified"
      ? `<span class="wr-src-tag verified">✅ วัดจริง</span>`
      : (p.sweetSource === "extrapolated"
        ? `<span class="wr-src-tag extrap">✨ GP เดา</span>`
        : `<span class="wr-src-tag prior">🔒 คงที่</span>`);
    const optStr = p.bestProf
      ? `<strong style="color:${p.sweetSource === "verified" ? "#6EE7B7" : (p.sweetSource === "extrapolated" ? "#E9D5FF" : "#94A3B8")};">${escapeHtml(p.fmt(p.bestProf.val))}</strong>${srcBadge} <span style="font-size:0.67rem;color:var(--muted);">(${fmtTime(p.bestProf.predMean)})</span>`
      : "-";
    const obsBestStr = (p.bestProf && p.bestProf.obsBest)
      ? fmtTime(p.bestProf.obsBest)
      : (p.testedBestProf && p.testedBestProf.obsBest
        ? `<span style="color:#94A3B8;">วัดจริงดีสุด ${fmtTime(p.testedBestProf.obsBest)}</span>`
        : `<span style="color:#64748B;">-</span>`);
    return `
      <tr>
        <td style="font-weight:700;color:var(--text);font-size:0.74rem;">${escapeHtml(p.label)}</td>
        <td style="font-size:0.71rem;color:#94A3B8;">${escapeHtml(testedStr)}</td>
        <td style="font-size:0.74rem;font-variant-numeric:tabular-nums;">${optStr}</td>
        <td style="font-size:0.73rem;font-variant-numeric:tabular-nums;">${obsBestStr}</td>
      </tr>
    `;
  }).join("");

  return `
    <div class="wr-full-grid">
      <div style="display:flex;flex-direction:column;gap:6px;">
        <strong style="font-size:0.76rem;color:var(--accent);">📊 อิทธิพลของแต่ละพารามิเตอร์ต่อเวลาต่อรอบ (fANOVA %)</strong>
        ${impBarsHtml}
      </div>
      <div style="overflow-x:auto;">
        <strong style="font-size:0.76rem;color:var(--accent);display:block;margin-bottom:5px;">🎯 ค่าที่เหมาะสมที่สุดรายพารามิเตอร์ (Sweet Spot • แยกวัดจริง vs คงที่)</strong>
        <table style="font-size:0.74rem;">
          <thead>
            <tr><th>พารามิเตอร์</th><th>ค่าที่เคยเทสต์</th><th>ค่าเหมาะสม &amp; แหล่งที่มา</th><th>PB จริงดีสุด</th></tr>
          </thead>
          <tbody>${sweetRowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;
}

function buildWrConsensusCardHtml(wr, isPreviewMode) {
  if (!wr || !wr.consensusWr) return "";
  const c = wr.consensusWr;
  const b = c.brain;
  const sTxt = formatSensesStr(b, "spaced");
  const confBadgeCls = c.confidencePct >= 80 ? "badge green" : (c.confidencePct >= 65 ? "badge amber" : "badge red");
  const matchNote = c.testedMatch
    ? `✅ สเปกนี้เคยรันจริงแล้วทำได้ <strong>${fmtTime(c.testedMatch.pb)}</strong> (${isPreviewMode ? "แนวโน้มเบื้องต้นจาก 9D GP" : "ยืนยันโดย Strict Consensus + GP/TPE"})`
    : `✨ สเปกนี้ประกอบในกรอบที่ยืนยันแล้ว (ล็อก Hidden Layer + แกนคงที่) — <strong>${isPreviewMode ? "ยังไม่เคยรันจริง (รอเก็บครบ 8 สมอง)" : "รันยืนยัน 1 รอบเพื่อปลดล็อกความมั่นใจเต็ม!"}</strong>`;
  const capNote = (c.capReasons && c.capReasons.length > 0)
    ? `<div class="wr-conf-note">🎯 <strong>เหตุผลที่ความมั่นใจอยู่ที่ ${c.confidencePct}%:</strong> ${escapeHtml(c.capReasons.join(" • "))}</div>`
    : "";
  const rngNote = c.rngTie
    ? `<div style="font-size:0.71rem;color:#FDE68A;">🎲 <strong>Seed Replication Tip:</strong> อันดับ 1–2 ห่างกันไม่เกิน 0.015s (โซน RNG)${c.xrayTieBreakerUsed ? " • <strong>🩻 X-Ray Tie-Breaker เลือกตัวที่โครงสร้างสมองคลีนกว่าให้แล้ว</strong>" : ""} — แนะนำรันสเปกนี้ซ้ำ 2–3 Seed ใหม่เพื่อทุบ WR</div>`
    : "";

  let expHtml = "";
  if (wr.experimentalChallenger) {
    const ex = wr.experimentalChallenger;
    const eb = ex.brain;
    const expBtnHtml = isPreviewMode
      ? `<span style="font-size:0.66rem;color:#C4B5FD;margin-left:6px;">(ดูอย่างเดียว)</span>`
      : `<button type="button" class="secondary" style="padding:2px 8px;font-size:0.68rem;margin-left:6px;" onclick="applyExperimentalWrBrain()">ลองสูตรนอกกรอบ</button>`;
    expHtml = `
      <div class="wr-exp-hint">
        🧪 <strong>สูตรทดลองนอกกรอบ (Unverified Extrapolation):</strong> ${eb.rays}R • FOV ${eb.fov}° • Range ${eb.range} • C${eb.curvePreview} • ${escapeHtml(formatSensesStr(eb))} • ${escapeHtml(eb.hiddenLabel)} (~${eb.weights}w) → เดา ${fmtTime(ex.mu)} ± ${ex.std.toFixed(2)}s
        ${expBtnHtml}
      </div>
    `;
  }

  const cardTitle = isPreviewMode
    ? `👑 สุดยอดสมอง WR เบื้องต้น (Draft Consensus • ดูอย่างเดียว)`
    : `👑 สุดยอดสมอง WR ประจำสนาม (Strict Verified Consensus)`;
  const footHtml = isPreviewMode
    ? `<div class="wr-draft-lock-note">🔒 โหมดดูอย่างเดียว — ปุ่มโหลดสเปกจะปลดล็อกเมื่อเก็บครบ 8 สมอง (ตอนนี้ทำตามป้าย <strong>🤖 Autopilot</strong> ด้านบนได้เลย)</div>`
    : `
      <div class="btn-row" style="margin-top:2px;">
        <button type="button" class="primary" style="padding:5px 12px;font-size:0.75rem;" onclick="applyUltimateWrBrain()">⚡ โหลดสุดยอดสมอง WR นี้ไปรัน</button>
        <button type="button" class="secondary" style="padding:5px 10px;font-size:0.73rem;" onclick="copyWrAnalyticsReport()">📋 ก๊อปสรุป WR Analytics</button>
      </div>
    `;

  return `
    <div class="wr-consensus-card ${isPreviewMode ? "is-draft" : ""}">
      <div class="card-header">
        <strong style="color:${isPreviewMode ? "#7DD3FC" : "#6EE7B7"};font-size:0.86rem;">${cardTitle}</strong>
        <span class="${confBadgeCls}">ความมั่นใจ ${c.confidencePct}% • ~${b.weights}w</span>
      </div>
      <div style="font-size:0.82rem;color:#F8FAFC;font-weight:800;">
        ${b.rays} Rays • FOV ${b.fov}° • Range ${b.range} studs • Curve ${b.curvePreview} • Senses: ${escapeHtml(sTxt)} • ${escapeHtml(b.hiddenLabel)}
      </div>
      <div style="font-size:0.75rem;color:${isPreviewMode ? "#BAE6FD" : "#A7F3D0"};">
        เวลาพยากรณ์: <strong>${fmtTime(c.mu)} ± ${c.std.toFixed(2)}s</strong> • ${matchNote}
      </div>
      ${capNote}
      ${rngNote}
      ${expHtml}
      ${footHtml}
    </div>
  `;
}

function renderWrBrainAnalytics(r, bo) {
  const box = document.getElementById("wrAnalyticsBox");
  const badge = document.getElementById("wrUnlockBadge");
  const prog = document.getElementById("wrProgFill");
  const content = document.getElementById("wrAnalyticsContent");
  const copyBtn = document.getElementById("copyWrAnalyticsBtn");
  const prevBtn = document.getElementById("toggleWrPreviewBtn");
  if (!box || !badge || !prog || !content) return;

  const trackKey = `${(r && r.track && r.track.id) || "draft"}|${currentModel}`;
  if (trackKey !== wrPreviewTrackKey) {
    wrPreviewTrackKey = trackKey;
    wrPreviewOpen = false;
  }

  const wr = computeWrBrainAnalytics(r, bo);
  lastWrAnalytics = wr;

  const pctProg = Math.min(100, Math.round((wr.nArch / 8) * 100));
  prog.style.width = `${pctProg}%`;
  box.classList.toggle("unlocked", wr.stage >= 3);
  if (copyBtn) copyBtn.style.display = wr.stage >= 2 ? "inline-block" : "none";

  const canPreview = wr.stage < 3 && wr.nArch >= 2;
  if (!canPreview) wrPreviewOpen = false;
  if (prevBtn) {
    if (canPreview) {
      prevBtn.style.display = "inline-block";
      prevBtn.textContent = wrPreviewOpen
        ? "🙈 ซ่อนผลวิเคราะห์เบื้องต้น"
        : `👁️ ดูผลวิเคราะห์เบื้องต้น (${wr.nArch}/8)`;
      prevBtn.classList.toggle("wr-preview-btn-on", wrPreviewOpen);
    } else {
      prevBtn.style.display = "none";
      prevBtn.classList.remove("wr-preview-btn-on");
    }
  }

  const fullGridHtml = buildWrFullGridHtml(wr);
  const previewBlockHtml = (canPreview && wrPreviewOpen)
    ? `
      <div class="wr-preview-box">
        <div class="wr-preview-head">
          <strong>🧪 ผลวิเคราะห์เบื้องต้น (Full Preview • ${wr.nArch}/8 สมอง • ดูอย่างเดียว)</strong>
          <span>กวาดแล้ว ${wr.variedActiveCount}/${wr.activeAxesCount} แกน • แสดงครบทุกส่วนเหมือนหลังครบ 8 สมอง (ตัวเลขยังขยับได้)</span>
        </div>
        ${buildWrConsensusCardHtml(wr, true)}
        ${fullGridHtml}
      </div>
    `
    : "";

  const w1Cls = wr.currentWave > 1 ? "done" : "active";
  const w2Cls = wr.currentWave > 2 ? "done" : (wr.currentWave === 2 ? "active" : "");
  const w3Cls = wr.currentWave === 3 ? "active" : "";
  const waveBarHtml = `
    <div class="wr-wave-bar">
      <div class="wr-wave-step ${w1Cls}">
        <strong>${wr.currentWave > 1 ? "✅" : "1️⃣"} Wave 1: ฐาน & มุมมอง (#1–3)</strong>
        <span>วางแชมป์ฐาน + เช็ก FOV / Curve</span>
      </div>
      <div class="wr-wave-step ${w2Cls}">
        <strong>${wr.currentWave > 2 ? "✅" : "2️⃣"} Wave 2: กวาดแกนให้ครบ (#4–7)</strong>
        <span>เก็บแกนใช้งานจริง (${wr.variedActiveCount}/${wr.activeAxesCount}) ให้ครบ Hidden/Range</span>
      </div>
      <div class="wr-wave-step ${w3Cls}">
        <strong>3️⃣ Wave 3: ยืนยัน WR (#8–10)</strong>
        <span>A/B Δ1 ปิดจ๊อบ + รันยืนยัน Consensus</span>
      </div>
    </div>
  `;

  if (wr.stage === 1) {
    badge.textContent = `⏳ Wave 1 • สะสม ${wr.nArch}/8 สมอง`;
    badge.className = "badge neutral";
    const missTxt = wr.untestedActiveLabels.length > 0
      ? `<div style="margin-top:6px;"><strong>แกนใช้งานที่ยังไม่เคยลองเปลี่ยนค่า (${wr.untestedActiveLabels.length}/${wr.activeAxesCount} แกน):</strong> <span style="color:#94A3B8;">${escapeHtml(wr.untestedActiveLabels.join(", "))}</span></div>`
      : "";
    content.innerHTML = `
      ${waveBarHtml}
      <div>เก็บข้อมูลครบ <strong>5 สมอง</strong> จะเริ่มปลดล็อกแนวโน้มรายแกน และครบ <strong>8 สมอง</strong> จะปลดล็อก <strong>fANOVA + Verified Consensus WR Brain</strong> (ตอนนี้กวาดแกนใช้งานแล้ว <strong>${wr.variedActiveCount}/${wr.activeAxesCount}</strong> แกน • กดทำตามป้าย <strong>🤖 Autopilot</strong> ด้านบนได้เลย)</div>
      ${missTxt}
      ${previewBlockHtml}
    `;
    return;
  }

  if (wr.stage === 2) {
    badge.textContent = `📈 Wave 2 • แนวโน้ม (${wr.nArch}/8 สมอง • แกน ${wr.variedActiveCount}/${wr.activeAxesCount})`;
    badge.className = "badge amber";
    const pills = wr.sortedByImportance.filter(p => p.isTrackActive).map(p => {
      if (!p.isVaried) {
        return `<span class="wr-trend-pill untested">⬜ ${escapeHtml(p.label)}: ยังไม่เคยเปลี่ยนค่า</span>`;
      }
      const bestLbl = p.bestProf ? p.fmt(p.bestProf.val) : "-";
      const spanMs = p.effectSpan > 0 ? ` (-${p.effectSpan.toFixed(2)}s)` : "";
      return `<span class="wr-trend-pill"><strong>${escapeHtml(p.label)}:</strong> โน้มเอียงไป ${escapeHtml(bestLbl)}${spanMs}</span>`;
    }).join("");
    content.innerHTML = `
      ${waveBarHtml}
      <div style="margin-bottom:7px;color:#FDE68A;">⚡ ปลดล็อกระยะที่ 2 — อีก <strong>${8 - wr.nArch} สมอง</strong> จะปลดล็อกเต็มระบบ กดทำตามป้าย <strong>🤖 Autopilot</strong> ด้านบนต่อได้เลย ระบบกำลังไล่เก็บแกนสีเทาให้ครบอัตโนมัติ:</div>
      <div class="wr-trend-grid">${pills}</div>
      ${previewBlockHtml}
    `;
    return;
  }

  // STAGE 3: FULL HIGH-CONFIDENCE WR ANALYTICS UNLOCKED (8+ ACTIVE ARCHIVED TRIALS)!
  badge.textContent = `🏆 Wave 3 • ปลดล็อกเต็มระบบ (${wr.nArch} สมอง • แกน ${wr.variedActiveCount}/${wr.activeAxesCount})`;
  badge.className = "badge green";

  content.innerHTML = `
    ${waveBarHtml}
    ${buildWrConsensusCardHtml(wr, false)}
    ${fullGridHtml}
  `;
}

function renderExperimentLab(r) {
  const trials = loadTrialsForId(r.track.id).filter(t => (t.model || "Virgil") === currentModel);
  const enriched = enrichTrialsChronology(trials);
  const countBadge = document.getElementById("labTrialCountBadge");
  const statusBadge = document.getElementById("boStatusBadge");
  const statusLine = document.getElementById("boStatusLine");
  const grid = document.getElementById("boCardsGrid");
  const sumEl = document.getElementById("trialsTableSummary");
  const tbody = document.getElementById("trialsTableBody");
  const sChrono = document.getElementById("sortTrialsChrono");
  const sPb = document.getElementById("sortTrialsPb");
  if (sChrono) sChrono.classList.toggle("active", trialsSortMode === "chrono");
  if (sPb) sPb.classList.toggle("active", trialsSortMode === "pb");
  if (!grid || !tbody) return;

  if (typeof renderXrayUi === "function") renderXrayUi();
  const bo = runBayesianBrainOptimizer(r);
  lastBayesianCands = bo.picks;
  renderConvergenceChart(r, enriched);
  renderWrBrainAnalytics(r, bo);

  if (countBadge) {
    countBadge.textContent = `${trials.length} การทดลอง`;
    countBadge.className = trials.length > 0 ? "badge green" : "badge neutral";
  }
  const hasActiveLogs = !!(r.allModelLogs && r.allModelLogs.length > 0);
  if (statusBadge) {
    const liveSuffix = bo.hasLivePreview ? " + รอบนี้" : "";
    const algName = bo.tpeModel ? "Hybrid GP+TPE" : "9D Trust-Region GP";
    statusBadge.textContent = bo.nTotalPoints >= 2
      ? `${algName} (${bo.nTrials}${liveSuffix} จุด)`
      : (bo.nTotalPoints === 1 ? `GP + Prior (${bo.nTrials}${liveSuffix} จุด)` : "Physics Prior");
    statusBadge.className = bo.nTotalPoints >= 2 ? "badge green" : (bo.nTotalPoints === 1 ? "badge" : "badge neutral");
  }
  const ap = bo.autopilot || { stageKey: "refine", budgetTrials: 10, effectiveDoneCount: bo.nTrials, activeAxesCount: 0, coveredArchivedCount: 0, coveredTotalCount: 0, axisChecklist: [], anchorBrain: bo.rec };

  if (statusLine) {
    const liveNote = bo.hasLivePreview && bo.liveTrial
      ? ` <span style="color:#7DD3FC;">(+ กำลังรัน ${bo.liveTrial.brain.weights}w: ${bo.liveTrial.pb ? fmtTime(bo.liveTrial.pb) : "DNF"})</span>`
      : "";
    const exclInline = bo.excludedCnt > 0 ? ` <span style="color:#FCA5A5;">(เว้นไว้ ${bo.excludedCnt})</span>` : "";
    statusLine.innerHTML = bo.nTotalPoints > 0
      ? `🤖 <strong>Autopilot แนะนำสมองรอบถัดไป (ป้ายเดียวจบ • แผน ${ap.budgetTrials} รอบ):</strong> ข้อมูลคลัง <strong>${bo.nTrials} สมองใช้งาน</strong>${exclInline}${liveNote} • PB ดีสุด: <strong style="color:#6EE7B7;">${fmtTime(bo.bestPb)}</strong> • กวาดแกนแล้ว <strong>${ap.coveredArchivedCount}/${ap.activeAxesCount} แกน</strong>`
      : `🤖 <strong>Autopilot แนะนำสมองรอบถัดไป (ป้ายเดียวจบ • แผน ${ap.budgetTrials} รอบ):</strong> ตั้งสมองตามป้ายนี้ทีละรอบจนครบแผน ระบบจะไล่กวาดครบทุกแกนและสรุปสุดยอดสมอง WR ให้อัตโนมัติ`;
  }

  if (bo.picks.length === 0) {
    grid.innerHTML = `<div class="bo-card" style="grid-column:1 / -1;text-align:center;color:var(--muted);">ลองครบทุกสเปกในขอบเขตแล้ว!</div>`;
  } else {
    const p = bo.picks[0];
    const b = p.brain;
    const anch = ap.anchorBrain || b;
    const chSet = new Set(p.changedAxes || []);
    const hlKnob = (axKey, txt) => chSet.has(axKey)
      ? `<span class="bo-knob-changed">${escapeHtml(txt)}</span>`
      : `<span>${escapeHtml(txt)}</span>`;
    const rangeM = (typeof studsToM === "function") ? studsToM(b.range) : Math.round((Number(b.range) || 200) * (5 / 12));
    const sTxt = formatSensesStr(b, "spaced");
    const senseChanged = chSet.has("speed") || chSet.has("steering") || chSet.has("slip") || chSet.has("trackPos");
    const dTag = p.isReplication
      ? `<span class="bo-delta-tag" style="background:rgba(16,185,129,0.2);color:#6EE7B7;border-color:rgba(16,185,129,0.5);">🔁 ซ้ำหา Seed</span>`
      : (p.diffCount > 0 ? `<span class="bo-delta-tag" title="จำนวนตัวแปรที่เปลี่ยนเทียบกับแชมป์ปัจจุบัน">ปรับ Δ${p.diffCount} ค่า</span>` : `<span class="bo-delta-tag">Baseline</span>`);
    const stageCls = p.stageKey === "complete" ? "is-complete"
      : (p.stageKey === "verify" ? "is-verify"
      : (p.stageKey === "screening" ? "is-screen" : "top1"));
    const checklistHtml = (ap.axisChecklist || []).map(ax => {
      const cls = ax.done ? "done" : (ax.inProgress ? "running" : "todo");
      const ico = ax.done ? "✅" : (ax.inProgress ? "🔄" : "⬜");
      return `<span class="ap-axis-pill ${cls}" title="${ax.done ? "เก็บข้อมูลแกนนี้แล้ว" : (ax.inProgress ? "กำลังเก็บอยู่ในรอบปัจจุบัน" : "ยังไม่ได้ลองเปลี่ยนค่าแกนนี้")}">${ico} ${escapeHtml(ax.label)}</span>`;
    }).join("");
    const pctBudget = Math.min(100, Math.round((ap.effectiveDoneCount / Math.max(1, ap.budgetTrials)) * 100));
    const btnLabel = p.isReplication
      ? (hasActiveLogs ? "📦 เก็บรอบนี้ &amp; โหลดแชมป์รันซ้ำ (Seed ใหม่)" : "🔁 โหลดสเปกแชมป์รันซ้ำ (Seed ใหม่)")
      : (hasActiveLogs ? "📦 เก็บรอบนี้ &amp; เริ่มสมองตัวนี้เลย" : "⚡ ตั้งสเปกนี้ลง Console เลย");
    const pWinHtml = p.isReplication
      ? `<span style="color:#6EE7B7;font-weight:800;">🏆 ยืนยันครบทุกแกนแล้ว (${ap.coveredArchivedCount}/${ap.activeAxesCount})</span>`
      : `<span style="color:${p.pWin >= 50 ? "#6EE7B7" : "#FDE68A"};font-weight:800;">คาดการณ์เวลา: ${fmtTime(p.mu)} ± ${p.std.toFixed(2)}s • โอกาสชนะ PB: ${Math.round(p.pWin)}%</span>`;

    grid.innerHTML = `
      <div class="bo-hero-card ${stageCls}">
        <div class="bo-hero-top">
          <div class="btn-row" style="gap:6px;">
            <span class="bo-role">${escapeHtml(p.role)}</span>
            ${dTag}
            <span class="badge neutral" style="padding:2px 8px;font-size:0.7rem;">~${b.weights}w</span>
          </div>
          <div class="ap-budget-meta">
            <span>แผน ${Math.min(ap.effectiveDoneCount, ap.budgetTrials)}/${ap.budgetTrials} รอบ (${pctBudget}%)</span>
            <div class="ap-budget-bar"><div class="ap-budget-fill" style="width:${pctBudget}%;"></div></div>
          </div>
        </div>

        <div class="bo-hero-spec">
          ${hlKnob("rays", `${b.rays} Rays`)}
          <span class="bo-sep">•</span>
          ${hlKnob("fov", `FOV ${b.fov}°`)}
          <span class="bo-sep">•</span>
          ${hlKnob("range", `Range ${b.range} studs (~${rangeM}m)`)}
          <span class="bo-sep">•</span>
          ${hlKnob("curve", `Curve ${b.curvePreview}`)}
          <span class="bo-sep">•</span>
          ${senseChanged ? `<span class="bo-knob-changed">Senses: ${escapeHtml(sTxt)}</span>` : `<span>Senses: ${escapeHtml(sTxt)}</span>`}
          <span class="bo-sep">•</span>
          ${hlKnob("hidden", b.hiddenLabel)}
        </div>

        <div class="bo-hero-why">
          <strong>${escapeHtml(p.diffNote)}</strong>
          ${p.rationale ? `<div style="margin-top:3px;color:#CBD5E1;">💡 ${escapeHtml(p.rationale)}</div>` : ""}
        </div>

        ${checklistHtml ? `<div class="ap-axis-row"><span class="ap-axis-lbl">ความคืบหน้าแกน (${ap.coveredArchivedCount}/${ap.activeAxesCount}):</span>${checklistHtml}</div>` : ""}

        <div class="bo-hero-foot">
          <div style="font-size:0.78rem;font-variant-numeric:tabular-nums;">${pWinHtml}</div>
          <button type="button" class="${p.stageKey === "complete" ? "primary" : "success"}" style="padding:7px 14px;font-size:0.79rem;font-weight:800;" onclick="applyBayesianCandidate(0, ${hasActiveLogs ? "true" : "false"})">${btnLabel}</button>
        </div>
      </div>
    `;
  }

  if (sumEl) sumEl.textContent = `📊 ตารางเทียบสมองที่เคยทดลองบนสนามนี้ (${bo.nTrials}/${trials.length} สมองใช้งาน${bo.excludedCnt > 0 ? ` • เว้นไว้ ${bo.excludedCnt}` : ""} • ${currentModel})`;
  if (trials.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="color:var(--muted);text-align:center;padding:12px;">ยังไม่มีประวัติสมองในคลังของ "${escapeHtml(r.track.name)}" — เมื่อจะเปลี่ยนสมอง ให้กด <strong>📦 เก็บเข้าคลัง &amp; เริ่มสมองใหม่</strong> แทนการล้างทิ้ง</td></tr>`;
    return;
  }

  const displayList = trialsSortMode === "pb" ? enriched.pbList : enriched.chronoList;
  tbody.innerHTML = displayList.map(m => {
    const tr = m.trial;
    const b = tr.brain || {};
    const sTxt = formatSensesStr(b, "short");
    const isExcl = !!tr.excludedFromLab;
    const isChamp = !isExcl && m.pbRank === 1;
    const rankCell = `
      <div><span class="trial-num-pill">ลองที่ #${m.displayNum}</span></div>
      ${isExcl
        ? `<div style="font-size:0.65rem;color:#FCA5A5;font-weight:700;margin-top:2px;">🚫 เว้นจาก Lab</div>`
        : (isChamp ? `<span class="pb-champ-tag">👑 แชมป์ PB</span>` : (m.pbRank < 999 ? `<div style="font-size:0.66rem;color:var(--muted);margin-top:2px;">อันดับ ${m.pbRank}</div>` : ""))}
    `;
    let deltaHtml = "";
    if (tr.pb && tr.pb > 0) {
      if (m.displayNum === 1) deltaHtml = `<div style="font-size:0.65rem;color:var(--muted);margin-top:2px;">จุดเริ่มต้น (Baseline)</div>`;
      else if (m.brokePb && m.deltaVsPrevBest !== null) deltaHtml = `<div style="margin-top:2px;"><span class="pb-delta-win">🔥 ${m.deltaVsPrevBest.toFixed(2)}s ทุบสถิติ!</span></div>`;
      else if (m.deltaVsPrevBest !== null) deltaHtml = `<div style="font-size:0.66rem;color:#94A3B8;margin-top:2px;">${m.deltaVsPrevBest === 0 ? "เท่าสถิติเดิม" : `+${m.deltaVsPrevBest.toFixed(2)}s vs PB ก่อน`}</div>`;
    }
    const pbHtml = tr.pb
      ? `<strong style="color:${isChamp ? "#6EE7B7" : "var(--text)"};">${fmtTime(tr.pb)}</strong> <span style="font-size:0.68rem;color:var(--muted);">@G${tr.pbGen || 0}</span>${deltaHtml}`
      : `<span class="dnf-badge">DNF</span>`;
    const stopR = inferTrialStopReason(tr, r.targetSec);
    const shocks = Number(tr.shockCount) || 0;
    const maxStg = Number(tr.maxStag) || 0;
    const dnfPct = Math.round((Number(tr.dnfRatio) || 0) * 100);
    const frictionCell = `
      <div>${stopReasonBadgeHtml(stopR)}</div>
      <div style="font-size:0.68rem;color:var(--muted);margin-top:2px;">${tr.maxGen || 0}G • ⚡${shocks} Shk • ⏳${maxStg}G${dnfPct > 0 ? ` • DNF ${dnfPct}%` : ""}</div>
    `;
    const tagHtml = (tr.topTags || []).map(id => {
      const nid = normalizeObsTagId(id) || id; const o = OBSERVATIONS.find(x => x.id === nid);
      return `<span class="log-tag-mini">${escapeHtml(o ? o.short : id)}</span>`;
    }).join("");
    const xrayHtml = (typeof formatXrayBadgeHtml === "function" && tr.xray) ? formatXrayBadgeHtml(tr.xray) : "";
    const noteHtml = [xrayHtml, tagHtml, tr.note ? `<span>${escapeHtml(tr.note)}</span>` : ""].filter(Boolean).join(" ") || `<span style="color:#475569;">-</span>`;
    return `
      <tr class="${isExcl ? "trial-excluded-row" : ""}">
        <td>${rankCell}</td>
        <td onclick="openTrialDetailModal('${tr.id}')" style="cursor:pointer;" title="คลิกเพื่อเปิดดูข้อมูลทั้งหมดที่บันทึกไว้ในสมองนี้">
          <div style="font-weight:700;color:var(--text);font-size:0.78rem;text-decoration:underline;text-decoration-color:rgba(56,189,248,0.35);text-underline-offset:2px;">${b.rays}R / ${b.fov}° / Rng ${b.range} / C${b.curvePreview} • ${escapeHtml(b.hiddenLabel || hiddenKeyToLabel(b.hiddenKey))}</div>
          <div style="font-size:0.69rem;color:var(--muted);">Senses: ${escapeHtml(sTxt)} • Pop ${tr.pop || "-"}</div>
        </td>
        <td style="font-weight:800;color:var(--accent);">${b.weights || 0}w</td>
        <td style="font-variant-numeric:tabular-nums;">${pbHtml}</td>
        <td style="font-variant-numeric:tabular-nums;color:#CBD5E1;">${tr.earlyTime ? fmtTime(tr.earlyTime) : "-"}</td>
        <td style="font-variant-numeric:tabular-nums;">${frictionCell}</td>
        <td class="log-note-cell">${noteHtml}</td>
        <td>
          <div class="btn-row" style="gap:4px;flex-wrap:nowrap;">
            <button type="button" class="mini-launch-btn" style="background:rgba(56,189,248,0.16);border-color:rgba(56,189,248,0.45);color:#7DD3FC;" onclick="openTrialDetailModal('${tr.id}')" title="เปิดดูข้อมูลสมองนี้แบบละเอียด + เช็กว่าข้อมูลไหนถูกนำไปใช้งานจริง">🔍 ดู</button>
            <button type="button" class="mini-launch-btn ${isExcl ? "excl-on" : "excl-off"}" onclick="toggleTrialExclude('${tr.id}')" title="${isExcl ? "คลิกเพื่อนำสมองนี้กลับมาร่วมคำนวณใน GP/fANOVA" : "เว้นสมองนี้ออกจาก GP/fANOVA ชั่วคราวโดยไม่ลบประวัติ"}">${isExcl ? "🚫 เว้น" : "🧪 คิด"}</button>
            <button type="button" class="mini-launch-btn dante" onclick="applyArchivedTrialBrain('${tr.id}')" title="โหลดเฉพาะสเปกสมองนี้ไปเริ่ม Gen 0 ใหม่">🎯 สเปก</button>
            <button type="button" class="mini-launch-btn virgil" onclick="resumeArchivedTrial('${tr.id}')" title="ดึงสมอง + Run Log เต็มชุดกลับมารันต่อจาก Gen เดิม (Lossless)">↩️ รันต่อ</button>
            <button type="button" class="mini-launch-btn" onclick="openJsonCenter('single_trial', '${tr.id}')" title="Export สมองนี้เป็นไฟล์ JSON แบบ Lossless">💾</button>
            <button type="button" class="del-mini" onclick="deleteArchivedTrial('${tr.id}')" title="ลบออกจากคลังทดลอง">✕</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}
// =========================================================================
// RELEASE 3.6.2: DETAILED ARCHIVED TRIAL INSPECTOR MODAL
// Inspect every saved field (Brain, GP Telemetry, X-Ray Bars + Retroactive
// Dead Rays, Run History Sparkline/Logs, Data Utilization Audit & Raw JSON)
// =========================================================================
let activeDetailTrialId = null;

function ensureTrialDetailModalDom() {
  if (!document.getElementById("trialDetailModalOverlay")) {
    const ov = document.createElement("div");
    ov.id = "trialDetailModalOverlay";
    ov.className = "tdm-overlay";
    ov.innerHTML = `<div class="tdm-dialog" role="dialog" aria-modal="true" id="trialDetailModalDialog"></div>`;
    ov.addEventListener("click", (e) => {
      if (e.target === ov) closeTrialDetailModal();
    });
    document.body.appendChild(ov);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && activeDetailTrialId) closeTrialDetailModal();
    });
  }
}

function closeTrialDetailModal() {
  activeDetailTrialId = null;
  const ov = document.getElementById("trialDetailModalOverlay");
  if (ov) ov.classList.remove("open");
}

function copyTrialDetailJson(trialId) {
  const r = lastRec || computeRecommendation();
  const tr = loadTrialsForId(r.track.id).find(x => x.id === trialId);
  if (!tr) return;
  copyText(JSON.stringify(tr, null, 2), `📋 คัดลอก JSON ของสมอง (${(tr.brain && tr.brain.weights) || "?"}w) แล้ว!`);
}

function toggleTrialExcludeFromModal(trialId) {
  toggleTrialExclude(trialId);
  if (activeDetailTrialId === trialId) openTrialDetailModal(trialId);
}

function buildTrialMiniSparklineSvg(tr, refGold, targetSec) {
  const pts = (Array.isArray(tr.points) && tr.points.length > 0)
    ? tr.points
    : (Array.isArray(tr.rawLogs) ? tr.rawLogs.map(l => ({ g: l.gen, t: l.time || 0, d: !!(l.dnf || !l.time || l.time <= 0), p: l.phaseKey || "p1" })) : []);
  const timed = pts.filter(p => !p.d && p.t > 0);
  if (timed.length < 2) {
    return `<div style="font-size:0.72rem;color:#64748B;padding:6px 0;">มีจุดเวลาที่วิ่งจบ ${timed.length} จุด (ไม่พอวาดกราฟเส้น)</div>`;
  }
  const W = 720, H = 96, padX = 34, padY = 14;
  const minG = Math.min(...pts.map(p => Number(p.g) || 0));
  const maxG = Math.max(minG + 1, ...pts.map(p => Number(p.g) || 0));
  const ts = timed.map(p => p.t).concat([refGold, targetSec].filter(v => v && v > 0));
  const minT = Math.min(...ts) - 0.04;
  const maxT = Math.max(...ts) + 0.04;
  const spanT = Math.max(0.08, maxT - minT);
  const xOf = g => padX + ((g - minG) / (maxG - minG)) * (W - padX * 2);
  const yOf = t => H - padY - ((maxT - t) / spanT) * (H - padY * 2);

  let out = "";
  if (refGold && refGold > 0) {
    const gy = yOf(refGold);
    out += `<line x1="${padX}" y1="${gy.toFixed(1)}" x2="${W - padX}" y2="${gy.toFixed(1)}" stroke="#F59E0B" stroke-width="1" stroke-dasharray="4,3" opacity="0.75"/>`;
    out += `<text x="${W - padX}" y="${Math.max(11, gy - 2).toFixed(1)}" fill="#F59E0B" font-size="9.5" text-anchor="end">Gold ${fmtTime(refGold)}</text>`;
  }
  const poly = timed.map(p => `${xOf(p.g).toFixed(1)},${yOf(p.t).toFixed(1)}`).join(" ");
  out += `<polyline fill="none" stroke="#38BDF8" stroke-width="2" points="${poly}" />`;
  timed.forEach(p => {
    const isBest = tr.pb && Math.abs(p.t - tr.pb) < 0.002;
    const col = p.p === "shock" ? "#F59E0B" : (isBest ? "#10B981" : "#38BDF8");
    out += `<circle cx="${xOf(p.g).toFixed(1)}" cy="${yOf(p.t).toFixed(1)}" r="${isBest ? 4.2 : 2.6}" fill="${col}"><title>G${p.g}: ${fmtTime(p.t)} (${p.p || "-"})</title></circle>`;
  });
  out += `<text x="${padX}" y="${H - 3}" fill="#94A3B8" font-size="9">G${minG}</text>`;
  out += `<text x="${W - padX}" y="${H - 3}" fill="#94A3B8" font-size="9" text-anchor="end">G${maxG}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:96px;background:#020617;border:1px solid #1E293B;border-radius:8px;display:block;">${out}</svg>`;
}

function openTrialDetailModal(trialId) {
  ensureTrialDetailModalDom();
  const r = lastRec || computeRecommendation();
  const allTrackTrials = loadTrialsForId(r.track.id);
  const modelTrials = allTrackTrials.filter(t => (t.model || "Virgil") === currentModel);
  const enriched = enrichTrialsChronology(modelTrials);
  const meta = enriched.chronoList.find(m => m.trial.id === trialId);
  const tr = meta ? meta.trial : allTrackTrials.find(t => t.id === trialId);
  if (!tr) {
    showToast("ไม่พบข้อมูลสมองนี้ในคลัง");
    return;
  }

  activeDetailTrialId = tr.id;
  const b = tr.brain || {};
  const isExcl = !!tr.excludedFromLab;
  const stopR = inferTrialStopReason(tr, r.targetSec);
  const rangeM = (typeof studsToM === "function") ? studsToM(Number(b.range) || 200) : Math.round((Number(b.range) || 200) * (5 / 12));
  const sTxt = formatSensesStr(b, "spaced");
  const createdStr = tr.createdAt ? new Date(tr.createdAt).toLocaleString("th-TH") : "-";
  const displayNum = meta ? meta.displayNum : (tr.trialNum || "?");
  const isChamp = meta && !isExcl && meta.pbRank === 1;

  // Exact GP math transparency for this trial
  const shocks = Math.max(0, Number(tr.shockCount) || 0);
  const maxStag = Math.max(0, Number(tr.maxStag) || 0);
  const dnfRatio = Math.max(0, Math.min(1, Number(tr.dnfRatio) || 0));
  let noiseMult = 1.6;
  if (stopR === "saturated" || stopR === "target_hit") noiseMult = 1.0;
  else if (stopR === "early_stop") noiseMult = 4.5;
  else if (stopR === "dnf_only") noiseMult = 3.0;
  const effVal = (0.00004 * (Number(tr.pbGen) || 0)) + (0.0018 * Math.min(3, shocks)) + (0.00010 * Math.min(60, maxStag)) + (0.0080 * dnfRatio);

  // Saved X-Ray evaluation (including retroactive dead rays!)
  const xr = tr.xray || null;
  const xrDeadRays = xr ? getXrayDeadRaysSafe(xr) : [];
  const xrEligible = !!(xr && !xr.mismatch && (Number(xr.confidence) || 0) >= 0.5);
  const xrTieEligible = !!(xr && !xr.mismatch && (Number(xr.confidence) || 0) >= 0.7);
  const xrPenalty = xrTieEligible
    ? ((xr.deadNodesCount || 0) * 2 + xrDeadRays.length * 1.2 + ((xr.weakSenses && xr.weakSenses.length) || 0) + (xr.outerRays === "dim" ? 0.5 : 0))
    : null;

  const rawLogsCnt = Array.isArray(tr.rawLogs) ? tr.rawLogs.length : 0;
  const ptsCnt = Array.isArray(tr.points) ? tr.points.length : 0;
  const jsonStr = JSON.stringify(tr, null, 2);
  const jsonKb = (new Blob([jsonStr]).size / 1024).toFixed(1);

  // Data Utilization Audit rows ("เก็บอะไรไว้บ้าง -> ถูกเอาไปใช้คุ้มรึยัง?")
  const auditRows = [
    {
      field: "โครงสร้างสมอง (9 แกน)",
      val: `${b.rays}R • FOV ${b.fov}° • Range ${b.range} (~${rangeM}m) • Curve ${b.curvePreview} • Senses: ${sTxt} • ${b.hiddenLabel || hiddenKeyToLabel(b.hiddenKey)} (~${b.weights || 0}w)`,
      badgeCls: isExcl ? "warn" : "gp",
      usage: isExcl ? "⏸️ ถูกเว้นชั่วคราว (Excluded)" : "🟢 ใช้เต็มที่: 9D GP + TPE + fANOVA + Consensus"
    },
    {
      field: "เวลาสถิติดีสุด (PB)",
      val: tr.pb ? `${fmtTime(tr.pb)} (ทำได้ @G${tr.pbGen || 0})` : "DNF (วิ่งไม่จบ)",
      badgeCls: isExcl ? "warn" : "gp",
      usage: isExcl ? "⏸️ ถูกเว้นชั่วคราว" : (tr.pb ? "🟢 เป้าหมายหลัก (Target Y) ใน GP / TPE / fANOVA" : "🟢 ใช้เป็น DNF Penalty (Gold×1.25) ใน GP")
    },
    {
      field: "สถานะการหยุด (stopReason)",
      val: `${stopR} (Noise Multiplier ${noiseMult.toFixed(1)}×)`,
      badgeCls: isExcl ? "warn" : "gp",
      usage: isExcl ? "⏸️ ถูกเว้นชั่วคราว" : (stopR === "early_stop" ? "🟢 บอก GP ให้เปิด Error กว้าง & ยังแนะนำให้ลองต่อได้" : "🟢 กำหนดความแม่นยำ (Noise Variance) ของจุดนี้ใน GP")
    },
    {
      field: "แรงเสียดทาน (pbGen / Shocks / MaxStag / DNF%)",
      val: `@G${tr.pbGen || 0} • ${shocks} Shocks • MaxStag ${maxStag}G • DNF ${Math.round(dnfRatio * 100)}%`,
      badgeCls: isExcl ? "warn" : "gp",
      usage: isExcl ? "⏸️ ถูกเว้นชั่วคราว" : `🟢 ใช้คำนวณ Friction Offset (+${effVal.toFixed(4)}s เทียบค่าเฉลี่ย ±0.006s) ใน GP`
    },
    {
      field: "X-Ray: Hidden State & Dead Nodes",
      val: xr ? `${xr.hiddenState || "Direct"} (Dead: ${xr.deadNodesCount || 0} • Conf ${Math.round((xr.confidence || 0) * 100)}%)` : "ไม่ได้แนบภาพ X-Ray",
      badgeCls: xr ? (xrEligible ? "ei" : "warn") : "ref",
      usage: xr
        ? (xrEligible ? "🔵 ใช้ดัน EI Boost (±22% ขยาย/ลด Hidden) & WR Tie-Breaker (หัก 2.0/โหนด)" : "⚠️ ไม่ถูกส่งเข้า Lab (Conf < 50% หรือ Mismatch)")
        : "⚪ ยังไม่ได้ใช้ (สแกน X-Ray ก่อนเก็บเข้าคลังได้)"
    },
    {
      field: "X-Ray: Dead Rays (ตรวจจาก inPcts < 15%)",
      val: xr ? (xrDeadRays.length > 0 ? `พบ ${xrDeadRays.length} เส้น (${xrDeadRays.map(n => "Ray " + n).join(", ")})` : "ไม่มี Ray ดับ (ทำงานครบทุกเส้น)") : "ไม่ได้แนบภาพ X-Ray",
      badgeCls: xr ? (xrEligible ? "ei" : "warn") : "ref",
      usage: xr
        ? (xrEligible ? "🔵 ตรวจย้อนหลังอัตโนมัติ → ดัน EI ลด Rays (+16%+) & Tie-Breaker (หัก 1.2/เส้น)" : "⚠️ ไม่ถูกส่งเข้า Lab")
        : "⚪ ยังไม่ได้ใช้"
    },
    {
      field: "X-Ray: Outer Rays & Weak Senses",
      val: xr ? `ขอบนอก: ${xr.outerRays || "-"} • Sensor จาง: ${(xr.weakSenses && xr.weakSenses.length) ? xr.weakSenses.join(", ") : "ไม่มี"}` : "ไม่ได้แนบภาพ X-Ray",
      badgeCls: xr ? (xrEligible ? "ei" : "warn") : "ref",
      usage: xr
        ? (xrEligible ? "🔵 ดัน EI ลด Rays/ปรับ FOV (+15%) หรือปิด Sensor จาง (+20–24%) & Tie-Breaker" : "⚠️ ไม่ถูกส่งเข้า Lab")
        : "⚪ ยังไม่ได้ใช้"
    },
    {
      field: "ประวัติรันเต็ม (rawLogs) & จุดย่อ (points)",
      val: `rawLogs: ${rawLogsCnt} รอบเต็ม • points: ${ptsCnt} จุดย่อ`,
      badgeCls: rawLogsCnt > 0 || ptsCnt > 0 ? "resume" : "ref",
      usage: rawLogsCnt > 0 ? "🟣 ใช้ดึงกลับมารันต่อแบบ Lossless 100% (ปุ่ม ↩️ รันต่อ)" : (ptsCnt > 0 ? "🟣 สำรองกู้คืนกราฟ & ดึงรันต่อแบบย่อ" : "⚪ ไม่มีประวัติรายรอบ (บันทึกแบบกรอกมือ)")
    },
    {
      field: "ข้อมูลอ้างอิง (Early≤30G, Pop, MaxGen, Tags, Note, TrackMeta)",
      val: `Early: ${tr.earlyTime ? fmtTime(tr.earlyTime) : "-"} • Pop: ${tr.pop || "-"} • MaxGen: ${tr.maxGen || 0} • Tags: ${(tr.topTags && tr.topTags.length) ? tr.topTags.join(", ") : "-"}${tr.note ? " • Note: " + tr.note : ""}`,
      badgeCls: "ref",
      usage: "⚪ เก็บแสดงผลในตาราง / กราฟ / รายงาน Copy (ไม่ได้ป้อนเป็นแกนใน GP)"
    }
  ];

  // Build Saved X-Ray Bars section
  let xrayDetailHtml = "";
  if (xr) {
    const barCol = (p) => p >= 55 ? "#10B981" : (p >= 20 ? "#F59E0B" : "#EF4444");
    const nRays = Number(xr.detectedRays) || 0;
    const slots = Array.isArray(xr.senseSlots) ? xr.senseSlots : [];
    const inPcts = Array.isArray(xr.inPcts) ? xr.inPcts : [];
    const hlPcts = Array.isArray(xr.hlPcts) ? xr.hlPcts : [];

    const inRows = inPcts.map((p, i) => {
      let lbl;
      let deadTag = "";
      if (i < nRays) {
        lbl = `Ray ${i + 1}${i === 0 ? " (ซ้าย)" : (i === nRays - 1 ? " (ขวา)" : "")}`;
        if (Number(p) < 15) deadTag = " ⚠️";
      } else {
        const s = slots[i - nRays];
        lbl = s ? s.label : `Sense #${i - nRays + 1}`;
      }
      return `<div class="tdm-bar-row"><span style="color:${deadTag ? "#FCA5A5" : "#CBD5E1"};font-weight:${deadTag ? 800 : 600};">${escapeHtml(lbl)}${deadTag}</span><div class="tdm-bar-track"><div class="tdm-bar-fill" style="width:${p}%;background:${barCol(p)};"></div></div><strong style="text-align:right;color:${barCol(p)};">${p}%</strong></div>`;
    }).join("");

    const hlRows = hlPcts.length > 0
      ? hlPcts.map((p, i) => `<div class="tdm-bar-row"><span style="color:#CBD5E1;">Hidden #${i + 1}</span><div class="tdm-bar-track"><div class="tdm-bar-fill" style="width:${p}%;background:${barCol(p)};"></div></div><strong style="text-align:right;color:${barCol(p)};">${p}%</strong></div>`).join("")
      : `<div style="font-size:0.72rem;color:#64748B;">Direct Architecture (ไม่มี Hidden Layer)</div>`;

    xrayDetailHtml = `
      <div class="tdm-sec">
        <div class="tdm-sec-head">
          <span>🩻 ข้อมูล Brain X-Ray ที่บันทึกไว้ (สแกนจริง + ตรวจ Ray ดับย้อนหลัง)</span>
          <span class="badge ${xrEligible ? "green" : "amber"}">${xrEligible ? `✅ ใช้งานใน Lab (Conf ${Math.round((xr.confidence || 0) * 100)}%)` : "⚠️ ไม่ผ่านเกณฑ์ Lab"}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;font-size:0.72rem;">
          <span class="tdm-use-tag ${xr.hiddenState === "dead" ? "warn" : "gp"}">Hidden: ${escapeHtml(xr.hiddenState || "Direct")}${xr.deadNodesCount ? ` (${xr.deadNodesCount} ตาย)` : ""}</span>
          <span class="tdm-use-tag ${xrDeadRays.length > 0 ? "warn" : "gp"}">Dead Rays (&lt;15%): ${xrDeadRays.length > 0 ? xrDeadRays.map(n => "Ray " + n).join(", ") : "ไม่มี"}</span>
          <span class="tdm-use-tag ${xr.outerRays === "dim" ? "warn" : "ei"}">Outer Rays: ${escapeHtml(xr.outerRays || "-")}</span>
          <span class="tdm-use-tag ${(xr.weakSenses && xr.weakSenses.length) ? "warn" : "ei"}">Weak Senses: ${(xr.weakSenses && xr.weakSenses.length) ? escapeHtml(xr.weakSenses.join(", ")) : "ไม่มี"}</span>
          ${xrPenalty !== null ? `<span class="tdm-use-tag ref">Tie-Breaker Penalty: ${xrPenalty.toFixed(1)} (ยิ่งต่ำยิ่งคลีน)</span>` : ""}
          <span class="tdm-use-tag ref">Mode: ${escapeHtml(xr.imageMode || "-")} • Scan ${xr.scanMs || 0}ms${xr.ocrMs ? ` / OCR ${xr.ocrMs}ms` : ""}</span>
        </div>
        <div class="tdm-bar-grid" style="margin-top:4px;">
          <div>
            <div style="font-size:0.7rem;color:#94A3B8;font-weight:700;margin-bottom:5px;">INPUTS (${nRays} RAYS + ${xr.detectedSenseNodes || 0} SENSES)</div>
            ${inRows || `<div style="font-size:0.72rem;color:#64748B;">ไม่มีข้อมูลเปอร์เซ็นต์ Input</div>`}
          </div>
          <div>
            <div style="font-size:0.7rem;color:#94A3B8;font-weight:700;margin-bottom:5px;">HIDDEN NODES (${hlPcts.length} โหนด)</div>
            ${hlRows}
          </div>
        </div>
      </div>
    `;
  } else {
    xrayDetailHtml = `
      <div class="tdm-sec">
        <div class="tdm-sec-head">
          <span>🩻 ข้อมูล Brain X-Ray</span>
          <span class="badge neutral">ไม่ได้แนบ</span>
        </div>
        <div style="font-size:0.75rem;color:#94A3B8;">สมองนี้ถูกเก็บเข้าคลังโดยไม่ได้สแกน Brain X-Ray (หากต้องการสแกนเพิ่ม สามารถกด <strong>↩️ รันต่อ</strong> แล้วสแกน X-Ray ก่อนเก็บเข้าคลังใหม่ได้)</div>
      </div>
    `;
  }

  // Build Run History Table (prefer rawLogs, fallback to points)
  const logRowsData = rawLogsCnt > 0
    ? tr.rawLogs.map(l => ({
        gen: l.gen, time: l.time || 0, dnf: !!(l.dnf || !l.time || l.time <= 0),
        stag: l.stag || 0, phase: l.phaseKey || "-",
        rate: l.recParams ? l.recParams.rate : "-",
        str: l.recParams ? Number(l.recParams.strength || 0).toFixed(2) : "-",
        cross: l.recParams ? l.recParams.crossover : "-",
        note: [Array.isArray(l.tags) && l.tags.length ? l.tags.join(", ") : "", l.comment || ""].filter(Boolean).join(" • ")
      }))
    : (Array.isArray(tr.points) ? tr.points.map(pt => ({
        gen: pt.g, time: pt.t || 0, dnf: !!(pt.d || !pt.t || pt.t <= 0),
        stag: "-", phase: pt.p || "-", rate: pt.r || "-",
        str: pt.s ? Number(pt.s).toFixed(2) : "-", cross: pt.c || "-", note: ""
      })) : []);

  const logTableHtml = logRowsData.length > 0
    ? `
      <div class="tdm-log-wrap">
        <table class="tdm-audit-table">
          <thead>
            <tr><th>Gen</th><th>เวลา</th><th>Stag</th><th>Phase</th><th>Rate / Str / Cross</th><th>Tags / หมายเหตุ</th></tr>
          </thead>
          <tbody>
            ${logRowsData.map(row => `
              <tr>
                <td style="font-weight:700;color:#7DD3FC;">G${row.gen}</td>
                <td style="font-variant-numeric:tabular-nums;font-weight:700;color:${row.dnf ? "#FCA5A5" : (tr.pb && Math.abs(row.time - tr.pb) < 0.002 ? "#6EE7B7" : "#F8FAFC")};">${row.dnf ? "DNF" : fmtTime(row.time)}</td>
                <td style="color:#94A3B8;">${row.stag}</td>
                <td><span class="tdm-use-tag ${row.phase === "shock" ? "warn" : "ref"}">${escapeHtml(String(row.phase).toUpperCase())}</span></td>
                <td style="font-variant-numeric:tabular-nums;color:#CBD5E1;">R:${row.rate}% • S:${row.str} • C:${row.cross}%</td>
                <td style="color:#94A3B8;">${row.note ? escapeHtml(row.note) : "-"}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `
    : `<div style="font-size:0.74rem;color:#64748B;">ไม่มี Log รายรอบ (สมองนี้ถูกเพิ่มด้วยการบันทึกผลเก่า)</div>`;

  const dialog = document.getElementById("trialDetailModalDialog");
  dialog.innerHTML = `
    <div class="tdm-header">
      <div class="tdm-title-wrap">
        <div class="tdm-title">
          <span>🔬 ข้อมูลสมองลองที่ #${displayNum}</span>
          <span class="badge neutral">~${b.weights || 0}w</span>
          <span class="badge neutral">${escapeHtml(tr.model || currentModel)}</span>
          ${isChamp ? `<span class="pb-champ-tag">👑 แชมป์ PB</span>` : ""}
          ${isExcl ? `<span class="badge red">🚫 เว้นจาก Lab</span>` : `<span class="badge green">🧪 คิดใน GP/fANOVA</span>`}
          ${stopReasonBadgeHtml(stopR)}
        </div>
        <div class="tdm-sub">ID: ${escapeHtml(tr.id)} • บันทึกเมื่อ: ${escapeHtml(createdStr)} • สนาม: ${escapeHtml((tr.trackMeta && tr.trackMeta.name) || r.track.name)}</div>
      </div>
      <button type="button" class="tdm-close" onclick="closeTrialDetailModal()">✕ ปิด</button>
    </div>

    <div class="tdm-body">
      <div class="tdm-kpi-grid">
        <div class="tdm-kpi">
          <div class="tdm-kpi-lbl">🏆 สถิติเวลา (PB)</div>
          <div class="tdm-kpi-val" style="color:${isChamp ? "#6EE7B7" : "#F8FAFC"};">${tr.pb ? fmtTime(tr.pb) : "DNF"} <span style="font-size:0.74rem;color:#94A3B8;">${tr.pb ? `@G${tr.pbGen || 0}` : ""}</span></div>
          <div class="tdm-kpi-sub">Early ≤30G: <strong>${tr.earlyTime ? fmtTime(tr.earlyTime) : "-"}</strong> • จบ ${tr.finishedCount || 0}/${tr.totalLogs || logRowsData.length} รอบ</div>
        </div>
        <div class="tdm-kpi">
          <div class="tdm-kpi-lbl">🧠 โครงสร้างสมอง (9 แกน)</div>
          <div class="tdm-kpi-val" style="font-size:0.84rem;">${b.rays}R / ${b.fov}° / Rng ${b.range} (~${rangeM}m) / C${b.curvePreview}</div>
          <div class="tdm-kpi-sub">${escapeHtml(b.hiddenLabel || hiddenKeyToLabel(b.hiddenKey))} • Senses: <strong>${escapeHtml(sTxt)}</strong> • Pop ${tr.pop || "-"}</div>
        </div>
        <div class="tdm-kpi">
          <div class="tdm-kpi-lbl">📐 การถ่วงน้ำหนักใน GP</div>
          <div class="tdm-kpi-val" style="color:${isExcl ? "#FCA5A5" : "#7DD3FC"};">${isExcl ? "เว้นออกชั่วคราว" : `Noise ${noiseMult.toFixed(1)}×`}</div>
          <div class="tdm-kpi-sub">MaxGen ${tr.maxGen || 0} • ⚡${shocks} Shk • ⏳${maxStag}G • DNF ${Math.round(dnfRatio * 100)}%</div>
        </div>
        <div class="tdm-kpi">
          <div class="tdm-kpi-lbl">💾 ความครบถ้วนของข้อมูลที่เมม</div>
          <div class="tdm-kpi-val" style="font-size:0.84rem;">${xr ? "🩻 X-Ray ✅" : "🩻 X-Ray —"} • ${rawLogsCnt > 0 ? `📜 ${rawLogsCnt} Logs` : `📍 ${ptsCnt} pts`}</div>
          <div class="tdm-kpi-sub">ขนาดข้อมูล: <strong>${jsonKb} KB</strong> • ${rawLogsCnt > 0 ? "รองรับดึงรันต่อ Lossless 100%" : "ไม่มี Raw Logs"}</div>
        </div>
      </div>

      <div class="tdm-sec">
        <div class="tdm-sec-head">
          <span>🧭 แผนผังการใช้งานข้อมูล ("เก็บอะไรไว้บ้าง → ถูกเอาไปใช้คุ้มรึยัง?")</span>
          <span style="font-size:0.7rem;color:#94A3B8;font-weight:600;">🟢 GP/fANOVA • 🔵 EI/Tie-Breaker • 🟣 Resume • ⚪ แสดงผล</span>
        </div>
        <div style="overflow-x:auto;">
          <table class="tdm-audit-table">
            <thead>
              <tr><th style="width:24%;">หัวข้อข้อมูลที่บันทึก</th><th style="width:38%;">ค่าที่เก็บไว้ในสมองนี้</th><th style="width:38%;">สถานะการนำไปใช้งานจริง</th></tr>
            </thead>
            <tbody>
              ${auditRows.map(rw => `
                <tr>
                  <td style="font-weight:700;color:#E2E8F0;">${escapeHtml(rw.field)}</td>
                  <td style="color:#CBD5E1;font-variant-numeric:tabular-nums;">${escapeHtml(rw.val)}</td>
                  <td><span class="tdm-use-tag ${rw.badgeCls}">${escapeHtml(rw.usage)}</span></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      ${xrayDetailHtml}

      <div class="tdm-sec">
        <div class="tdm-sec-head">
          <span>📈 เส้นทาง Run History ที่บันทึกไว้ (${logRowsData.length} จุด)</span>
          <span style="font-size:0.7rem;color:#94A3B8;">${rawLogsCnt > 0 ? "เก็บข้อมูลเต็ม Lossless (กู้คืนพารามิเตอร์ & Tags ครบ)" : "ข้อมูลแบบย่อ (Compact Points)"}</span>
        </div>
        ${buildTrialMiniSparklineSvg(tr, (tr.trackMeta && tr.trackMeta.gold) || r.refGold, (tr.trackMeta && tr.trackMeta.target) || r.targetSec)}
        ${logTableHtml}
      </div>

      <div class="tdm-sec">
        <details>
          <summary style="cursor:pointer;font-size:0.78rem;font-weight:800;color:#94A3B8;">🧩 ดู Raw JSON ทั้งหมดที่เก็บใน LocalStorage (${jsonKb} KB)</summary>
          <div class="btn-row" style="margin-top:8px;">
            <button type="button" class="secondary" style="padding:4px 10px;font-size:0.71rem;" onclick="copyTrialDetailJson('${tr.id}')">📋 ก๊อป JSON สมองนี้</button>
          </div>
          <pre class="tdm-pre">${escapeHtml(jsonStr)}</pre>
        </details>
      </div>
    </div>

    <div class="tdm-footer">
      <div class="btn-row" style="gap:6px;">
        <button type="button" class="secondary" style="padding:5px 10px;font-size:0.74rem;" onclick="toggleTrialExcludeFromModal('${tr.id}')">${isExcl ? "✅ นำกลับมาร่วมคิดใน Lab" : "🚫 เว้นออกจาก GP/fANOVA"}</button>
        <button type="button" class="secondary" style="padding:5px 10px;font-size:0.74rem;" onclick="closeTrialDetailModal(); applyArchivedTrialBrain('${tr.id}');">🎯 โหลดสเปกนี้</button>
        <button type="button" class="primary" style="padding:5px 10px;font-size:0.74rem;" onclick="closeTrialDetailModal(); resumeArchivedTrial('${tr.id}');">↩️ ดึงกลับมารันต่อ (Lossless)</button>
      </div>
      <button type="button" class="secondary" style="padding:5px 12px;font-size:0.74rem;" onclick="closeTrialDetailModal()">ปิด</button>
    </div>
  `;

  document.getElementById("trialDetailModalOverlay").classList.add("open");
}
