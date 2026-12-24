// =========================================================================
// js/brain-xray.js — Optional Brain X-Ray Scanner (Release 3.5)
// Auto-Crop 2-Stage (Full-Screen Roblox Spec Sheet & Direct Crop) +
// Pixel Synapse Scanner + Lazy-Loaded Tesseract.js v5 ROI OCR + Quick Chips
// 100% Optional: zero impact on GP/fANOVA when unused!
// =========================================================================

let pendingBrainXray = null;
let xrayTesseractPromise = null;
let lastXrayOcrSyncData = null;

function ensurePendingXrayObj() {
  if (!pendingBrainXray) {
    pendingBrainXray = {
      hiddenState: null,      // "hot" | "ok" | "dead" | null
      outerRays: null,        // "used" | "dim" | null
      weakSenses: [],         // ["speed", "steering", "slip", "trackPos", "curvePreview"]
      deadNodesCount: 0,
      scannedGen: null,
      scannedPop: null,
      scannedModel: null,
      source: "manual"        // "scan" | "manual"
    };
  }
  return pendingBrainXray;
}

function hasPendingXrayData(x) {
  const obj = x || pendingBrainXray;
  if (!obj) return false;
  return !!(obj.hiddenState || obj.outerRays || (Array.isArray(obj.weakSenses) && obj.weakSenses.length > 0));
}

function clearPendingXray(silent) {
  pendingBrainXray = null;
  lastXrayOcrSyncData = null;
  const cvs = document.getElementById("xrayPreviewCanvas");
  const hint = document.getElementById("xrayDropHint");
  const guard = document.getElementById("xrayGuardBox");
  const ocrSt = document.getElementById("xrayOcrStatus");
  if (cvs) cvs.style.display = "none";
  if (hint) hint.style.display = "block";
  if (guard) { guard.style.display = "none"; guard.innerHTML = ""; }
  if (ocrSt) ocrSt.textContent = "OCR: พร้อมทำงานแบบ Lazy-load (ไม่โหลดจนกว่าจะวางรูป)";
  renderXrayUi();
  if (!silent && typeof updateConsole === "function") updateConsole();
}

function toggleXrayChip(group, val) {
  const obj = ensurePendingXrayObj();
  if (group === "hidden") {
    obj.hiddenState = (obj.hiddenState === val) ? null : val;
  } else if (group === "outer") {
    obj.outerRays = (obj.outerRays === val) ? null : val;
  } else if (group === "weak") {
    const arr = Array.isArray(obj.weakSenses) ? [...obj.weakSenses] : [];
    const idx = arr.indexOf(val);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(val);
    obj.weakSenses = arr;
  }
  if (!hasPendingXrayData(obj)) pendingBrainXray = null;
  renderXrayUi();
  if (typeof updateConsole === "function") updateConsole();
}

function formatXrayBadgeHtml(xray) {
  if (!hasPendingXrayData(xray)) return "";
  const parts = [];
  if (xray.hiddenState === "hot") parts.push(`<span class="xray-pill" title="X-Ray: ทุก Hidden Node ทำงานหนัก">🩻 Hot</span>`);
  else if (xray.hiddenState === "dead") parts.push(`<span class="xray-pill warn" title="X-Ray: พบ Hidden Node ตาย/จาง">🩻 ${xray.deadNodesCount > 0 ? xray.deadNodesCount + " " : ""}Dead</span>`);
  else if (xray.hiddenState === "ok") parts.push(`<span class="xray-pill" title="X-Ray: ขนาด Hidden Layer พอดี">🩻 OK</span>`);
  if (xray.outerRays === "dim") parts.push(`<span class="xray-pill warn" title="X-Ray: Ray ขอบนอกจางทั้งคู่">🩻 ขอบจาง</span>`);
  if (Array.isArray(xray.weakSenses) && xray.weakSenses.length > 0) {
    const lbls = { speed: "Spd", steering: "Str", slip: "Slp", trackPos: "Pos", curvePreview: "Crv" };
    parts.push(`<span class="xray-pill warn" title="X-Ray: Sensor ที่เส้นเชื่อมจาง">🩻 ${xray.weakSenses.map(k => lbls[k] || k).join("+")} จาง</span>`);
  }
  return parts.join("");
}

function formatXraySummaryText(xray) {
  if (!hasPendingXrayData(xray)) return "";
  const bits = [];
  if (xray.hiddenState === "hot") bits.push("Hidden:Hot");
  else if (xray.hiddenState === "dead") bits.push(`Hidden:Dead(${xray.deadNodesCount || 1})`);
  else if (xray.hiddenState === "ok") bits.push("Hidden:OK");
  if (xray.outerRays === "dim") bits.push("OuterRays:Dim");
  if (Array.isArray(xray.weakSenses) && xray.weakSenses.length > 0) bits.push(`Weak:${xray.weakSenses.join("+")}`);
  return bits.join(", ");
}

function renderXrayUi() {
  const r = lastRec || (typeof computeRecommendation === "function" ? computeRecommendation() : null);
  const ab = (r && r.actualBrain) ? r.actualBrain : { speed: false, steering: false, slip: false, trackPos: false, curvePreview: 0 };
  const x = pendingBrainXray;
  const hasData = hasPendingXrayData(x);

  const badge = document.getElementById("xrayStatusBadge");
  if (badge) {
    if (hasData) {
      badge.textContent = x.source === "scan" ? `✅ สแกนแล้ว${x.scannedGen ? " @G" + x.scannedGen : ""}` : "✅ ติ๊กชิปแล้ว";
      badge.className = "badge green";
    } else {
      badge.textContent = "ว่าง (Optional)";
      badge.className = "badge neutral";
    }
  }

  document.querySelectorAll(".xray-chip[data-xgroup='hidden']").forEach(btn => {
    btn.classList.toggle("active", !!(x && x.hiddenState === btn.dataset.xval));
    btn.classList.toggle("warn", btn.dataset.xval === "dead");
  });
  document.querySelectorAll(".xray-chip[data-xgroup='outer']").forEach(btn => {
    btn.classList.toggle("active", !!(x && x.outerRays === btn.dataset.xval));
    btn.classList.toggle("warn", btn.dataset.xval === "dim");
  });

  const weakWrap = document.getElementById("xrayWeakSenseChips");
  if (weakWrap) {
    const activeSenses = [];
    if (ab.speed) activeSenses.push({ k: "speed", lbl: "Speed" });
    if (ab.steering) activeSenses.push({ k: "steering", lbl: "Steering" });
    if (ab.slip) activeSenses.push({ k: "slip", lbl: "Slip" });
    if (ab.trackPos) activeSenses.push({ k: "trackPos", lbl: "TrackPos" });
    if ((Number(ab.curvePreview) || 0) > 0) activeSenses.push({ k: "curvePreview", lbl: "Curve" });
    if (activeSenses.length === 0) {
      weakWrap.innerHTML = `<span style="font-size:0.68rem;color:var(--muted);">ไม่มี Extra Sense ที่เปิดอยู่</span>`;
    } else {
      weakWrap.innerHTML = activeSenses.map(s => {
        const on = !!(x && Array.isArray(x.weakSenses) && x.weakSenses.includes(s.k));
        return `<button type="button" class="xray-chip warn ${on ? "active" : ""}" onclick="toggleXrayChip('weak','${s.k}')">${escapeHtml(s.lbl)}</button>`;
      }).join("");
    }
  }

  const advBox = document.getElementById("xrayAdviceBox");
  if (advBox) {
    if (!hasData) {
      advBox.style.display = "none";
      advBox.innerHTML = "";
    } else {
      const tips = [];
      if (x.hiddenState === "dead") tips.push("พบโหนดตาย/จาง → Wave 2 จะดันการ์ด <strong>ลดขนาด Hidden Layer</strong> ขึ้นมาก่อน");
      if (x.hiddenState === "hot") tips.push("ทุกโหนดอัดแน่น → Wave 2 จะดันการ์ด <strong>เพิ่มขนาด Hidden Layer</strong> ขึ้นมาก่อน");
      if (x.outerRays === "dim") tips.push("Ray ขอบนอกจางทั้งคู่ → แนะนำลอง <strong>ลด Rays หรือปรับ FOV</strong>");
      if (Array.isArray(x.weakSenses) && x.weakSenses.length > 0) tips.push(`Sensor เส้นจาง (${x.weakSenses.join(", ")}) → ดันการ์ด <strong>A/B ปิด Sensor</strong> ขึ้นเป็นตัวเต็ง`);
      advBox.innerHTML = tips.length > 0
        ? `💡 <strong>ผล X-Ray ต่อ Brain Lab (Soft Priority):</strong> ${tips.join(" • ")}`
        : `✅ โครงสร้างสมองสมดุลดี ไม่มีจุดเสีย Weights เปล่า`;
      advBox.style.display = "block";
    }
  }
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

function handleXrayFileSelect(input) {
  const f = input && input.files && input.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => processBrainXrayImage(img);
    img.src = ev.target.result;
  };
  reader.readAsDataURL(f);
  input.value = "";
}

window.addEventListener("paste", (ev) => {
  const labView = document.getElementById("view_lab");
  const isLabVisible = labView && labView.classList.contains("active");
  if (!isLabVisible) return;
  const items = (ev.clipboardData && ev.clipboardData.items) ? Array.from(ev.clipboardData.items) : [];
  const imgItem = items.find(it => it.type && it.type.startsWith("image/"));
  if (!imgItem) return;
  ev.preventDefault();
  const drawer = document.getElementById("xrayDrawer");
  if (drawer) drawer.open = true;
  const blob = imgItem.getAsFile();
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    processBrainXrayImage(img);
  };
  img.src = url;
});

function detectLeftSpecCard(ctx, W, H) {
  if (W < 700 || (W / H) < 1.42) return null;
  const data = ctx.getImageData(0, 0, W, H).data;
  const leftMaxX = Math.floor(W * 0.52);
  const yStart = Math.floor(H * 0.28);
  const yEnd = Math.floor(H * 0.90);
  const spanY = Math.max(1, yEnd - yStart);

  const colWhite = new Float32Array(leftMaxX);
  for (let x = 0; x < leftMaxX; x += 2) {
    let wCnt = 0;
    for (let y = yStart; y < yEnd; y += 2) {
      const i = (y * W + x) * 4;
      if (data[i] > 242 && data[i + 1] > 242 && data[i + 2] > 242) wCnt++;
    }
    colWhite[x] = wCnt / (spanY / 2);
  }
  let x0 = -1, x1 = -1;
  for (let x = 0; x < leftMaxX; x += 2) {
    if (colWhite[x] > 0.52) {
      if (x0 < 0) x0 = x;
      x1 = x;
    }
  }
  if (x0 < 0 || (x1 - x0) < W * 0.28 || (x1 - x0) > W * 0.50) return null;

  const yScanLo = Math.floor(H * 0.16);
  const yScanHi = Math.floor(H * 0.97);
  let y0 = -1, y1 = -1;
  const innerW = Math.max(1, (x1 - x0 - 16) / 2);
  for (let y = yScanLo; y < yScanHi; y += 2) {
    let wCnt = 0;
    for (let x = x0 + 8; x < x1 - 8; x += 2) {
      const i = (y * W + x) * 4;
      if (data[i] > 242 && data[i + 1] > 242 && data[i + 2] > 242) wCnt++;
    }
    if (wCnt / innerW > 0.48) {
      if (y0 < 0) y0 = y;
      y1 = y;
    }
  }
  if (y0 < 0 || (y1 - y0) < H * 0.45) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function processBrainXrayImage(img) {
  const r = lastRec || (typeof computeRecommendation === "function" ? computeRecommendation() : null);
  const ab = (r && r.actualBrain) ? r.actualBrain : { rays: 7, speed: false, steering: true, slip: false, trackPos: false, curvePreview: 1, hiddenLayers: [6] };
  const nRays = Number(ab.rays) || 7;
  const activeSenseKeys = [];
  if (ab.speed) activeSenseKeys.push("speed");
  if (ab.steering) activeSenseKeys.push("steering");
  if (ab.slip) activeSenseKeys.push("slip");
  if (ab.trackPos) activeSenseKeys.push("trackPos");
  const nCurve = Number(ab.curvePreview) || 0;
  for (let c = 0; c < nCurve; c++) activeSenseKeys.push("curvePreview");
  const expectedInputs = nRays + activeSenseKeys.length;
  const hlArr = Array.isArray(ab.hiddenLayers) ? ab.hiddenLayers : [];
  const expectedHidden = hlArr.length > 0 ? hlArr[hlArr.length - 1] : 0;

  const fullCvs = document.createElement("canvas");
  fullCvs.width = img.width;
  fullCvs.height = img.height;
  const fullCtx = fullCvs.getContext("2d");
  fullCtx.drawImage(img, 0, 0);

  const card = detectLeftSpecCard(fullCtx, img.width, img.height);
  const diagCvs = document.createElement("canvas");
  let diagX = 0, diagY = 0, diagW = img.width, diagH = img.height;
  if (card) {
    diagX = card.x;
    diagY = card.y + Math.floor(card.h * 0.34);
    diagW = card.w;
    diagH = Math.floor(card.h * 0.58);
  }
  diagCvs.width = diagW;
  diagCvs.height = diagH;
  const dCtx = diagCvs.getContext("2d");
  dCtx.drawImage(fullCvs, diagX, diagY, diagW, diagH, 0, 0, diagW, diagH);

  const imgData = dCtx.getImageData(0, 0, diagW, diagH).data;
  const linkStr = new Float32Array(diagW * diagH);
  const colLink = new Int32Array(diagW);
  const rowLink = new Int32Array(diagH);

  const xScanLo = card ? Math.floor(diagW * 0.28) : 0;
  const xScanHi = card ? Math.floor(diagW * 0.85) : diagW;

  for (let y = 0; y < diagH; y++) {
    for (let x = xScanLo; x < xScanHi; x++) {
      const idx = y * diagW + x;
      const p = idx * 4;
      const R = imgData[p], G = imgData[p + 1], B = imgData[p + 2];
      const isPink = (R - G >= 16) && (R >= B - 12) && (R > 150) && (B > 105);
      const isTeal = (G - R >= 14) && (B - G <= 18) && (G > 110);
      if (isPink || isTeal) {
        linkStr[idx] = Math.max(0, Math.min(1, (250 - Math.min(R, G)) / 150));
        colLink[x]++;
        rowLink[y]++;
      }
    }
  }

  let lx0 = -1, lx1 = -1, ly0 = -1, ly1 = -1;
  for (let x = xScanLo; x < xScanHi; x++) {
    if (colLink[x] >= 3) { if (lx0 < 0) lx0 = x; lx1 = x; }
  }
  for (let y = 0; y < diagH; y++) {
    if (rowLink[y] >= 3) { if (ly0 < 0) ly0 = y; ly1 = y; }
  }

  const previewCvs = document.getElementById("xrayPreviewCanvas");
  const hintEl = document.getElementById("xrayDropHint");
  if (previewCvs) {
    previewCvs.width = diagW;
    previewCvs.height = diagH;
    const pCtx = previewCvs.getContext("2d");
    pCtx.drawImage(diagCvs, 0, 0);
    if (lx0 >= 0 && lx1 > lx0 + 20 && ly0 >= 0 && ly1 > ly0 + 20) {
      pCtx.strokeStyle = "#10B981";
      pCtx.lineWidth = 2;
      pCtx.strokeRect(lx0, ly0, lx1 - lx0, ly1 - ly0);
    }
    previewCvs.style.display = "block";
    if (hintEl) hintEl.style.display = "none";
  }

  if (lx0 < 0 || (lx1 - lx0) < 25 || ly0 < 0 || (ly1 - ly0) < 25) {
    showToast("ไม่พบเส้นผังสมอง (ชมพู/เขียว) ในภาพที่วาง — ลองแคปหน้า AI Lab ใหม่อีกครั้ง");
    return;
  }

  const netW = lx1 - lx0;
  const netH = ly1 - ly0;

  const sampleEnergy = (cx, ys, bandW, bandHalfH) => {
    const raw = ys.map(yc => {
      let sum = 0;
      const xA = Math.max(0, Math.floor(cx));
      const xB = Math.min(diagW - 1, Math.floor(cx + bandW));
      const yA = Math.max(0, Math.floor(yc - bandHalfH));
      const yB = Math.min(diagH - 1, Math.floor(yc + bandHalfH));
      for (let y = yA; y <= yB; y++) {
        for (let x = xA; x <= xB; x++) sum += linkStr[y * diagW + x];
      }
      return sum;
    });
    const mx = Math.max(1e-6, ...raw);
    return raw.map(v => Math.round((v / mx) * 100));
  };

  const linspace = (a, b, n) => n <= 1 ? [(a + b) / 2] : Array.from({ length: n }, (_, i) => a + (b - a) * (i / (n - 1)));
  const inYs = linspace(ly0 + netH * 0.04, ly1 - netH * 0.04, expectedInputs);
  const inGap = expectedInputs > 1 ? (inYs[1] - inYs[0]) : 16;
  const inPcts = sampleEnergy(lx0 + 2, inYs, Math.max(10, netW * 0.06), inGap * 0.42);

  let hiddenState = "ok";
  let deadNodesCount = 0;
  if (expectedHidden > 0) {
    const nLayers = hlArr.length;
    const lastHlX = lx0 + netW * (nLayers / (nLayers + 1));
    const hlYs = linspace(ly0 + netH * 0.05, ly1 - netH * 0.05, expectedHidden);
    const hlGap = expectedHidden > 1 ? (hlYs[1] - hlYs[0]) : 20;
    const hlPcts = sampleEnergy(lastHlX + Math.max(6, netW * 0.03), hlYs, Math.max(12, netW * 0.09), hlGap * 0.42);
    deadNodesCount = hlPcts.filter(p => p < 18).length;
    const minHl = Math.min(...hlPcts);
    if (deadNodesCount >= 1) hiddenState = "dead";
    else if (minHl >= 42) hiddenState = "hot";
    else hiddenState = "ok";
  }

  const outerRays = (nRays >= 5 && inPcts[0] < 38 && inPcts[nRays - 1] < 38) ? "dim" : "used";

  const weakSet = new Set();
  for (let i = 0; i < activeSenseKeys.length; i++) {
    const pct = inPcts[nRays + i];
    if (pct !== undefined && pct < 22) weakSet.add(activeSenseKeys[i]);
  }

  pendingBrainXray = {
    hiddenState,
    outerRays,
    weakSenses: Array.from(weakSet),
    deadNodesCount,
    scannedGen: null,
    scannedPop: null,
    scannedModel: null,
    source: "scan"
  };

  renderXrayUi();
  if (typeof updateConsole === "function") updateConsole();
  showToast(`🩻 สแกนผังสมองเสร็จแล้ว${card ? " (Auto-Crop เต็มจอ)" : ""} • กำลังรัน ROI OCR เสริม...`);

  runLazyXrayOcr(fullCvs, card, diagCvs);
}

async function runLazyXrayOcr(fullCvs, card, diagCvs) {
  const stEl = document.getElementById("xrayOcrStatus");
  if (stEl) stEl.textContent = "OCR: กำลังโหลด Tesseract.js & อ่าน Gen/Pop...";
  try {
    const T = await loadTesseractLazy();
    const cropToDataUrl = (srcCvs, sx, sy, sw, sh) => {
      const c = document.createElement("canvas");
      c.width = Math.max(10, Math.floor(sw * 2));
      c.height = Math.max(10, Math.floor(sh * 2));
      const ctx = c.getContext("2d");
      ctx.drawImage(srcCvs, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return c.toDataURL("image/png");
    };

    let genTxt = "", popTxt = "", modelTxt = "";
    if (card) {
      const footerUrl = cropToDataUrl(fullCvs, card.x, card.y + card.h * 0.80, card.w, card.h * 0.20);
      const headerUrl = cropToDataUrl(fullCvs, card.x, card.y + card.h * 0.05, card.w * 0.55, card.h * 0.16);
      const [fRes, hRes] = await Promise.all([T.recognize(footerUrl, "eng"), T.recognize(headerUrl, "eng")]);
      genTxt = fRes.data.text || "";
      popTxt = genTxt;
      modelTxt = hRes.data.text || "";
    } else {
      const botUrl = cropToDataUrl(diagCvs, 0, diagCvs.height * 0.82, diagCvs.width, diagCvs.height * 0.18);
      const bRes = await T.recognize(botUrl, "eng");
      genTxt = bRes.data.text || "";
    }

    const genM = genTxt.match(/after\s+(\d+)\s+gen/i);
    const popM = popTxt.match(/generation\s*(\d{2,3})/i) || popTxt.match(/\b(3\d|4\d|5\d|6\d|7\d|8\d|9\d|10\d)\b/);
    const detGen = genM ? parseInt(genM[1], 10) : null;
    const detPop = (card && popM) ? parseInt(popM[1], 10) : null;
    const detModel = /dante/i.test(modelTxt) ? "Dante" : (/virgil/i.test(modelTxt) ? "Virgil" : null);

    if (pendingBrainXray) {
      pendingBrainXray.scannedGen = detGen;
      pendingBrainXray.scannedPop = detPop;
      pendingBrainXray.scannedModel = detModel;
    }

    const mismatches = [];
    if (detModel && detModel !== currentModel) mismatches.push(`โมเดลในภาพคือ ${detModel} (คอนโซลเปิด ${currentModel})`);
    const curPop = parseInt((document.getElementById("popInput") || {}).value, 10) || 0;
    if (detPop && curPop > 0 && Math.abs(detPop - curPop) >= 1) mismatches.push(`Pop ในภาพคือ ${detPop} (คอนโซลตั้ง ${curPop})`);

    lastXrayOcrSyncData = { detModel, detPop, detGen };
    const guardBox = document.getElementById("xrayGuardBox");
    if (guardBox) {
      if (mismatches.length > 0) {
        guardBox.innerHTML = `
          <div>⚠️ <strong>Pre-Archive Guard พบค่าไม่ตรงกัน:</strong> ${escapeHtml(mismatches.join(" • "))}</div>
          <div><button type="button" class="primary" style="padding:3px 9px;font-size:0.69rem;" onclick="applyXrayOcrSync()">⚡ ซิงก์ Pop/โมเดลตามภาพ</button></div>
        `;
        guardBox.style.display = "flex";
      } else {
        guardBox.style.display = "none";
      }
    }
    if (stEl) {
      const parts = [detModel ? `Model:${detModel}` : null, detGen ? `Gen ${detGen}` : null, detPop ? `Pop ${detPop}` : null].filter(Boolean);
      stEl.textContent = parts.length > 0 ? `OCR เสร็จสิ้น: ${parts.join(" • ")}` : "OCR เสร็จสิ้น (ใช้สเปกคอนโซลเป็นหลัก)";
    }
    renderXrayUi();
  } catch (err) {
    if (stEl) stEl.textContent = "OCR ข้ามอัตโนมัติ (ออฟไลน์/โหลดไม่สำเร็จ — ใช้ผลสแกนเส้นปกติ)";
  }
}

function applyXrayOcrSync() {
  if (!lastXrayOcrSyncData) return;
  const { detModel, detPop } = lastXrayOcrSyncData;
  if (detModel && detModel !== currentModel && typeof setModel === "function") setModel(detModel);
  if (detPop && detPop >= 10) {
    const pEl = document.getElementById("popInput");
    if (pEl) { pEl.value = String(detPop); if (typeof onSetupInputChanged === "function") onSetupInputChanged(); }
  }
  const guardBox = document.getElementById("xrayGuardBox");
  if (guardBox) guardBox.style.display = "none";
  showToast("✅ ซิงก์ข้อมูลจากภาพ X-Ray เข้าคอนโซลแล้ว!");
}
