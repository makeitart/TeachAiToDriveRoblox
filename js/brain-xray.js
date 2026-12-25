// =========================================================================
// js/brain-xray.js — Brain X-Ray Scanner (Release 3.6.7 • Image-First OCR + Dead-Node & Dead-Ray Guard)
// 100% Optional & Independent from Live Tuning • Auto-Crop 2-Stage •
// Circle Ring Detector • Slider-Bar Rays/Senses Split • Fixed-Order Sense
// Subsequence Mapper • Luma-Drop + Tight-Band % Engine • 2-ROI OCR
// =========================================================================

let pendingBrainXray = null;
let xrayTesseractPromise = null;
let lastXraySourceImg = null;
let lastXrayRenderCache = null;
let xrayViewMode = "overlay";

function hasPendingXrayData(x) {
  const obj = x || pendingBrainXray;
  if (!obj) return false;
  return !!(obj.hiddenState || obj.outerRays || (Array.isArray(obj.weakSenses) && obj.weakSenses.length > 0) || obj.detectedInputs);
}

function isXrayEligibleForLab(x, targetBrain) {
  if (!x || x.mismatch || (Number(x.confidence) || 0) < 0.5) return false;
  if (targetBrain && x.brainSig && typeof brainSigKey === "function") {
    return x.brainSig === brainSigKey(targetBrain);
  }
  return true;
}

// Release 3.6.2: Retroactive Dead-Ray Detector (works on both fresh scans & older archived trials via inPcts!)
function getDeadRaysFromXray(xray) {
  if (!xray) return [];
  if (Array.isArray(xray.deadRays)) return xray.deadRays;
  const nRays = Math.max(0, Number(xray.detectedRays) || 0);
  if (nRays === 0 || !Array.isArray(xray.inPcts) || xray.inPcts.length === 0) return [];
  const lim = Math.min(nRays, xray.inPcts.length);
  const dead = [];
  for (let i = 0; i < lim; i++) {
    if (Number(xray.inPcts[i]) < 15) dead.push(i + 1);
  }
  return dead;
}

function clearPendingXray(silent) {
  pendingBrainXray = null;
  lastXraySourceImg = null;
  lastXrayRenderCache = null;
  const wrap = document.getElementById("xrayViewerWrap");
  const hint = document.getElementById("xrayDropHint");
  const guard = document.getElementById("xrayGuardBox");
  const ocrSt = document.getElementById("xrayOcrStatus");
  const rescanBtn = document.getElementById("xrayRescanBtn");
  if (wrap) wrap.style.display = "none";
  if (hint) hint.style.display = "block";
  if (guard) { guard.style.display = "none"; guard.innerHTML = ""; }
  if (ocrSt) ocrSt.textContent = "OCR: พร้อมทำงานแบบ Lazy-load (ไม่โหลด Tesseract จนกว่าจะวางรูป)";
  if (rescanBtn) rescanBtn.disabled = true;
  renderXrayUi();
  if (!silent && typeof updateConsole === "function") updateConsole();
}

function rescanBrainXray() {
  if (!lastXraySourceImg) {
    if (typeof showToast === "function") showToast("ยังไม่มีภาพในหน่วยความจำ — เลือกไฟล์หรือกด Ctrl+V วางภาพก่อนครับ");
    return;
  }
  processBrainXrayImage(lastXraySourceImg);
}

function setXrayViewMode(mode) {
  xrayViewMode = mode || "overlay";
  document.querySelectorAll(".xray-mode-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.xmode === xrayViewMode);
  });
  drawXrayCanvasView();
}

function formatXrayBadgeHtml(xray) {
  if (!hasPendingXrayData(xray)) return "";
  const parts = [];
  if (xray.mismatch) {
    parts.push(`<span class="xray-pill is-warn" title="X-Ray: สเปกไม่ตรงคอนโซล">🩻 Mismatch</span>`);
  } else if (xray.hiddenState === "hot") {
    parts.push(`<span class="xray-pill" title="X-Ray: ทุก Hidden Node ทำงานหนัก">🩻 Hot</span>`);
  } else if (xray.hiddenState === "dead") {
    parts.push(`<span class="xray-pill is-warn" title="X-Ray: พบ Hidden Node ตาย/จาง">🩻 ${xray.deadNodesCount || 1} Dead</span>`);
  } else if (xray.hiddenState === "ok") {
    parts.push(`<span class="xray-pill" title="X-Ray: ขนาด Hidden Layer พอดี">🩻 OK</span>`);
  }
  if (!xray.mismatch && xray.outerRays === "dim") {
    parts.push(`<span class="xray-pill is-warn" title="X-Ray: Ray ขอบนอกจางทั้งซ้าย-ขวา">🩻 ขอบจาง</span>`);
  }
  const deadRays = getDeadRaysFromXray(xray);
  if (!xray.mismatch && deadRays.length > 0) {
    parts.push(`<span class="xray-pill is-warn" title="X-Ray: พบ Ray ดับ/ซ้ำซ้อน (${deadRays.map(r => "Ray " + r).join(", ")})">🩻 ${deadRays.length} Ray ดับ</span>`);
  }
  if (!xray.mismatch && Array.isArray(xray.weakSenses) && xray.weakSenses.length > 0) {
    const lbls = { speed: "Spd", steering: "Str", slip: "Slp", trackPos: "Pos", curvePreview: "Crv" };
    parts.push(`<span class="xray-pill is-warn" title="X-Ray: Sensor เส้นจาง">🩻 ${xray.weakSenses.map(k => lbls[k] || k).join("+")} จาง</span>`);
  }
  return parts.join("");
}

function formatXraySummaryText(xray) {
  if (!hasPendingXrayData(xray)) return "";
  const bits = [];
  if (xray.hiddenState) bits.push(`Hidden:${xray.hiddenState}${xray.deadNodesCount ? "(" + xray.deadNodesCount + ")" : ""}`);
  if (xray.outerRays === "dim") bits.push("OuterRays:Dim");
  const deadRays = getDeadRaysFromXray(xray);
  if (deadRays.length > 0) bits.push(`DeadRays:${deadRays.map(r => "R" + r).join("+")}`);
  if (Array.isArray(xray.weakSenses) && xray.weakSenses.length > 0) bits.push(`Weak:${xray.weakSenses.join("+")}`);
  if (typeof xray.confidence === "number") bits.push(`Conf:${Math.round(xray.confidence * 100)}%`);
  if (xray.mismatch) bits.push("MISMATCH");
  return bits.join(", ");
}

function loadTesseractLazy() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (xrayTesseractPromise) return xrayTesseractPromise;
  xrayTesseractPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
    s.async = true;
    s.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error("Tesseract unavailable"));
    s.onerror = () => reject(new Error("Failed to load Tesseract CDN"));
    document.head.appendChild(s);
  });
  return xrayTesseractPromise;
}

function loadImageFromBlob(blob) {
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    lastXraySourceImg = img;
    processBrainXrayImage(img);
  };
  img.src = url;
}

function handleXrayFileSelect(input) {
  const f = input && input.files && input.files[0];
  if (f) loadImageFromBlob(f);
  if (input) input.value = "";
}

async function pasteXrayFromClipboard() {
  if (!navigator.clipboard || !navigator.clipboard.read) {
    if (typeof showToast === "function") showToast("เบราว์เซอร์ไม่รองรับปุ่มอ่านคลิปบอร์ด — กด Ctrl+V หรือลากไฟล์วางลงกรอบได้เลยครับ");
    return;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imgType = item.types.find(t => t.startsWith("image/"));
      if (imgType) {
        const blob = await item.getType(imgType);
        loadImageFromBlob(blob);
        return;
      }
    }
    if (typeof showToast === "function") showToast("ไม่พบภาพในคลิปบอร์ด — กด PrtSc จากเกมก่อนแล้วลองใหม่");
  } catch (e) {
    if (typeof showToast === "function") showToast("กด Ctrl+V เพื่อวางภาพโดยตรง หรือลากไฟล์ลงกรอบได้เลยครับ");
  }
}

// Release 3.5.3: Ctrl+V paste works strictly inside the Brain X-Ray sub-tab (no auto-tab-hijack!)
window.addEventListener("paste", (ev) => {
  const tag = document.activeElement ? document.activeElement.tagName : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || (document.activeElement && document.activeElement.isContentEditable)) return;
  const labView = document.getElementById("viewLab");
  const xrayPane = document.getElementById("labPaneXray");
  const isXrayOpen = !!(labView && labView.classList.contains("active") && xrayPane && xrayPane.style.display !== "none");
  if (!isXrayOpen) return;
  const items = (ev.clipboardData && ev.clipboardData.items) ? Array.from(ev.clipboardData.items) : [];
  const imgItem = items.find(it => it.type && it.type.startsWith("image/"));
  if (!imgItem) return;
  ev.preventDefault();
  loadImageFromBlob(imgItem.getAsFile());
});

// Drag & Drop support on DropZone
window.addEventListener("DOMContentLoaded", () => {
  const dz = document.getElementById("xrayDropZone");
  if (!dz) return;
  ["dragenter", "dragover"].forEach(evt => dz.addEventListener(evt, e => { e.preventDefault(); dz.classList.add("dragover"); }));
  ["dragleave", "drop"].forEach(evt => dz.addEventListener(evt, e => { e.preventDefault(); dz.classList.remove("dragover"); }));
  dz.addEventListener("drop", e => {
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f && f.type.startsWith("image/")) loadImageFromBlob(f);
  });
});

// Outward-Scan Left Spec Sheet Card Detector (immune to top tabs, taskbar & direct crops)
function detectLeftSpecCard(ctx, W, H) {
  if (W < 700 || (W / H) < 1.42) return null;
  const data = ctx.getImageData(0, 0, W, H).data;
  const isWhite = (x, y) => {
    const i = (y * W + x) * 4;
    return data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240;
  };
  let topW = 0, topN = 0;
  for (let y = Math.floor(H * 0.04); y < Math.floor(H * 0.20); y += 2) {
    for (let x = 0; x < W; x += 4) { topN++; if (isWhite(x, y)) topW++; }
  }
  if (topN > 0 && (topW / topN) > 0.72) return null;

  let minGapW = 1;
  const gy0 = Math.floor(H * 0.30), gy1 = Math.floor(H * 0.90);
  for (let x = Math.floor(W * 0.47); x <= Math.floor(W * 0.53); x += 2) {
    let cW = 0, cN = 0;
    for (let y = gy0; y < gy1; y += 2) { cN++; if (isWhite(x, y)) cW++; }
    minGapW = Math.min(minGapW, cW / Math.max(1, cN));
  }
  if (minGapW > 0.35) return null;

  const leftMaxX = Math.floor(W * 0.51);
  let x0 = -1, x1 = -1;
  for (let x = 0; x < leftMaxX; x += 2) {
    let cW = 0, cN = 0;
    for (let y = Math.floor(H * 0.32); y < Math.floor(H * 0.86); y += 2) { cN++; if (isWhite(x, y)) cW++; }
    if (cW / Math.max(1, cN) > 0.52) { if (x0 < 0) x0 = x; x1 = x; }
  }
  if (x0 < Math.floor(W * 0.008) || (x1 - x0) < W * 0.35 || (x1 - x0) > W * 0.50) return null;

  const rowWhiteFrac = (y) => {
    let rW = 0, rN = 0;
    for (let x = x0 + 10; x < x1 - 10; x += 2) { rN++; if (isWhite(x, y)) rW++; }
    return rW / Math.max(1, rN);
  };
  let y0 = Math.floor(H * 0.24);
  for (let y = Math.floor(H * 0.30); y >= Math.floor(H * 0.16); y--) {
    if (rowWhiteFrac(y) < 0.30) { y0 = y + 1; break; }
  }
  while (y0 < Math.floor(H * 0.35) && rowWhiteFrac(y0) < 0.48) y0++;

  let y1 = H - 1;
  for (let y = Math.floor(H * 0.86); y < H; y++) {
    if (rowWhiteFrac(y) < 0.30) { y1 = y - 1; break; }
  }
  if ((y1 - y0) < H * 0.50) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// Release 3.5.3: Image-First split of Rays vs Extra Senses using horizontal slider bars!
function detectRaysVsSenses(inCol, imgData, diagW, diagH) {
  if (!inCol || !inCol.centers || inCol.centers.length === 0) {
    return { detectedRays: 0, detectedSenseNodes: 0, splitMethod: "none" };
  }
  const n = inCol.centers.length;
  // Primary: horizontal grey-blue slider bars left of every Extra Sense node (x = 42%..88% of inCol.x)
  if (inCol.x >= 55) {
    const sx0 = Math.max(0, Math.round(inCol.x * 0.42));
    const sx1 = Math.min(diagW - 1, Math.round(inCol.x * 0.88));
    const spanX = Math.max(1, sx1 - sx0 + 1);
    const halfBand = Math.max(3, Math.round(inCol.rMed * 0.65));
    const scores = inCol.centers.map(yc => {
      let bestFrac = 0;
      const yA = Math.max(0, Math.round(yc - halfBand));
      const yB = Math.min(diagH - 1, Math.round(yc + halfBand));
      for (let y = yA; y <= yB; y++) {
        let hit = 0;
        for (let x = sx0; x <= sx1; x++) {
          const p = (y * diagW + x) * 4;
          const R = imgData[p], G = imgData[p + 1], B = imgData[p + 2];
          const isBar = (B > 175 && R < 234 && G < 239 && B >= R && (B - R) <= 45);
          const isTick = (R < 110 && G < 130 && B > 65 && B < 195);
          if (isBar || isTick) hit++;
        }
        const frac = hit / spanX;
        if (frac > bestFrac) bestFrac = frac;
      }
      return bestFrac;
    });
    // Extra Senses always form a contiguous block at the bottom of the input column
    let senseCnt = 0;
    for (let i = n - 1; i >= 0; i--) {
      if (scores[i] >= 0.48) senseCnt++;
      else break;
    }
    if (senseCnt > 0 && senseCnt < n) {
      return { detectedRays: n - senseCnt, detectedSenseNodes: senseCnt, splitMethod: "slider_bars" };
    }
    if (senseCnt === 0) {
      return { detectedRays: n, detectedSenseNodes: 0, splitMethod: "slider_bars_rays_only" };
    }
  }

  // Fallback ONLY for tight crops where slider bars were cut off: vertical gap jump
  if (n >= 4) {
    const gaps = [];
    for (let i = 0; i < n - 1; i++) gaps.push(inCol.centers[i + 1] - inCol.centers[i]);
    const sortedTop = gaps.slice(0, Math.max(2, Math.floor(n / 2))).sort((a, b) => a - b);
    const medTop = sortedTop[Math.floor(sortedTop.length / 2)] || 12;
    let bestIdx = -1, bestRatio = 1.45;
    for (let i = 1; i < n - 1; i++) {
      const ratio = gaps[i] / Math.max(1, medTop);
      if (ratio > bestRatio && (n - 1 - i) <= 8) {
        bestRatio = ratio;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      const rays = bestIdx + 1;
      return { detectedRays: rays, detectedSenseNodes: n - rays, splitMethod: "gap_fallback" };
    }
  }
  return { detectedRays: n, detectedSenseNodes: 0, splitMethod: "all_rays" };
}

// Release 3.5.3: Fixed-order game subsequence mapper (Speed -> Steer -> Slip -> Offset+Angle -> Curve 1..3)
function reconcileSenseNodes(K, ocrLines, fullText, senseNodeYs, cropY, scale) {
  if (K <= 0) {
    return {
      senseSlots: [],
      detectedSenses: { speed: false, steering: false, slip: false, trackPos: false, curvePreview: 0 },
      resolved: true
    };
  }
  const classifyToken = (txt) => {
    const t = (txt || "").toLowerCase();
    if (/sp[e3][e3]d|\bspd\b/.test(t)) return "speed";
    if (/st[e3][e3]r/.test(t)) return "steering";
    if (/s[l1i][i1l]p|s[l1i]it|\bslp\b/.test(t)) return "slip";
    if (/[o0]ff?s[e3]t|ffset/.test(t)) return "offset";
    if (/ang[l1i][e3]|ngle/.test(t)) return "angle";
    if (/curv[e3]?|\bcrv\b/.test(t)) return "curve";
    return null;
  };

  const fullLow = (fullText || "").toLowerCase();
  let hasSpeed = /sp[e3][e3]d|\bspd\b/.test(fullLow);
  let hasSteer = /st[e3][e3]r/.test(fullLow);
  let hasSlip = /s[l1i][i1l]p|s[l1i]it|\bslp\b/.test(fullLow);
  let hasOffset = /[o0]ff?s[e3]t|ffset/.test(fullLow);
  let hasAngle = /ang[l1i][e3]|ngle/.test(fullLow);
  let hasTrackPos = hasOffset || hasAngle;
  const curveRegexHits = (fullLow.match(/curv[e3]?|\bcrv\b/g) || []).length;
  let maxCurveDigit = 0;
  const digitMatches = fullLow.matchAll(/(?:curv[e3]?|\bcrv\b)[^0-9\n]{0,3}([123])/g);
  for (const m of digitMatches) {
    maxCurveDigit = Math.max(maxCurveDigit, parseInt(m[1], 10));
  }
  let hasCurve = curveRegexHits > 0 || maxCurveDigit > 0;

  // Map individual OCR lines to nearest sense node index (0..K-1) for partial-OCR fallback & sandwich repair
  const slotHits = new Array(K).fill(null);
  if (Array.isArray(ocrLines) && Array.isArray(senseNodeYs) && senseNodeYs.length === K) {
    for (const ln of ocrLines) {
      const tok = classifyToken(ln.text);
      if (!tok || !ln.bbox) continue;
      const yDiag = cropY + ((ln.bbox.y0 + ln.bbox.y1) / 2) / scale;
      let bestI = 0, bestD = Infinity;
      for (let i = 0; i < K; i++) {
        const d = Math.abs(senseNodeYs[i] - yDiag);
        if (d < bestD) { bestD = d; bestI = i; }
      }
      slotHits[bestI] = tok;
      if (tok === "speed") hasSpeed = true;
      if (tok === "steering") hasSteer = true;
      if (tok === "slip") hasSlip = true;
      if (tok === "offset") { hasOffset = true; hasTrackPos = true; }
      if (tok === "angle") { hasAngle = true; hasTrackPos = true; }
      if (tok === "curve") hasCurve = true;
    }
  }

  // Sandwich / adjacency repair on slotHits using strict game order!
  for (let i = 0; i < K; i++) {
    if (slotHits[i] === "offset" && i + 1 < K && !slotHits[i + 1]) slotHits[i + 1] = "angle";
    if (slotHits[i] === "angle" && i - 1 >= 0 && !slotHits[i - 1]) slotHits[i - 1] = "offset";
  }
  if (!slotHits[0] && K >= 2 && slotHits[1] === "steering") { slotHits[0] = "speed"; hasSpeed = true; }
  for (let i = 1; i < K - 1; i++) {
    if (!slotHits[i] && slotHits[i - 1] === "speed" && slotHits[i + 1] === "slip") { slotHits[i] = "steering"; hasSteer = true; }
    if (!slotHits[i] && slotHits[i - 1] === "steering" && slotHits[i + 1] === "offset") { slotHits[i] = "slip"; hasSlip = true; }
  }
  // If any slot is "curve", everything from that slot to K-1 (up to 3) is Curve!
  const firstCurveIdx = slotHits.indexOf("curve");
  if (firstCurveIdx >= 0 && (K - firstCurveIdx) <= 3) {
    for (let i = firstCurveIdx; i < K; i++) slotHits[i] = "curve";
    hasCurve = true;
  }

  // Reconcile full subsequence against exact K
  const baseCnt = (hasSpeed ? 1 : 0) + (hasSteer ? 1 : 0) + (hasSlip ? 1 : 0) + (hasTrackPos ? 2 : 0);
  let curveCount = 0;
  if (hasCurve) {
    const rem = K - baseCnt;
    if (rem >= 1 && rem <= 3) curveCount = rem;
    else curveCount = Math.min(3, Math.max(1, curveRegexHits, maxCurveDigit));
  }

  if (baseCnt + curveCount === K) {
    const slots = [];
    if (hasSpeed) slots.push({ key: "speed", label: "Speed", fromOcr: true });
    if (hasSteer) slots.push({ key: "steering", label: "Steer", fromOcr: true });
    if (hasSlip) slots.push({ key: "slip", label: "Slip", fromOcr: true });
    if (hasTrackPos) {
      slots.push({ key: "trackPos", label: "Offset", fromOcr: true });
      slots.push({ key: "trackPos", label: "Angle", fromOcr: true });
    }
    for (let c = 1; c <= curveCount; c++) {
      slots.push({ key: "curvePreview", label: curveCount === 1 ? "Curve" : `Curve ${c}`, fromOcr: true });
    }
    return {
      senseSlots: slots,
      detectedSenses: { speed: hasSpeed, steering: hasSteer, slip: hasSlip, trackPos: hasTrackPos, curvePreview: curveCount },
      resolved: true
    };
  }

  // Honest partial fallback: keep matched y-slots, label unknowns cleanly as Sense #i (NEVER borrow from Live Tuning!)
  let cNum = 0;
  const totalCurvesInSlots = slotHits.filter(t => t === "curve").length;
  const slots = slotHits.map((tok, i) => {
    if (tok === "speed") return { key: "speed", label: "Speed", fromOcr: true };
    if (tok === "steering") return { key: "steering", label: "Steer", fromOcr: true };
    if (tok === "slip") return { key: "slip", label: "Slip", fromOcr: true };
    if (tok === "offset") return { key: "trackPos", label: "Offset", fromOcr: true };
    if (tok === "angle") return { key: "trackPos", label: "Angle", fromOcr: true };
    if (tok === "curve") {
      cNum++;
      return { key: "curvePreview", label: totalCurvesInSlots === 1 ? "Curve" : `Curve ${cNum}`, fromOcr: true };
    }
    return { key: null, label: `Sense #${i + 1}`, fromOcr: false };
  });
  return {
    senseSlots: slots,
    detectedSenses: null, // Not fully resolved -> avoid overwriting Live Tuning senses blindly
    resolved: false
  };
}

// Compute Weak Senses purely from Image-First senseSlots + inPcts (TrackPos requires BOTH Offset & Angle < 20%!)
function computeWeakSensesFromSlots(detectedRays, senseSlots, inPcts) {
  const weak = [];
  if (!Array.isArray(senseSlots) || !Array.isArray(inPcts)) return weak;
  const tpPcts = [];
  const curvePcts = [];
  for (let i = 0; i < senseSlots.length; i++) {
    const slot = senseSlots[i];
    const pct = inPcts[detectedRays + i];
    if (!slot || !slot.key || pct === undefined) continue;
    if (slot.key === "trackPos") tpPcts.push(pct);
    else if (slot.key === "curvePreview") curvePcts.push(pct);
    else if (pct < 20 && !weak.includes(slot.key)) weak.push(slot.key);
  }
  if (tpPcts.length >= 2 && tpPcts.every(p => p < 20)) weak.push("trackPos");
  if (curvePcts.length > 0 && curvePcts[curvePcts.length - 1] < 20) weak.push("curvePreview");
  return weak;
}

// Separate bridge: compare Image-First X-Ray results against Live Tuning specs (never alters scanned display!)
function refreshXrayTuningMatch() {
  const x = pendingBrainXray;
  if (!x) return;
  const r = (typeof lastRec !== "undefined" && lastRec) ? lastRec : (typeof computeRecommendation === "function" ? computeRecommendation() : null);
  const ab = (r && r.actualBrain) ? r.actualBrain : null;
  if (!ab) {
    x.mismatch = false;
    x.mismatchReasons = [];
    x.brainSig = "";
    return;
  }

  const reasons = [];
  if (x.scannedModel && typeof currentModel !== "undefined" && x.scannedModel !== currentModel) {
    reasons.push(`โมเดลในภาพคือ ${x.scannedModel} (หน้า Tuning เปิด ${currentModel})`);
  }
  const abRays = Number(ab.rays) || 0;
  if (x.detectedRays > 0 && x.detectedRays !== abRays) {
    reasons.push(`Rays ในภาพ ${x.detectedRays} (หน้า Tuning ตั้ง ${abRays})`);
  }
  const abHl = Array.isArray(ab.hiddenLayers)
    ? ab.hiddenLayers
    : (typeof keyToHiddenLayers === "function" ? keyToHiddenLayers(ab.hiddenKey) : []);
  const detHl = Array.isArray(x.detectedHiddenArr) ? x.detectedHiddenArr : [];
  if (detHl.join(",") !== abHl.join(",")) {
    const dTxt = detHl.length ? `${detHl.length}L(${detHl.join(",")})` : "Direct";
    const aTxt = abHl.length ? `${abHl.length}L(${abHl.join(",")})` : "Direct";
    reasons.push(`Hidden ในภาพ ${dTxt} (หน้า Tuning ตั้ง ${aTxt})`);
  }
  // Exact expected sense node count (TrackPos = 2 nodes: Offset + Angle!)
  const abSenseNodes = (ab.speed ? 1 : 0) + (ab.steering ? 1 : 0) + (ab.slip ? 1 : 0) + (ab.trackPos ? 2 : 0) + (Number(ab.curvePreview) || 0);
  if (x.detectedSenseNodes !== abSenseNodes) {
    reasons.push(`Extra Senses ในภาพ ${x.detectedSenseNodes} โหนด (หน้า Tuning ตั้ง ${abSenseNodes} โหนด)`);
  } else if (x.detectedSenses) {
    const ds = x.detectedSenses;
    const diffS = [];
    if (!!ds.speed !== !!ab.speed) diffS.push(`Speed:${ds.speed ? "ON" : "OFF"}`);
    if (!!ds.steering !== !!ab.steering) diffS.push(`Steer:${ds.steering ? "ON" : "OFF"}`);
    if (!!ds.slip !== !!ab.slip) diffS.push(`Slip:${ds.slip ? "ON" : "OFF"}`);
    if (!!ds.trackPos !== !!ab.trackPos) diffS.push(`TrackPos:${ds.trackPos ? "ON" : "OFF"}`);
    if ((Number(ds.curvePreview) || 0) !== (Number(ab.curvePreview) || 0)) diffS.push(`Curve:${ds.curvePreview}`);
    if (diffS.length > 0) reasons.push(`Sense ไม่ตรง (${diffS.join(", ")})`);
  }

  x.mismatch = reasons.length > 0;
  x.mismatchReasons = reasons;
  x.brainSig = (!x.mismatch && typeof brainSigKey === "function") ? brainSigKey(ab) : "";
}

function processBrainXrayImage(img) {
  const t0 = performance.now();

  const fullCvs = document.createElement("canvas");
  fullCvs.width = img.width; fullCvs.height = img.height;
  const fullCtx = fullCvs.getContext("2d");
  fullCtx.drawImage(img, 0, 0);

  const card = detectLeftSpecCard(fullCtx, img.width, img.height);
  const imageMode = card ? "fullscreen_2stage" : "direct_crop";
  let diagX = 0, diagY = 0, diagW = img.width, diagH = img.height;
  if (card) {
    diagX = card.x;
    diagY = card.y + Math.floor(card.h * 0.41);
    diagW = card.w;
    diagH = Math.floor(card.h * 0.53);
  }
  const diagCvs = document.createElement("canvas");
  diagCvs.width = diagW; diagCvs.height = diagH;
  const dCtx = diagCvs.getContext("2d");
  dCtx.drawImage(fullCvs, diagX, diagY, diagW, diagH, 0, 0, diagW, diagH);

  const imgData = dCtx.getImageData(0, 0, diagW, diagH).data;
  const linkStr = new Float32Array(diagW * diagH);
  const linkKind = new Uint8Array(diagW * diagH);
  const blueRing = new Uint8Array(diagW * diagH);
  const colLink = new Int32Array(diagW);
  const rowLink = new Int32Array(diagH);

  const xScanLo = card ? Math.floor(diagW * 0.30) : Math.floor(diagW * 0.25);
  const xScanHi = card ? Math.floor(diagW * 0.74) : Math.floor(diagW * 0.80);
  const yScanLo = card ? Math.floor(diagH * 0.08) : 0;
  const yScanHi = card ? Math.floor(diagH * 0.96) : diagH;

  for (let y = 0; y < diagH; y++) {
    for (let x = 0; x < diagW; x++) {
      const idx = y * diagW + x;
      const p = idx * 4;
      const R = imgData[p], G = imgData[p + 1], B = imgData[p + 2];
      const isPink = (R - G >= 16) && (R >= B - 12) && (R > 150) && (B > 105);
      const isTeal = (G - R >= 14) && (B - G <= 18) && (G > 110);
      const isBlue = (B - R >= 14) && (B - G >= 6) && (B >= 115) && (R <= 198);
      if (isPink || isTeal) {
        // Release 3.5.3: Luminance-drop energy (eliminates Teal vs Pink bias & Pink+Teal overlap cancellation!)
        const meanRgb = (R + G + B) / 3;
        linkStr[idx] = Math.max(0, Math.min(1, (252 - meanRgb) / 120));
        linkKind[idx] = isPink ? 1 : 2;
        if (x >= xScanLo && x < xScanHi && y >= yScanLo && y < yScanHi) {
          colLink[x]++; rowLink[y]++;
        }
      } else if (isBlue) {
        blueRing[idx] = 1;
      } else {
        // Include Pink+Teal overlapping blended synapse pixels right at node exit (greyish-lavender, not navy text)
        const meanRgb = (R + G + B) / 3;
        const minC = Math.min(R, G, B), maxC = Math.max(R, G, B);
        if (meanRgb < 244 && minC > 75 && (B - R) < 60 && (maxC - minC) >= 8) {
          linkStr[idx] = Math.max(0, Math.min(1, (252 - meanRgb) / 120));
        }
      }
    }
  }

  let lx0 = -1, lx1 = -1, ly0 = -1, ly1 = -1;
  for (let x = xScanLo; x < xScanHi; x++) if (colLink[x] >= 3) { if (lx0 < 0) lx0 = x; lx1 = x; }
  for (let y = yScanLo; y < yScanHi; y++) if (rowLink[y] >= 3) { if (ly0 < 0) ly0 = y; ly1 = y; }

  if (lx0 < 0 || (lx1 - lx0) < 40 || ly0 < 0 || (ly1 - ly0) < 40) {
    if (typeof showToast === "function") showToast("ไม่พบผังสมอง (เส้นชมพู/เขียว) ในภาพที่วาง — ลองแคปหน้า AI Lab ใหม่อีกครั้ง");
    return;
  }

  const netW = lx1 - lx0, netH = ly1 - ly0;
  const padX = Math.max(8, Math.floor(netW * 0.09));
  const rx0 = Math.max(0, lx0 - padX), rx1 = Math.min(diagW - 1, lx1 + padX);
  // Release 3.6.6: Expand vertical ring-scan bounds so 0%-dead edge nodes (e.g. bottom Curve 2 or top Ray 1) are never clipped
  const minSafeY0 = card ? Math.floor(diagH * 0.05) : 0;
  const padUp = card ? Math.max(18, Math.floor(netH * 0.30)) : Math.max(10, Math.floor(netH * 0.08));
  const ry0 = Math.max(minSafeY0, ly0 - padUp);
  const ry1 = Math.min(diagH - 1, Math.max(ly1 + Math.max(24, Math.floor(netH * 0.42)), Math.floor(diagH * 0.96)));

  const colW = rx1 - rx0 + 1;
  const colProf = new Float32Array(colW);
  for (let x = rx0; x <= rx1; x++) {
    let sum = 0;
    for (let y = ry0; y <= ry1; y++) sum += blueRing[y * diagW + x];
    colProf[x - rx0] = sum;
  }
  const kern = Math.max(5, (Math.round(netW * 0.06) | 1));
  const halfK = Math.floor(kern / 2);
  const smooth = new Float32Array(colW);
  let maxSmooth = 0;
  for (let i = 0; i < colW; i++) {
    let s = 0, c = 0;
    for (let k = -halfK; k <= halfK; k++) {
      const j = i + k;
      if (j >= 0 && j < colW) { s += colProf[j]; c++; }
    }
    smooth[i] = s / Math.max(1, c);
    if (smooth[i] > maxSmooth) maxSmooth = smooth[i];
  }

  const thresh = Math.max(2.5, maxSmooth * 0.14);
  const minSep = Math.max(18, Math.floor(netW * 0.20));
  const tmp = new Float32Array(smooth);
  const peaks = [];
  while (peaks.length < 4) {
    let bestI = -1, bestV = 0;
    for (let i = 0; i < colW; i++) if (tmp[i] > bestV) { bestV = tmp[i]; bestI = i; }
    if (bestI < 0 || bestV < thresh) break;
    peaks.push(rx0 + bestI);
    for (let j = Math.max(0, bestI - minSep); j <= Math.min(colW - 1, bestI + minSep); j++) tmp[j] = 0;
  }
  peaks.sort((a, b) => a - b);

  const colNodes = [];
  for (const cx of peaks) {
    const hw = Math.max(6, Math.round(netW * 0.055));
    const xA = Math.max(0, cx - hw), xB = Math.min(diagW - 1, cx + hw);
    const lenY = ry1 - ry0 + 1;
    const active = new Uint8Array(lenY);
    const minPx = netW < 200 ? 1 : 2;
    for (let i = 0; i < lenY; i++) {
      let c = 0;
      const y = ry0 + i;
      for (let x = xA; x <= xB; x++) c += blueRing[y * diagW + x];
      if (c >= minPx) active[i] = 1;
    }
    for (let pass = 0; pass < (netW >= 220 ? 2 : 1); pass++) {
      for (let i = 1; i < lenY - 1; i++) if (!active[i] && active[i - 1] && active[i + 1]) active[i] = 1;
    }
    const minSpanH = Math.max(4, Math.floor(netH * 0.030));
    let spans = [];
    let inS = false, s0 = 0;
    for (let i = 0; i < lenY; i++) {
      if (active[i] && !inS) { inS = true; s0 = i; }
      else if (!active[i] && inS) { if (i - s0 >= minSpanH) spans.push([ry0 + s0, ry0 + i - 1]); inS = false; }
    }
    if (inS && lenY - s0 >= minSpanH) spans.push([ry0 + s0, ry0 + lenY - 1]);
    if (spans.length >= 2) {
      // Release 3.6.1 fix: Measure horizontal blue-ring width per span to merge hollow circles split by crossing synapse lines!
      const spanWidths = spans.map(([a, b]) => {
        let minX = xB + 1, maxX = xA - 1;
        for (let y = a; y <= b; y++) {
          for (let x = xA; x <= xB; x++) {
            if (blueRing[y * diagW + x]) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
            }
          }
        }
        return maxX >= minX ? (maxX - minX + 1) : (b - a + 1);
      });
      const wsSorted = spanWidths.slice().sort((a, b) => a - b);
      let refD = wsSorted[Math.floor(wsSorted.length / 2)];
      if (refD < 6) {
        const hs0 = spans.map(s => s[1] - s[0] + 1).sort((a, b) => a - b);
        refD = hs0[Math.floor(hs0.length / 2)];
      }
      let mergedFlag = true;
      while (mergedFlag && spans.length >= 2) {
        mergedFlag = false;
        const nextSpans = [];
        for (let i = 0; i < spans.length; ) {
          if (i + 1 < spans.length) {
            const [a1, b1] = spans[i];
            const [a2, b2] = spans[i + 1];
            const h1 = b1 - a1 + 1, h2 = b2 - a2 + 1, comb = b2 - a1 + 1;
            if (comb <= refD * 1.38 && h1 < refD * 0.82 && h2 < refD * 0.82) {
              nextSpans.push([a1, b2]);
              i += 2;
              mergedFlag = true;
              continue;
            }
          }
          nextSpans.push(spans[i]);
          i++;
        }
        spans = nextSpans;
      }
      // Split genuinely touching/merged circles in dense layers
      if (spans.length >= 2) {
        const hs = spans.map(s => s[1] - s[0] + 1).sort((a, b) => a - b);
        const medH = hs[Math.floor(hs.length / 2)];
        const refined = [];
        for (const [a, b] of spans) {
          const h = b - a + 1;
          if (h > medH * 1.75) {
            const k = Math.round(h / medH), step = h / k;
            for (let m = 0; m < k; m++) refined.push([Math.round(a + m * step), Math.round(a + (m + 1) * step - 1)]);
          } else refined.push([a, b]);
        }
        spans = refined;
      }
    }
    const centers = spans.map(s => (s[0] + s[1]) / 2);
    const radii = spans.map(s => (s[1] - s[0]) / 2);
    const rMed = radii.length ? radii.slice().sort((a, b) => a - b)[Math.floor(radii.length / 2)] : 0;
    if (centers.length > 0 && rMed >= 3.0) colNodes.push({ x: cx, centers, radii, rMed });
  }

  // Release 3.5.3: Tight horizontal sampling band + per-node nearest-neighbor halfH (r = 0.963!)
  const measureCol = (col, nextCol) => {
    const gapX = nextCol.x - col.x;
    const nC = col.centers.length;
    let minGap = 24;
    for (let i = 0; i < nC - 1; i++) minGap = Math.min(minGap, col.centers[i + 1] - col.centers[i]);
    const bandW = Math.max(7, Math.min(16, Math.round(Math.min(gapX * 0.12, Math.max(8, minGap * 0.72)))));
    const xA = Math.max(0, Math.round(col.x + col.rMed + 2));
    const xB = Math.min(diagW - 1, xA + bandW);
    const raw = col.centers.map((yc, i) => {
      const gPrev = i > 0 ? (yc - col.centers[i - 1]) : 999;
      const gNext = i < nC - 1 ? (col.centers[i + 1] - yc) : 999;
      const localGap = nC > 1 ? Math.min(gPrev, gNext) : 24;
      const halfH = Math.max(4, Math.min(col.rMed * 1.15, localGap * 0.44));
      let s = 0;
      const yA = Math.max(0, Math.round(yc - halfH)), yB = Math.min(diagH - 1, Math.round(yc + halfH));
      for (let y = yA; y <= yB; y++) {
        for (let x = xA; x <= xB; x++) {
          if (!blueRing[y * diagW + x]) s += linkStr[y * diagW + x];
        }
      }
      return s;
    });
    const mx = Math.max(1e-6, ...raw);
    return raw.map(v => Math.round((v / mx) * 100));
  };

  const inCol = colNodes[0] || null;
  const outCol = colNodes.length >= 2 ? colNodes[colNodes.length - 1] : null;
  const hiddenCols = colNodes.length >= 3 ? colNodes.slice(1, colNodes.length - 1) : [];

  const inPcts = (inCol && colNodes[1]) ? measureCol(inCol, colNodes[1]) : [];
  const lastHlCol = hiddenCols.length > 0 ? hiddenCols[hiddenCols.length - 1] : null;
  const hlPcts = (lastHlCol && outCol) ? measureCol(lastHlCol, outCol) : [];

  const detectedInputs = inCol ? inCol.centers.length : 0;
  const detectedHiddenArr = hiddenCols.map(c => c.centers.length);

  // Image-First split of Rays vs Extra Senses (ZERO dependency on Live Tuning!)
  const { detectedRays, detectedSenseNodes, splitMethod } = detectRaysVsSenses(inCol, imgData, diagW, diagH);
  const initialSenseSlots = Array.from({ length: detectedSenseNodes }, (_, i) => ({ key: null, label: `Sense #${i + 1}`, fromOcr: false }));

  let hiddenState = null, deadNodesCount = 0;
  if (hlPcts.length > 0) {
    deadNodesCount = hlPcts.filter(p => p < 18).length;
    const minHl = Math.min(...hlPcts);
    hiddenState = deadNodesCount >= 1 ? "dead" : (minHl >= 42 ? "hot" : "ok");
  }
  const outerRays = (detectedRays >= 5 && inPcts.length >= detectedRays)
    ? ((inPcts[0] < 35 && inPcts[detectedRays - 1] < 35) ? "dim" : "used")
    : null;
  const deadRays = [];
  const rayLim = Math.min(detectedRays, inPcts.length);
  for (let i = 0; i < rayLim; i++) {
    if (inPcts[i] < 15) deadRays.push(i + 1);
  }
  const deadRaysCount = deadRays.length;

  // Image-quality-only confidence (NEVER docked by Live Tuning mismatch!)
  let conf = 1.0;
  if (netW < 220) conf -= 0.45;
  else if (netW < 270) conf -= 0.15;
  if (detectedInputs === 0) conf = 0.1;
  conf = Math.max(0.1, Math.min(1.0, Number(conf.toFixed(2))));

  const scanMs = Math.round(performance.now() - t0);
  pendingBrainXray = {
    hiddenState, outerRays, deadRays, deadRaysCount, weakSenses: [], deadNodesCount,
    inPcts, hlPcts,
    detectedInputs, detectedRays, detectedSenseNodes, splitMethod,
    detectedHiddenArr,
    senseSlots: initialSenseSlots,
    detectedSenses: null,
    scannedModel: null, ocrSenses: [],
    imageMode, netW, confidence: conf,
    mismatch: false, mismatchReasons: [], brainSig: "",
    scanMs, ocrMs: null, source: "ocr_scan"
  };

  refreshXrayTuningMatch();

  lastXrayRenderCache = {
    fullCvs, diagCvs, card, diagX, diagY, diagW, diagH,
    lx0, lx1, ly0, ly1, colNodes, inPcts, hlPcts, linkKind,
    detectedRays, detectedSenseNodes, roiCvsList: []
  };
  const wrap = document.getElementById("xrayViewerWrap");
  const hint = document.getElementById("xrayDropHint");
  const rescanBtn = document.getElementById("xrayRescanBtn");
  if (wrap) wrap.style.display = "block";
  if (hint) hint.style.display = "none";
  if (rescanBtn) rescanBtn.disabled = false;

  drawXrayCanvasView();
  renderXrayUi();
  if (typeof updateConsole === "function") updateConsole();
  if (typeof showToast === "function") {
    showToast(`🩻 สแกนภาพเสร็จแล้ว (${detectedRays}R + ${detectedSenseNodes}S${detectedHiddenArr.length ? " • " + detectedHiddenArr.join(",") : " • Direct"}) — กำลังรัน 2-ROI OCR...`);
  }
  runLazyXrayOcr(fullCvs, card, diagCvs, inCol, detectedRays, detectedSenseNodes);
}

function drawXrayCanvasView() {
  const cvs = document.getElementById("xrayPreviewCanvas");
  const c = lastXrayRenderCache;
  if (!cvs || !c) return;
  const ctx = cvs.getContext("2d");

  if (xrayViewMode === "stage1") {
    cvs.width = c.fullCvs.width; cvs.height = c.fullCvs.height;
    ctx.drawImage(c.fullCvs, 0, 0);
    if (c.card) {
      ctx.strokeStyle = "#10B981";
      ctx.lineWidth = Math.max(3, Math.round(c.fullCvs.width / 350));
      ctx.strokeRect(c.card.x, c.card.y, c.card.w, c.card.h);
      ctx.strokeStyle = "#38BDF8";
      ctx.setLineDash([8, 5]);
      ctx.strokeRect(c.diagX, c.diagY, c.diagW, c.diagH);
      ctx.setLineDash([]);
    }
    return;
  }

  if (xrayViewMode === "mask") {
    cvs.width = c.diagW; cvs.height = c.diagH;
    const out = ctx.createImageData(c.diagW, c.diagH);
    for (let i = 0; i < c.linkKind.length; i++) {
      const k = c.linkKind[i], p = i * 4;
      if (k === 1) { out.data[p] = 244; out.data[p + 1] = 114; out.data[p + 2] = 182; out.data[p + 3] = 255; }
      else if (k === 2) { out.data[p] = 45; out.data[p + 1] = 212; out.data[p + 2] = 191; out.data[p + 3] = 255; }
      else { out.data[p] = 11; out.data[p + 1] = 17; out.data[p + 2] = 32; out.data[p + 3] = 255; }
    }
    ctx.putImageData(out, 0, 0);
    return;
  }

  if (xrayViewMode === "rois") {
    const list = c.roiCvsList || [];
    cvs.width = 760; cvs.height = Math.max(190, list.length * 100 + 24);
    ctx.fillStyle = "#0F172A"; ctx.fillRect(0, 0, cvs.width, cvs.height);
    ctx.font = "bold 13px sans-serif";
    if (list.length === 0) {
      ctx.fillStyle = "#94A3B8"; ctx.fillText("กำลังเตรียมภาพ 2 ROIs สำหรับ OCR...", 20, 40);
      return;
    }
    let y = 16;
    for (const item of list) {
      ctx.fillStyle = "#38BDF8"; ctx.fillText(item.label, 14, y + 14);
      const scale = Math.min(1, 460 / Math.max(1, item.cvs.width), 68 / Math.max(1, item.cvs.height));
      const dw = Math.round(item.cvs.width * scale), dh = Math.round(item.cvs.height * scale);
      ctx.drawImage(item.cvs, 14, y + 20, dw, dh);
      ctx.strokeStyle = "#334155"; ctx.strokeRect(14, y + 20, dw, dh);
      ctx.fillStyle = "#A7F3D0"; ctx.fillText(item.result || "-", 492, y + 52);
      y += 96;
    }
    return;
  }

  cvs.width = c.diagW; cvs.height = c.diagH;
  ctx.drawImage(c.diagCvs, 0, 0);
  ctx.strokeStyle = "#38BDF8"; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
  ctx.strokeRect(c.lx0, c.ly0, c.lx1 - c.lx0, c.ly1 - c.ly0);
  ctx.setLineDash([]);

  const colorFor = (pct) => pct >= 55 ? "#10B981" : (pct >= 20 ? "#F59E0B" : "#EF4444");
  const drawBadges = (col, pcts, xOff) => {
    if (!col || !pcts.length) return;
    ctx.font = "bold 11px monospace";
    col.centers.forEach((yc, i) => {
      const pct = pcts[i];
      if (pct === undefined) return;
      const colr = colorFor(pct);
      ctx.beginPath(); ctx.arc(col.x, yc, Math.max(6, col.rMed + 1), 0, Math.PI * 2);
      ctx.strokeStyle = colr; ctx.lineWidth = 2.5; ctx.stroke();
      const txt = `${pct}%`;
      const bx = col.x + xOff, by = yc - 8;
      ctx.fillStyle = "rgba(15,23,42,0.88)"; ctx.fillRect(bx, by, 34, 15);
      ctx.fillStyle = colr; ctx.fillText(txt, bx + 4, by + 11);
    });
  };
  if (c.colNodes[0]) {
    drawBadges(c.colNodes[0], c.inPcts, Math.round((c.colNodes[0].rMed || 8) + 12));
  }
  if (c.colNodes.length >= 3) {
    const lastHl = c.colNodes[c.colNodes.length - 2];
    drawBadges(lastHl, c.hlPcts, Math.round(lastHl.rMed + 12));
  }
}

async function runLazyXrayOcr(fullCvs, card, diagCvs, inCol, detectedRays, detectedSenseNodes) {
  const stEl = document.getElementById("xrayOcrStatus");
  if (!card && detectedSenseNodes === 0) {
    if (stEl) stEl.textContent = "OCR: ไม่จำเป็นต้องรัน (Direct Crop แบบ Rays ล้วนไม่มี Extra Sense)";
    return;
  }
  if (stEl) stEl.textContent = "OCR: กำลังโหลด Tesseract.js และอ่าน 2 ROIs (Model / Extra Senses)...";
  const t0 = performance.now();
  try {
    const T = await loadTesseractLazy();
    const makeCrop = (src, sx, sy, sw, sh, scale) => {
      const c = document.createElement("canvas");
      const clX = Math.max(0, Math.floor(sx)), clY = Math.max(0, Math.floor(sy));
      const clW = Math.max(8, Math.min(src.width - clX, Math.floor(sw)));
      const clH = Math.max(8, Math.min(src.height - clY, Math.floor(sh)));
      c.width = Math.round(clW * scale); c.height = Math.round(clH * scale);
      const ctx = c.getContext("2d");
      ctx.imageSmoothingEnabled = true;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(src, clX, clY, clW, clH, 0, 0, c.width, c.height);
      return c;
    };

    const jobs = [];
    const roiCvsList = [];
    if (card) {
      const c1 = makeCrop(fullCvs, card.x + card.w * 0.02, card.y + card.h * 0.08, card.w * 0.46, card.h * 0.11, 2);
      roiCvsList.push({ key: "model", label: "ROI 1: Model Heading", cvs: c1, result: "" });
      jobs.push(T.recognize(c1, "eng").then(res => ({ key: "model", data: res.data })));
    }

    let senseCropY = 0, senseScale = 3, senseNodeYs = [];
    if (detectedSenseNodes > 0 && inCol && inCol.centers.length >= detectedRays + detectedSenseNodes) {
      senseNodeYs = inCol.centers.slice(detectedRays, detectedRays + detectedSenseNodes);
      const sGap = senseNodeYs.length > 1 ? (senseNodeYs[1] - senseNodeYs[0]) : 22;
      const padY = Math.max(12, Math.round(sGap * 0.65));
      senseCropY = Math.max(0, Math.floor(senseNodeYs[0] - padY));
      const senseCropEnd = Math.min(diagCvs.height, Math.ceil(senseNodeYs[senseNodeYs.length - 1] + padY));
      // Stop strictly before the grey slider bars (~0.30 * inCol.x) so OCR sees ONLY crisp text!
      const senseW = Math.max(36, Math.min(diagCvs.width * 0.16, Math.floor(inCol.x * 0.30)));
      const c2 = makeCrop(diagCvs, 0, senseCropY, senseW, Math.max(18, senseCropEnd - senseCropY), senseScale);
      roiCvsList.push({ key: "senses", label: `ROI 2: Extra Sense Labels (${detectedSenseNodes} โหนด)`, cvs: c2, result: "" });
      jobs.push(T.recognize(c2, "eng").then(res => ({ key: "senses", data: res.data })));
    }

    const resArr = await Promise.all(jobs);
    const map = {};
    resArr.forEach(r => { map[r.key] = r.data || {}; });

    const modelTxt = (map.model && map.model.text) ? map.model.text : "";
    const detModel = /dante/i.test(modelTxt) ? "Dante" : (/virgil/i.test(modelTxt) ? "Virgil" : null);

    const senseTxt = (map.senses && map.senses.text) ? map.senses.text : "";
    const senseLines = (map.senses && Array.isArray(map.senses.lines)) ? map.senses.lines : [];
    const rec = reconcileSenseNodes(detectedSenseNodes, senseLines, senseTxt, senseNodeYs, senseCropY, senseScale);

    roiCvsList.forEach(item => {
      if (item.key === "model") item.result = detModel || "N/A";
      if (item.key === "senses") {
        item.result = rec.senseSlots.map(s => s.label).join(", ") || "None";
      }
    });
    if (lastXrayRenderCache) lastXrayRenderCache.roiCvsList = roiCvsList;

    if (pendingBrainXray) {
      pendingBrainXray.scannedModel = detModel;
      pendingBrainXray.senseSlots = rec.senseSlots;
      pendingBrainXray.detectedSenses = rec.detectedSenses;
      pendingBrainXray.ocrSenses = rec.senseSlots.map(s => s.label);
      pendingBrainXray.weakSenses = computeWeakSensesFromSlots(pendingBrainXray.detectedRays, rec.senseSlots, pendingBrainXray.inPcts);
      pendingBrainXray.ocrMs = Math.round(performance.now() - t0);
      if (detectedSenseNodes > 0 && !rec.resolved) {
        pendingBrainXray.confidence = Math.max(0.1, Number((pendingBrainXray.confidence - 0.10).toFixed(2)));
      }
      refreshXrayTuningMatch();
    }

    if (stEl) {
      stEl.textContent = `OCR เสร็จสิ้น (${pendingBrainXray ? pendingBrainXray.ocrMs : 0}ms) • อ่าน ${roiCvsList.length} ROI${roiCvsList.length > 1 ? "s" : ""} เรียบร้อย`;
    }
    drawXrayCanvasView();
    renderXrayUi();
    if (typeof updateConsole === "function") updateConsole();
  } catch (err) {
    if (stEl) stEl.textContent = "OCR ข้ามอัตโนมัติ (ออฟไลน์/โหลดไม่สำเร็จ — ใช้ผลสแกนวงกลมและแถบ Slider ปกติ)";
  }
}

function applyXrayOcrSync() {
  const x = pendingBrainXray;
  if (!x) return;
  if (x.scannedModel && typeof currentModel !== "undefined" && x.scannedModel !== currentModel && typeof setModel === "function") {
    setModel(x.scannedModel);
  }
  if (typeof applyBrainSpecToConsole === "function") {
    const r = (typeof lastRec !== "undefined" && lastRec) ? lastRec : (typeof computeRecommendation === "function" ? computeRecommendation() : null);
    if (r && r.actualBrain) {
      const nextB = { ...r.actualBrain };
      let changed = false;
      if (x.detectedRays >= 1 && x.detectedRays <= 21 && Number(nextB.rays) !== x.detectedRays) {
        nextB.rays = x.detectedRays;
        changed = true;
      }
      if (Array.isArray(x.detectedHiddenArr)) {
        const detHk = x.detectedHiddenArr.length > 0 ? x.detectedHiddenArr.join(",") : "direct";
        if (detHk !== (nextB.hiddenKey || "direct")) {
          nextB.hiddenKey = detHk;
          changed = true;
        }
      }
      if (x.detectedSenseNodes === 0) {
        for (const k of ["speed", "steering", "slip", "trackPos"]) {
          if (nextB[k]) { nextB[k] = false; changed = true; }
        }
        if ((Number(nextB.curvePreview) || 0) !== 0) { nextB.curvePreview = 0; changed = true; }
      } else if (x.detectedSenses) {
        const ds = x.detectedSenses;
        for (const k of ["speed", "steering", "slip", "trackPos"]) {
          if (!!nextB[k] !== !!ds[k]) { nextB[k] = !!ds[k]; changed = true; }
        }
        if ((Number(nextB.curvePreview) || 0) !== (Number(ds.curvePreview) || 0)) {
          nextB.curvePreview = Number(ds.curvePreview) || 0;
          changed = true;
        }
      }
      if (changed) applyBrainSpecToConsole(nextB, "⚡ ซิงก์หน้า Tuning ให้ตรงกับภาพ X-Ray แล้ว!");
    }
  }
  refreshXrayTuningMatch();
  renderXrayUi();
  if (typeof updateConsole === "function") updateConsole();
}

function getCoachLatestGen() {
  const r = (typeof lastRec !== "undefined" && lastRec) ? lastRec : (typeof computeRecommendation === "function" ? computeRecommendation() : null);
  if (r && Array.isArray(r.allModelLogs) && r.allModelLogs.length > 0) {
    const mx = Math.max(...r.allModelLogs.map(l => Number(l.gen) || 0));
    if (mx > 0) return mx;
  }
  return null;
}

function renderXrayUi() {
  const x = pendingBrainXray;
  const hasData = hasPendingXrayData(x);
  if (hasData) refreshXrayTuningMatch();
  const coachGen = getCoachLatestGen();

  const badge = document.getElementById("xrayStatusBadge");
  const tabPill = document.getElementById("xrayTabPill");
  const confBadge = document.getElementById("xrayConfBadge");
  if (badge && tabPill) {
    if (!hasData) {
      badge.textContent = "ว่าง (Optional)"; badge.className = "badge neutral";
      tabPill.textContent = "ว่าง"; tabPill.className = "badge neutral";
    } else if (x.mismatch) {
      badge.textContent = "✅ สแกนแล้ว (ไม่ตรง Tuning)"; badge.className = "badge amber";
      tabPill.textContent = "⚠️ ไม่ตรง Tuning"; tabPill.className = "badge amber";
    } else {
      badge.textContent = coachGen ? `✅ ตรง Tuning (G${coachGen})` : "✅ ตรง Tuning";
      badge.className = "badge green";
      tabPill.textContent = coachGen ? `✅ G${coachGen}` : "✅ พร้อมใช้";
      tabPill.className = "badge green";
    }
  }
  if (confBadge) {
    if (hasData && typeof x.confidence === "number") {
      const pct = Math.round(x.confidence * 100);
      confBadge.textContent = `คุณภาพภาพ ${pct}%`;
      confBadge.className = pct >= 70 ? "badge green" : (pct >= 50 ? "badge amber" : "badge red");
      confBadge.style.display = "inline-flex";
    } else confBadge.style.display = "none";
  }

  let structTxt = "-";
  if (x && x.detectedInputs) {
    const hArr = Array.isArray(x.detectedHiddenArr) ? x.detectedHiddenArr : [];
    const hTxt = hArr.length > 0 ? `${hArr.length}L(${hArr.join(",")})` : "Direct (0L)";
    structTxt = `${x.detectedRays}R + ${x.detectedSenseNodes}S • ${hTxt}`;
  }
  let matchTxt = "-";
  if (hasData) {
    matchTxt = x.mismatch ? "⚠️ ไม่ตรงหน้า Tuning" : (coachGen ? `✅ ตรงกัน (G${coachGen})` : "✅ ตรงหน้า Tuning");
  }

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt("xrayMetaModel", (x && x.scannedModel) ? x.scannedModel : (x && x.imageMode === "direct_crop" ? "Direct Crop" : "-"));
  setTxt("xrayMetaStruct", structTxt);
  setTxt("xrayMetaMatch", matchTxt);
  setTxt("xrayMetaMode", x ? `${x.imageMode === "fullscreen_2stage" ? "เต็มจอ 2-Stage" : "Direct Crop"} • ${Math.round((x.confidence || 0) * 100)}%` : "-");
  setTxt("xrayTimingText", x ? `Scan ${x.scanMs || 0}ms${x.ocrMs ? " / OCR " + x.ocrMs + "ms" : ""}` : "");

  // Tuning Mismatch Guard Banner (informative only — never alters scanned image display!)
  const guardBox = document.getElementById("xrayGuardBox");
  if (guardBox) {
    if (hasData && x.mismatch && Array.isArray(x.mismatchReasons) && x.mismatchReasons.length > 0) {
      guardBox.innerHTML = `
        <div>⚠️ <strong>สเปกในภาพไม่ตรงกับหน้า Tuning:</strong> ${escapeHtml(x.mismatchReasons.join(" • "))} <span style="opacity:0.85;">(แสดงผลตามภาพจริง แต่ยังไม่ส่งเข้า Brain Lab)</span></div>
        <button type="button" class="primary" style="padding:4px 10px;font-size:0.71rem;" onclick="applyXrayOcrSync()">⚡ ซิงก์หน้า Tuning ตามภาพ</button>
      `;
      guardBox.style.display = "flex";
    } else {
      guardBox.style.display = "none";
      guardBox.innerHTML = "";
    }
  }

  const roBox = document.getElementById("xrayReadOnlySummary");
  if (roBox) {
    if (!hasData) {
      roBox.innerHTML = `<span style="color:var(--muted);font-size:0.74rem;">ยังไม่มีผลสแกน — วางภาพจากเกมเพื่อวิเคราะห์โครงสร้างโหนดอัตโนมัติ</span>`;
    } else {
      const pills = [];
      if (x.hiddenState === "hot") pills.push(`<span class="xray-ro-pill is-ok">🔥 Hidden: แน่นทุกโหนด</span>`);
      else if (x.hiddenState === "ok") pills.push(`<span class="xray-ro-pill">⚖️ Hidden: พอดี</span>`);
      else if (x.hiddenState === "dead") pills.push(`<span class="xray-ro-pill is-warn">💤 Hidden: พบโหนดตาย/จาง (${x.deadNodesCount})</span>`);
      else pills.push(`<span class="xray-ro-pill">⚡ Direct (0 Hidden)</span>`);

      if (x.outerRays === "used") pills.push(`<span class="xray-ro-pill is-ok">👁️ ขอบนอก Rays (1 &amp; ${x.detectedRays}): ใช้งานปกติ</span>`);
      else if (x.outerRays === "dim") pills.push(`<span class="xray-ro-pill is-warn">➖ ขอบนอก Rays (1 &amp; ${x.detectedRays}): จางทั้งคู่</span>`);
      const deadRaysUi = getDeadRaysFromXray(x);
      if (deadRaysUi.length > 0) {
        pills.push(`<span class="xray-ro-pill is-warn">⚠️ Ray ดับ ${deadRaysUi.length} เส้น (${deadRaysUi.map(n => "Ray " + n).join(", ")})</span>`);
      }

      if (x.detectedSenseNodes === 0) {
        pills.push(`<span class="xray-ro-pill">📡 Rays ล้วน (ไม่เปิด Extra Sense)</span>`);
      } else if (x.weakSenses && x.weakSenses.length > 0) {
        pills.push(`<span class="xray-ro-pill is-warn">⚠️ Sensor จาง: ${escapeHtml(x.weakSenses.join(", "))}</span>`);
      } else {
        pills.push(`<span class="xray-ro-pill is-ok">✅ Extra Senses (${x.detectedSenseNodes} โหนด): แรงปกติ</span>`);
      }
      roBox.innerHTML = pills.join("");
    }
  }

  // Image-First Node % Bars (100% driven by detectedRays + senseSlots — ZERO Live Tuning overwrite!)
  const barsBox = document.getElementById("xrayBarsBox");
  if (barsBox) {
    if (!hasData || (!(x.inPcts && x.inPcts.length) && !(x.hlPcts && x.hlPcts.length))) {
      barsBox.style.display = "none";
    } else {
      const nRays = x.detectedRays || 0;
      const slots = Array.isArray(x.senseSlots) ? x.senseSlots : [];
      const barCol = (p) => p >= 55 ? "#10B981" : (p >= 20 ? "#F59E0B" : "#EF4444");
      const mkRow = (lbl, p) => `<div class="xray-bar-row"><span>${escapeHtml(lbl)}</span><div class="xray-bar-track"><div class="xray-bar-fill" style="width:${p}%;background:${barCol(p)};"></div></div><strong style="text-align:right;color:${barCol(p)};">${p}%</strong></div>`;

      let html = `<div class="xray-bar-sec"><span>INPUTS (${nRays} RAYS + ${x.detectedSenseNodes || 0} SENSES)</span><span>พบ ${x.inPcts.length} โหนด</span></div>`;
      html += x.inPcts.map((p, i) => {
        let lbl;
        if (i < nRays) {
          lbl = `Ray ${i + 1}${i === 0 ? " (ซ้าย)" : (i === nRays - 1 ? " (ขวา)" : "")}`;
        } else {
          const s = slots[i - nRays];
          lbl = s ? s.label : `Sense #${i - nRays + 1}`;
        }
        return mkRow(lbl, p);
      }).join("");
      if (x.hlPcts && x.hlPcts.length > 0) {
        html += `<div class="xray-bar-sec" style="margin-top:10px;"><span>HIDDEN NODES (LAST LAYER)</span><span>พบ ${x.hlPcts.length} โหนด</span></div>`;
        html += x.hlPcts.map((p, i) => mkRow(`Hidden #${i + 1}`, p)).join("");
      }
      barsBox.innerHTML = html;
      barsBox.style.display = "block";
    }
  }

  const advBox = document.getElementById("xrayAdviceBox");
  if (advBox) {
    if (!hasData) { advBox.style.display = "none"; return; }
    const tips = [];
    if (x.hiddenState === "dead") tips.push("พบโหนดตาย/จาง → ควรลอง <strong>ลดขนาด Hidden Layer</strong>");
    if (x.hiddenState === "hot") tips.push("ทุกโหนดอัดแน่น → ควรลอง <strong>ขยาย Hidden Layer</strong>");
    if (x.outerRays === "dim") tips.push("ขอบนอกซ้าย-ขวาจางทั้งคู่ → ควรลอง <strong>ลด Rays หรือปรับ FOV</strong>");
    const deadRaysAdv = getDeadRaysFromXray(x);
    if (deadRaysAdv.length > 0) tips.push(`พบ Ray ดับ/ซ้ำซ้อน (${deadRaysAdv.map(n => "Ray " + n).join(", ")}) → ควรลอง <strong>ลดจำนวน Rays หรือปรับ FOV</strong>`);
    if (x.weakSenses && x.weakSenses.length > 0) tips.push(`Sensor เส้นจาง (${x.weakSenses.join(", ")}) → ควรลอง <strong>A/B ปิด Sensor</strong>`);
    const diagSummary = tips.length ? tips.join(" • ") : "โครงสร้างสมองในภาพสมดุลดี ทุกโหนดทำงานปกติ";

    if ((x.confidence || 0) < 0.5) {
      advBox.innerHTML = `🔒 <strong>ภาพความละเอียดต่ำเกินเกณฑ์ (Conf &lt; 50%):</strong> ${diagSummary} — ระบบยังไม่ส่งเข้า Brain Lab แนะนำแคปภาพความละเอียดเต็ม`;
    } else if (x.mismatch) {
      advBox.innerHTML = `🔍 <strong>ผลวิเคราะห์จากภาพ (โหมดดูอิสระ):</strong> ${diagSummary}<br><span style="opacity:0.85;">⏸️ ยังไม่ส่งเข้า Brain Lab เพราะสเปกในภาพยังไม่ตรงกับหน้า Tuning (กดปุ่มซิงก์ด้านบนหากต้องการใช้ร่วมกับ Lab)</span>`;
    } else {
      advBox.innerHTML = `⚡ <strong>พร้อมส่งเข้า Brain Lab (ตรงหน้า Tuning แล้ว):</strong> ${diagSummary}`;
    }
    advBox.style.display = "block";
  }
}
