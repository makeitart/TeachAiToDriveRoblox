// =========================================================================
// js/chart.js — 380px 4-Medal Broken-Axis & WR-Zoom SVG Progress Chart
// Dante & Virgil AI Tuning Console (Release 3.6.0)
// =========================================================================


const TRIAL_COLORS = ["#EC4899", "#F97316", "#14B8A6", "#EAB308", "#818CF8"];

function setChartScaleMode(mode) {
  chartScaleMode = (mode === "broken" || mode === "zoom") ? mode : "auto";
  safeSetStorage(CHART_SCALE_PREF_KEY, chartScaleMode);
  updateConsole();
}

function fmtAxisTime(sec) {
  const s = Number(sec);
  if (!isFinite(s) || s < 0) return "-";
  if (s >= 60) {
    const m = Math.floor(s / 60);
    const rem = s - m * 60;
    return `${m}:${rem < 10 ? "0" : ""}${rem.toFixed(1)}`;
  }
  return `${s.toFixed(2)}s`;
}

function computeNiceStep(span, targetTicks) {
  const raw = span / Math.max(2, targetTicks);
  const nice = [0.01, 0.02, 0.025, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 15, 20, 30, 60];
  for (const st of nice) {
    if (st >= raw * 0.92) return st;
  }
  return Math.ceil(raw / 10) * 10;
}

function computeNiceGenStep(span, targetTicks) {
  const raw = span / Math.max(2, targetTicks);
  const nice = [1, 2, 5, 10, 15, 20, 25, 50, 100, 200, 500];
  for (const st of nice) {
    if (st >= raw * 0.92) return st;
  }
  return Math.ceil(raw / 100) * 100;
}

function resolveChartLabelYs(items, minGap, yMin, yMax) {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const ys = sorted.map(it => it.y);
  for (let iter = 0; iter < 18; iter++) {
    for (let i = 1; i < ys.length; i++) {
      if (ys[i] - ys[i - 1] < minGap) {
        const mid = 0.5 * (ys[i] + ys[i - 1]);
        ys[i - 1] = mid - minGap / 2;
        ys[i] = mid + minGap / 2;
      }
    }
    if (ys.length > 0 && ys[0] < yMin) {
      const shift = yMin - ys[0];
      for (let i = 0; i < ys.length; i++) ys[i] += shift;
    }
    if (ys.length > 0 && ys[ys.length - 1] > yMax) {
      const shift = ys[ys.length - 1] - yMax;
      for (let i = 0; i < ys.length; i++) ys[i] -= shift;
    }
  }
  return sorted.map((it, i) => ({ ...it, labelY: Math.max(yMin, Math.min(yMax, ys[i])) }));
}

function buildStarPath(cx, cy, rOuter, rInner) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? rOuter : rInner;
    pts.push(`${(cx + r * Math.cos(ang)).toFixed(1)},${(cy + r * Math.sin(ang)).toFixed(1)}`);
  }
  return pts.join(" ");
}

function renderChart(r, logs) {
  const svg = document.getElementById("progressChart");
  const legendEl = document.getElementById("chartLegendStrip");
  const overlayBtn = document.getElementById("overlayTrialsBtn");
  if (!svg) return;

  const W = 1120, H = 380;
  const padL = 62, padR = 154, padT = 22, padB = 30;
  const plotW = W - padL - padR;
  const xStart = padL;
  const xEnd = W - padR;

  // Sync scale mode pills UI
  const scAuto = document.getElementById("chartScaleAuto");
  const scBrk = document.getElementById("chartScaleBroken");
  const scZm = document.getElementById("chartScaleZoom");
  if (scAuto) scAuto.classList.toggle("active", chartScaleMode === "auto");
  if (scBrk) scBrk.classList.toggle("active", chartScaleMode === "broken");
  if (scZm) scZm.classList.toggle("active", chartScaleMode === "zoom");

  // Active logs + enriched archived trials (with true #1..#N displayNum & pbRank!)
  const activeLogs = logs.filter(l => (l.model || "Virgil") === currentModel).sort((a, b) => a.gen - b.gen);
  const allTrials = loadTrialsForId(r.track.id).filter(t => (t.model || "Virgil") === currentModel);
  const enriched = enrichTrialsChronology(allTrials);
  const overlayMeta = chartOverlayEnabled
    ? [...enriched.pbList]
        .filter(m => m.trial && Array.isArray(m.trial.points) && m.trial.points.some(p => p.t > 0 && !p.d))
        .slice(0, 5)
    : [];

  // Assign stable distinct colors: Champion = crisp purple (#A855F7), others = pink/orange/teal/amber/indigo
  let nonChampColorIdx = 0;
  const overlayEntries = overlayMeta.map(m => {
    const isChamp = m.pbRank === 1;
    const col = isChamp ? "#A855F7" : TRIAL_COLORS[(nonChampColorIdx++) % TRIAL_COLORS.length];
    const tr = m.trial;
    const w = (tr.brain && tr.brain.weights) || "?";
    const pbTxt = tr.pb ? fmtTime(tr.pb) : "DNF";
    const shortPb = tr.pb ? (tr.pb >= 60 ? fmtTime(tr.pb) : tr.pb.toFixed(2)) : "DNF";
    return {
      meta: m,
      trial: tr,
      displayNum: m.displayNum,
      isChamp,
      color: col,
      w,
      pbTxt,
      shortTag: `#${m.displayNum} ${w}w ${isChamp ? "★" : "•"} ${shortPb}`,
      pts: tr.points.filter(p => p.t > 0 && !p.d).sort((a, b) => a.g - b.g)
    };
  });

  if (overlayBtn) {
    overlayBtn.classList.toggle("on", chartOverlayEnabled);
    overlayBtn.textContent = `📈 ซ้อนกราฟสมองเก่า (${allTrials.length})`;
  }

  const timedLogs = activeLogs.filter(l => l.time > 0 && !l.dnf);
  const dnfLogs = activeLogs.filter(l => !l.time || l.time <= 0 || l.dnf);
  const activePb = timedLogs.length > 0 ? Math.min(...timedLogs.map(l => l.time)) : null;

  if (legendEl) {
    const activePbTxt = activePb !== null ? ` (${fmtTime(activePb)})` : "";
    const items = [`<span class="chart-legend-item"><span class="chart-legend-swatch" style="background:#38BDF8;height:4px;"></span><strong>รอบนี้ ${r.effectiveW}w${activePbTxt}</strong></span>`];
    // Show in chronological order (#1, #2, #3...) in legend for effortless lookup
    [...overlayEntries].sort((a, b) => a.displayNum - b.displayNum).forEach(e => {
      const swStyle = e.isChamp
        ? `background:${e.color};height:3.5px;`
        : `background:transparent;border-top:2px dashed ${e.color};height:0;`;
      items.push(`<span class="chart-legend-item"><span class="chart-legend-swatch" style="${swStyle}"></span>#${e.displayNum} ${e.w}w${e.isChamp ? " ★" : ""} (${e.pbTxt})</span>`);
    });
    legendEl.innerHTML = items.join("");
  }

  if (activeLogs.length === 0 && overlayEntries.length === 0) {
    svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" fill="#64748B" font-size="14" font-weight="600" text-anchor="middle">กรอก Gen (ใส่เวลาหรือ 🚧 ไม่จบ) แล้วกดบันทึกเพื่อแสดงกราฟพัฒนาการ</text>`;
    return;
  }

  // X-Axis range & nice Gen ticks
  const allGens = activeLogs.map(l => l.gen);
  overlayEntries.forEach(e => e.pts.forEach(p => allGens.push(p.g)));
  const rawMinG = Math.min(...allGens);
  const rawMaxG = Math.max(...allGens);
  const gPad = Math.max(2, Math.round((rawMaxG - rawMinG) * 0.04));
  const xMinG = Math.max(0, rawMinG - (rawMinG === rawMaxG ? 5 : gPad));
  const xMaxG = rawMaxG + (rawMinG === rawMaxG ? 5 : gPad);
  const xSpanG = Math.max(1, xMaxG - xMinG);
  const xOf = g => xStart + ((g - xMinG) / xSpanG) * plotW;

  const overlayTimedAll = [];
  overlayEntries.forEach(e => e.pts.forEach(p => overlayTimedAll.push(p.t)));
  const allDataTimes = timedLogs.map(l => l.time).concat(overlayTimedAll);

  const dnfMarkers = dnfLogs.map(l => {
    const cx = xOf(l.gen);
    const cy = H - padB - 10;
    return `<g opacity="0.9"><title>Gen ${l.gen}: DNF (วิ่งไม่จบ)</title><line x1="${(cx - 4.5).toFixed(1)}" y1="${(cy - 4.5).toFixed(1)}" x2="${(cx + 4.5).toFixed(1)}" y2="${(cy + 4.5).toFixed(1)}" stroke="#EF4444" stroke-width="2.2"/><line x1="${(cx + 4.5).toFixed(1)}" y1="${(cy - 4.5).toFixed(1)}" x2="${(cx - 4.5).toFixed(1)}" y2="${(cy + 4.5).toFixed(1)}" stroke="#EF4444" stroke-width="2.2"/></g>`;
  }).join("");

  if (allDataTimes.length === 0) {
    svg.innerHTML = `
      <text x="${W / 2}" y="${H / 2 - 12}" fill="#94A3B8" font-size="14" font-weight="700" text-anchor="middle">บันทึก DNF แล้ว ${dnfLogs.length} รอบ — กราฟเส้นเวลาจะเริ่มวาดเมื่อมี Gen ที่วิ่งเข้าเส้นชัย</text>
      <text x="${W / 2}" y="${H / 2 + 12}" fill="#64748B" font-size="12" text-anchor="middle">(กากบาทสีแดงด้านล่าง = Gen ที่วิ่งไม่จบ)</text>
      ${dnfMarkers}
    `;
    return;
  }

  // Collect all 4 medal reference lines (WR/Target, Gold, Silver, Bronze)
  const wrVal = (r.targetSec && r.targetSec > 0) ? r.targetSec : 0;
  const goldVal = (r.refGold && r.refGold > 0) ? r.refGold : 0;
  const silverVal = (r.track && r.track.silver > 0) ? r.track.silver : 0;
  const bronzeVal = (r.track && r.track.bronze > 0) ? r.track.bronze : 0;
  const showWrLine = wrVal > 0 && (!goldVal || Math.abs(wrVal - goldVal) > 0.01);

  const bestDataT = Math.min(...allDataTimes);
  const worstDataT = Math.max(...allDataTimes);
  const fastAnchor = Math.min(...[wrVal, goldVal, bestDataT].filter(x => x > 0));

  // Decide effective mode:
  //  - "auto": defaults to Type 1 (4-Medal Broken Axis) so user sees ALL 4 medals + wide WR zone cleanly!
  //  - "broken": Type 1 (4-Medal Broken Axis)
  //  - "zoom": Type 2 (Ultra-Zoom WR/Gold)
  const effectiveMode = chartScaleMode === "zoom" ? "zoom" : "broken";

  // Compute Y-axis bounds & broken-axis geometry
  let useBroken = false;
  let yTop0 = padT, yTop1 = H - padB;
  let yBot0 = H - padB, yBot1 = H - padB;
  let topMinT, topMaxT, botMinT = 0, botMaxT = 0;
  const botInnerPad = 12;

  if (effectiveMode === "zoom") {
    // Type 2: Ultra-Zoom around WR & Gold (auto-includes best active point if not yet near Gold)
    const baseSpan = Math.max(0.10, (goldVal || bestDataT) - fastAnchor);
    let zoomLow = (goldVal || bestDataT) + Math.max(0.06, baseSpan * 0.42);
    if (activePb !== null && activePb > zoomLow - 0.02) {
      zoomLow = activePb + Math.max(0.05, baseSpan * 0.25);
    } else if (bestDataT > zoomLow - 0.02) {
      zoomLow = bestDataT + Math.max(0.05, baseSpan * 0.25);
    }
    topMinT = fastAnchor - Math.max(0.02, (zoomLow - fastAnchor) * 0.085);
    topMaxT = zoomLow;
  } else {
    // Type 1: Show WR + Gold + Silver in tall upper zone, and compress Bronze / slow outliers into clean bottom band!
    const upperMedalLow = (silverVal > 0 && silverVal > goldVal)
      ? silverVal + Math.max(0.055, (silverVal - fastAnchor) * 0.14)
      : ((goldVal || bestDataT) + Math.max(0.16, (goldVal || bestDataT) * 0.032));
    let focusLow = upperMedalLow;
    // If even the best time so far is slower than focusLow, pull focusLow down to include bestDataT
    if (bestDataT > focusLow - 0.02) {
      focusLow = bestDataT + Math.max(0.10, (bestDataT - fastAnchor) * 0.15);
    }
    const allWithMedals = allDataTimes.concat([wrVal, goldVal, silverVal, bronzeVal].filter(x => x > 0));
    const lowerOutliers = allWithMedals.filter(t => t > focusLow + 0.035);
    const maxOverall = Math.max(...allWithMedals);

    if (lowerOutliers.length > 0 && (maxOverall - focusLow) > Math.max(0.10, (focusLow - fastAnchor) * 0.35)) {
      useBroken = true;
      const totalPlotH = H - padT - padB; // 328px
      const gapH = 16;
      const botH = 66;
      const topH = totalPlotH - gapH - botH; // 246px (wide crisp WR/Gold/Silver zone!)
      yTop0 = padT;
      yTop1 = padT + topH;
      yBot0 = yTop1 + gapH;
      yBot1 = H - padB;

      topMinT = fastAnchor - Math.max(0.022, (focusLow - fastAnchor) * 0.075);
      topMaxT = focusLow;

      const rawBotMin = Math.min(...lowerOutliers);
      const rawBotMax = Math.max(...lowerOutliers);
      if (rawBotMax - rawBotMin < 0.05) {
        // Single value in bottom band (e.g. Bronze only) -> anchor nicely in lower half instead of floating at top of break
        botMinT = Math.max(topMaxT + 0.05, rawBotMin - Math.max(0.25, (rawBotMin - topMaxT) * 0.45));
        botMaxT = rawBotMax + Math.max(0.08, (rawBotMax - botMinT) * 0.18);
      } else {
        botMinT = Math.max(topMaxT + 0.02, rawBotMin);
        botMaxT = Math.max(botMinT + 0.15, rawBotMax);
      }
    } else {
      // Everything fits naturally on a single continuous tall axis without needing a break
      const span = Math.max(0.18, maxOverall - fastAnchor);
      topMinT = fastAnchor - Math.max(0.02, span * 0.08);
      topMaxT = maxOverall + Math.max(0.03, span * 0.09);
    }
  }

  const topRangeT = Math.max(0.05, topMaxT - topMinT);
  const botRangeT = Math.max(0.05, botMaxT - botMinT);
  const yOfTop = t => yTop0 + ((t - topMinT) / topRangeT) * (yTop1 - yTop0);
  const yOfBot = t => {
    if (Math.abs(botMaxT - botMinT) < 0.001) return 0.5 * (yBot0 + yBot1);
    const usableH = Math.max(10, (yBot1 - yBot0) - botInnerPad * 2);
    return (yBot0 + botInnerPad) + ((t - botMinT) / botRangeT) * usableH;
  };
  const yOfUnified = t => (useBroken && t > topMaxT) ? yOfBot(t) : yOfTop(t);

  // Build SVG defs (clipPaths for top & bottom axes so crossing lines break cleanly!)
  let defsHtml = `
    <defs>
      <clipPath id="chartTopClip"><rect x="${xStart}" y="${yTop0}" width="${plotW}" height="${Math.max(1, yTop1 - yTop0)}" /></clipPath>
      ${useBroken ? `<clipPath id="chartBotClip"><rect x="${xStart}" y="${yBot0}" width="${plotW}" height="${Math.max(1, yBot1 - yBot0)}" /></clipPath>` : ""}
    </defs>
  `;

  // Background zones (WR Zone = WR..Gold, Silver Zone = Gold..Silver)
  let bgHtml = `<rect x="${xStart}" y="${yTop0}" width="${plotW}" height="${(yTop1 - yTop0).toFixed(1)}" fill="#0A1324" />`;
  if (useBroken) {
    bgHtml += `<rect x="${xStart}" y="${yBot0}" width="${plotW}" height="${(yBot1 - yBot0).toFixed(1)}" fill="#09101F" />`;
  }
  if (goldVal > 0) {
    const yWrTop = Math.max(yTop0, Math.min(yTop1, yOfTop(wrVal > 0 ? wrVal : topMinT)));
    const yGoldClamped = Math.max(yTop0, Math.min(yTop1, yOfTop(goldVal)));
    if (yGoldClamped > yWrTop) {
      bgHtml += `<rect x="${xStart}" y="${yWrTop.toFixed(1)}" width="${plotW}" height="${(yGoldClamped - yWrTop).toFixed(1)}" fill="#10B981" opacity="0.065" />`;
    }
    if (silverVal > goldVal && silverVal <= topMaxT + 0.05) {
      const ySilClamped = Math.max(yTop0, Math.min(yTop1, yOfTop(silverVal)));
      if (ySilClamped > yGoldClamped) {
        bgHtml += `<rect x="${xStart}" y="${yGoldClamped.toFixed(1)}" width="${plotW}" height="${(ySilClamped - yGoldClamped).toFixed(1)}" fill="#FACC15" opacity="0.028" />`;
      }
    }
  }

  // Major & minor Y gridlines + Y labels (Top Panel)
  let gridHtml = "";
  const yStep = computeNiceStep(topRangeT, useBroken ? 7 : 8);
  const firstTick = Math.ceil(topMinT / yStep) * yStep;
  const minorStep = yStep / 2;
  for (let t = Math.ceil(topMinT / minorStep) * minorStep; t <= topMaxT + 1e-6; t += minorStep) {
    const yy = yOfTop(t);
    if (yy < yTop0 + 2 || yy > yTop1 - 2) continue;
    const isMajor = Math.abs(Math.round(t / yStep) * yStep - t) < yStep * 0.05;
    if (!isMajor) {
      gridHtml += `<line x1="${xStart}" y1="${yy.toFixed(1)}" x2="${xEnd}" y2="${yy.toFixed(1)}" stroke="#162133" stroke-width="0.7" stroke-dasharray="2,3" />`;
    }
  }
  for (let t = firstTick; t <= topMaxT + 1e-6; t += yStep) {
    const yy = yOfTop(t);
    if (yy < yTop0 + 4 || yy > yTop1 - 3) continue;
    gridHtml += `<line x1="${xStart}" y1="${yy.toFixed(1)}" x2="${xEnd}" y2="${yy.toFixed(1)}" stroke="#1E293B" stroke-width="0.95" />`;
    gridHtml += `<text x="${xStart - 8}" y="${(yy + 3.5).toFixed(1)}" fill="#94A3B8" font-size="10.5" font-weight="600" text-anchor="end">${fmtAxisTime(t)}</text>`;
  }

  // Bottom panel Y ticks (when Broken Axis is active)
  if (useBroken) {
    const botTicks = [];
    if (bronzeVal > topMaxT) botTicks.push(bronzeVal);
    const lowDataMin = Math.min(...allDataTimes.filter(t => t > topMaxT));
    if (isFinite(lowDataMin) && (!bronzeVal || Math.abs(lowDataMin - bronzeVal) > botRangeT * 0.25)) {
      botTicks.push(lowDataMin);
    }
    if (botTicks.length === 1) {
      const midB = 0.5 * (botMinT + botMaxT);
      if (Math.abs(midB - botTicks[0]) > botRangeT * 0.22) botTicks.push(midB);
    }
    botTicks.forEach(bt => {
      const yy = yOfBot(bt);
      gridHtml += `<line x1="${xStart}" y1="${yy.toFixed(1)}" x2="${xEnd}" y2="${yy.toFixed(1)}" stroke="#1E293B" stroke-width="0.85" />`;
      gridHtml += `<text x="${xStart - 8}" y="${(yy + 3.5).toFixed(1)}" fill="#94A3B8" font-size="10" font-weight="600" text-anchor="end">${fmtAxisTime(bt)}</text>`;
    });
  }

  // X-Axis Gen gridlines & ticks
  const xStep = computeNiceGenStep(xSpanG, 9);
  const firstG = Math.ceil(xMinG / xStep) * xStep;
  for (let g = firstG; g <= xMaxG + 1e-6; g += xStep) {
    const xx = xOf(g);
    if (xx < xStart + 4 || xx > xEnd - 4) continue;
    gridHtml += `<line x1="${xx.toFixed(1)}" y1="${yTop0}" x2="${xx.toFixed(1)}" y2="${yTop1}" stroke="#1E293B" stroke-width="0.75" stroke-dasharray="2,3" />`;
    if (useBroken) {
      gridHtml += `<line x1="${xx.toFixed(1)}" y1="${yBot0}" x2="${xx.toFixed(1)}" y2="${yBot1}" stroke="#1E293B" stroke-width="0.75" stroke-dasharray="2,3" />`;
    }
    gridHtml += `<text x="${xx.toFixed(1)}" y="${H - 10}" fill="#94A3B8" font-size="10.5" font-weight="600" text-anchor="middle">G${Math.round(g)}</text>`;
  }

  // Axes spines + Right gutter divider + Broken-axis diagonal slash marks (//)
  let axesHtml = `
    <line x1="${xStart}" y1="${yTop0}" x2="${xStart}" y2="${yTop1}" stroke="#334155" stroke-width="1.2" />
    <line x1="${xEnd}" y1="${yTop0}" x2="${xEnd}" y2="${yTop1}" stroke="#1E293B" stroke-width="1" />
    <line x1="${xStart}" y1="${H - padB}" x2="${xEnd}" y2="${H - padB}" stroke="#334155" stroke-width="1.2" />
  `;
  if (useBroken) {
    axesHtml += `
      <line x1="${xStart}" y1="${yBot0}" x2="${xStart}" y2="${yBot1}" stroke="#334155" stroke-width="1.2" />
      <line x1="${xEnd}" y1="${yBot0}" x2="${xEnd}" y2="${yBot1}" stroke="#1E293B" stroke-width="1" />
      <line x1="${xStart - 6}" y1="${yTop1 + 3}" x2="${xStart + 6}" y2="${yTop1 - 5}" stroke="#64748B" stroke-width="1.6" />
      <line x1="${xStart - 6}" y1="${yBot0 + 5}" x2="${xStart + 6}" y2="${yBot0 - 3}" stroke="#64748B" stroke-width="1.6" />
      <text x="${(xStart + xEnd) / 2}" y="${((yTop1 + yBot0) / 2 + 3.5).toFixed(1)}" fill="#64748B" font-size="9.5" font-style="italic" text-anchor="middle">✂ ตัดแกน (${fmtAxisTime(topMaxT)} – ${fmtAxisTime(botMinT)}) เพื่อขยายโซน WR และยังคงแสดงครบ 4 เหรียญ</text>
    `;
  }

  // Draw ALL 4 Medal Reference Lines (WR / Gold / Silver / Bronze)
  const halo = `paint-order="stroke" stroke="#0B1220" stroke-width="3.5" stroke-linejoin="round" font-weight="700"`;
  let medalsHtml = "";
  const usedRightMedalYs = [];
  const drawMedalLine = (val, col, labelTxt, alignLeft, dash) => {
    if (!val || val <= 0) return;
    const inTop = (val >= topMinT - 0.001 && val <= topMaxT + 0.001);
    const inBot = (useBroken && val > topMaxT + 0.001 && val <= botMaxT + 0.05);
    if (!inTop && !inBot) return;
    const yy = inTop ? yOfTop(val) : yOfBot(val);
    const yMinB = inTop ? yTop0 : yBot0;
    const yMaxB = inTop ? yTop1 : yBot1;
    let lblY = (yy - yMinB < 14) ? Math.min(yMaxB - 3, yy + 13) : (yy - 4);
    if (!alignLeft && usedRightMedalYs.some(py => Math.abs(py - lblY) < 13)) {
      lblY = Math.min(yMaxB - 3, yy + 13);
    }
    if (!alignLeft) usedRightMedalYs.push(lblY);
    const tx = alignLeft ? (xStart + 8) : (xEnd - 6);
    const anchor = alignLeft ? "start" : "end";
    medalsHtml += `
      <line x1="${xStart}" y1="${yy.toFixed(1)}" x2="${xEnd}" y2="${yy.toFixed(1)}" stroke="${col}" stroke-width="1.45" stroke-dasharray="${dash}" opacity="0.9" />
      <text x="${tx}" y="${lblY.toFixed(1)}" fill="${col}" font-size="11" text-anchor="${anchor}" ${halo}>${labelTxt}</text>
    `;
  };

  if (showWrLine) drawMedalLine(wrVal, "#10B981", `⚡ WR / เป้า ${r.fastestCustom > 0 ? "" : "~"}${fmtTime(wrVal)}`, true, "5,4");
  drawMedalLine(goldVal, "#FACC15", `Gold ${r.track.isUserGold ? "" : "~"}${fmtTime(goldVal)}`, false, "6,4");
  if (silverVal > 0) drawMedalLine(silverVal, "#CBD5E1", `Silver ${fmtTime(silverVal)}`, false, "5,4");
  if (bronzeVal > 0) drawMedalLine(bronzeVal, "#F59E0B", `Bronze ${fmtTime(bronzeVal)}`, false, "6,4");

  // Draw Curves (Top Panel + Bottom Panel if Broken Axis!)
  let topCurvesHtml = "";
  let botCurvesHtml = "";
  let topPointsHtml = "";
  let botPointsHtml = "";
  const rightLabelsRaw = [];

  // Helper to render one polyline into both top and bottom clipped panels
  const addCurve = (pts, stroke, width, dash, opacity, titleStr) => {
    if (pts.length < 2) return;
    const dashAttr = dash ? `stroke-dasharray="${dash}"` : "";
    const polyTop = pts.map(p => `${xOf(p.g).toFixed(1)},${yOfTop(p.t).toFixed(1)}`).join(" ");
    topCurvesHtml += `<polyline fill="none" stroke="${stroke}" stroke-width="${width}" ${dashAttr} opacity="${opacity}" stroke-linejoin="round" stroke-linecap="round" points="${polyTop}"><title>${escapeHtml(titleStr)}</title></polyline>`;
    if (useBroken) {
      // Exact X interpolation across the topMaxT cut so bottom-band segments align vertically with top-panel exits!
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const aBot = a.t > topMaxT, bBot = b.t > topMaxT;
        if (!aBot && !bBot) continue;
        let x1 = xOf(a.g), y1 = aBot ? yOfBot(a.t) : yBot0;
        let x2 = xOf(b.g), y2 = bBot ? yOfBot(b.t) : yBot0;
        if (aBot !== bBot && Math.abs(b.t - a.t) > 1e-6) {
          const frac = (topMaxT - a.t) / (b.t - a.t);
          const crossX = xOf(a.g + frac * (b.g - a.g));
          if (!aBot) { x1 = crossX; y1 = yBot0; }
          else { x2 = crossX; y2 = yBot0; }
        }
        botCurvesHtml += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${stroke}" stroke-width="${width}" ${dashAttr} opacity="${opacity}" stroke-linecap="round"><title>${escapeHtml(titleStr)}</title></line>`;
      }
    }
  };

  // 1. Archived overlay trials
  overlayEntries.forEach(e => {
    const tPts = e.pts;
    if (tPts.length === 0) return;
    const dash = e.isChamp ? "" : "5,4";
    const lw = e.isChamp ? "2.4" : "1.7";
    const op = e.isChamp ? "0.95" : "0.78";
    addCurve(tPts, e.color, lw, dash, op, `#${e.displayNum} ${e.w}w • PB ${e.pbTxt}`);

    const bestPt = tPts.reduce((acc, p) => (p.t < acc.t ? p : acc), tPts[0]);
    tPts.forEach(p => {
      const cx = xOf(p.g);
      const isBest = p === bestPt;
      const inTop = p.t <= topMaxT;
      const inBot = useBroken && p.t > topMaxT;
      if (!inTop && !inBot) return;
      const cy = inTop ? yOfTop(p.t) : yOfBot(p.t);
      const tip = `#${e.displayNum} ${e.w}w • Gen ${p.g}: ${fmtTime(p.t)}`;
      let markerHtml = "";
      if (isBest && e.isChamp) {
        markerHtml = `<polygon points="${buildStarPath(cx, cy, 7.2, 3.2)}" fill="#FDE047" stroke="${e.color}" stroke-width="1.1"><title>👑 แชมป์ ${tip}</title></polygon>`;
      } else if (isBest) {
        markerHtml = `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.6" fill="${e.color}" stroke="#F8FAFC" stroke-width="1.2"><title>PB ${tip}</title></circle>`;
      } else {
        markerHtml = `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${e.isChamp ? "3.2" : "2.6"}" fill="${e.color}" stroke="#0B1220" stroke-width="0.8" opacity="0.92"><title>${tip}</title></circle>`;
      }
      if (inTop) topPointsHtml += markerHtml;
      else {
        botPointsHtml += markerHtml;
        botPointsHtml += `<text x="${(cx + 8).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" fill="${e.color}" font-size="10" font-weight="700" ${halo}>#${e.displayNum} (${fmtAxisTime(p.t)})</text>`;
      }
    });

    const lastPt = tPts[tPts.length - 1];
    const endY = Math.max(yTop0 + 10, Math.min(yTop1 - 10, yOfUnified(lastPt.t)));
    rightLabelsRaw.push({
      y: endY,
      ex: xOf(lastPt.g),
      ey: yOfUnified(lastPt.t),
      inBot: useBroken && lastPt.t > topMaxT,
      color: e.color,
      text: e.shortTag,
      isActive: false
    });
  });

  // 2. Active Run curve & value callouts on top
  const actPts = timedLogs.map(l => ({ g: l.gen, t: l.time }));
  if (actPts.length > 0) {
    addCurve(actPts, "#38BDF8", "3.2", "", "1", `รอบนี้ ${r.effectiveW}w`);
    actPts.forEach((p, idx) => {
      const cx = xOf(p.g);
      const inTop = p.t <= topMaxT;
      const inBot = useBroken && p.t > topMaxT;
      if (!inTop && !inBot) return;
      const cy = inTop ? yOfTop(p.t) : yOfBot(p.t);
      const dotHtml = `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5.2" fill="#38BDF8" stroke="#0B1220" stroke-width="1.6"><title>รอบนี้ Gen ${p.g}: ${fmtTime(p.t)}</title></circle>`;
      // Smart value label offset to avoid overlapping curve / medal lines
      const prevT = idx > 0 ? actPts[idx - 1].t : p.t;
      const nextT = idx < actPts.length - 1 ? actPts[idx + 1].t : p.t;
      let lx = cx, ly = cy - 11, lAnchor = "middle";
      if (idx === 0 && cy > yTop1 - 24 && inTop) {
        lx = cx + 10; ly = cy + 3; lAnchor = "start";
      } else if (p.t >= prevT && p.t >= nextT && idx > 0) {
        // Local valley (slower dip) -> place label below dot
        ly = Math.min((inTop ? yTop1 : yBot1) - 4, cy + 16);
      } else if (cy < (inTop ? yTop0 : yBot0) + 22) {
        ly = cy + 16;
      } else if (idx > 0 && idx < actPts.length - 1 && Math.abs(p.t - nextT) < 0.005) {
        // Flat plateau -> place below dot so it stays clear of overlay curves above
        ly = Math.min((inTop ? yTop1 : yBot1) - 4, cy + 16);
      }
      const lblTxt = p.t >= 60 ? fmtTime(p.t) : p.t.toFixed(2);
      const valLbl = `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="#7DD3FC" font-size="10.5" text-anchor="${lAnchor}" ${halo}>${lblTxt}</text>`;
      if (inTop) topPointsHtml += dotHtml + valLbl;
      else botPointsHtml += dotHtml + `<text x="${(cx + 9).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" fill="#7DD3FC" font-size="10.5" text-anchor="start" ${halo}>${lblTxt}</text>`;
    });

    const lastA = actPts[actPts.length - 1];
    const actPbShort = activePb !== null ? (activePb >= 60 ? fmtTime(activePb) : activePb.toFixed(2)) : "-";
    const endY = Math.max(yTop0 + 10, Math.min((useBroken ? yBot1 : yTop1) - 10, yOfUnified(lastA.t)));
    rightLabelsRaw.push({
      y: endY,
      ex: xOf(lastA.g),
      ey: yOfUnified(lastA.t),
      inBot: useBroken && lastA.t > topMaxT,
      color: "#38BDF8",
      text: `รอบนี้ ${r.effectiveW}w • ${actPbShort}`,
      isActive: true
    });
  }

  // 3. Collision-free Right Gutter Endpoint Pills
  let rightGutterHtml = "";
  const hasBotEnd = rightLabelsRaw.some(it => it.inBot);
  const maxLabelY = (useBroken && hasBotEnd) ? (yBot1 - 12) : (yTop1 - 12);
  const resolvedLabels = resolveChartLabelYs(rightLabelsRaw, 24, yTop0 + 14, maxLabelY);
  resolvedLabels.forEach(item => {
    const pillX = xEnd + 10;
    const pillW = padR - 16;
    const pillH = 20;
    const py = item.labelY;
    const leaderStartY = Math.max(yTop0, Math.min(H - padB, item.ey));
    rightGutterHtml += `
      <line x1="${item.ex.toFixed(1)}" y1="${leaderStartY.toFixed(1)}" x2="${(pillX - 2).toFixed(1)}" y2="${py.toFixed(1)}" stroke="${item.color}" stroke-width="0.9" stroke-dasharray="2,3" opacity="0.52" />
      <rect x="${pillX}" y="${(py - pillH / 2).toFixed(1)}" width="${pillW}" height="${pillH}" rx="5" fill="#0F172A" stroke="${item.color}" stroke-width="${item.isActive ? "1.35" : "0.95"}" opacity="0.95" />
      <text x="${pillX + 7}" y="${(py + 3.6).toFixed(1)}" fill="${item.color}" font-size="10.2" font-weight="800">${escapeHtml(item.text)}</text>
    `;
  });

  // 4. In WR-Zoom mode, add compact bottom callout showing hidden Silver/Bronze medals & slow early points
  let zoomFooterHtml = "";
  if (effectiveMode === "zoom") {
    const belowParts = [];
    if (silverVal > topMaxT) belowParts.push(`Silver ${fmtTime(silverVal)}`);
    if (bronzeVal > topMaxT) belowParts.push(`Bronze ${fmtTime(bronzeVal)}`);
    const hiddenPts = [];
    if (actPts.length > 0 && actPts[0].t > topMaxT) hiddenPts.push(`รอบนี้ G${actPts[0].g}=${fmtAxisTime(actPts[0].t)}`);
    overlayEntries.forEach(e => {
      if (e.pts.length > 0 && e.pts[0].t > topMaxT) hiddenPts.push(`#${e.displayNum} G${e.pts[0].g}=${fmtAxisTime(e.pts[0].t)}`);
    });
    const chunks = [];
    if (belowParts.length > 0) chunks.push(`↓ เลยกรอบล่าง: ${belowParts.join(" • ")}`);
    if (hiddenPts.length > 0) chunks.push(`จุดเปิดหัว: ${hiddenPts.slice(0, 3).join(" • ")}`);
    if (chunks.length > 0) {
      const footTxt = chunks.join("   |   ");
      const boxW = Math.min(plotW - 20, Math.max(260, footTxt.length * 6.2 + 20));
      zoomFooterHtml = `
        <rect x="${xStart + 8}" y="${yTop1 - 24}" width="${boxW.toFixed(0)}" height="19" rx="5" fill="#1E293B" stroke="#334155" stroke-width="0.9" opacity="0.92" />
        <text x="${xStart + 16}" y="${yTop1 - 11}" fill="#94A3B8" font-size="9.8" font-weight="600">${escapeHtml(footTxt)}</text>
      `;
    }
  }

  svg.innerHTML = `
    ${defsHtml}
    ${bgHtml}
    ${gridHtml}
    ${axesHtml}
    ${medalsHtml}
    <g clip-path="url(#chartTopClip)">${topCurvesHtml}</g>
    ${useBroken ? `<g clip-path="url(#chartBotClip)">${botCurvesHtml}</g>` : ""}
    ${topPointsHtml}
    ${botPointsHtml}
    ${rightGutterHtml}
    ${zoomFooterHtml}
    ${dnfMarkers}
  `;
}

function toggleChartOverlay() {
  chartOverlayEnabled = !chartOverlayEnabled;
  safeSetStorage(OVERLAY_PREF_KEY, chartOverlayEnabled ? "1" : "0");
  updateConsole();
}
