// =========================================================================
// js/physics-analyzer.js — Track Geometry Transform, 1D Physics & Virgil Spec
// Dante & Virgil AI Tuning Console (Release 3.6.5)
// =========================================================================

function transformPiece(ptype, gx, gy, rot) {
  const p = PIECES[ptype];
  let w = p.w, h = p.h;
  let ports = p.ports.map(pt => [pt[0], pt[1], pt[2]]);
  for (let i = 0; i < (rot % 4); i++) {
    ports = ports.map(([cx, cy, d]) => [h - 1 - cy, cx, (d + 1) % 4]);
    const tmp = w; w = h; h = tmp;
  }
  const gports = ports.map(([cx, cy, d]) => ({ x: gx + cx, y: gy + cy, d }));
  return { w, h, ports: gports };
}


// =========================================================================
// 3. CHANNEL-BY-CHANNEL PHYSICS & GEOMETRY TRACK ANALYZER ENGINE (v11)
// =========================================================================
function simulateTrackPhysics(steps, startPiece, isCircuit) {
  // Telemetry-calibrated 1D physics (v26):
  // Calibrated against real video telemetry of Rookie Arch (308.5m Sprint -> ~6.56s, 242 km/h finish,
  // visible asphalt drift & cornering scrub on R=60m corners) + Circuit/Ice benchmarks.
  const V_TOP = 74.0;     // m/s (~266 km/h asymptotic asphalt top speed)
  const A_LAUNCH = 24.0;  // m/s^2 low-speed launch accel (tapers down smoothly as speed approaches V_TOP)
  const B_BASE = 36.0;    // m/s^2 base braking decel
  const LAT_G = 80.0;     // m/s^2 lateral grip limit (above 30% load, tire slip scrubs forward accel)

  const segList = [];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    const p = PIECES[st.piece.t];
    if (p.exactLen <= 0) continue;
    segList.push({
      stepIdx: i,
      len: p.exactLen,
      radius: p.radius,
      surf: st.piece.s || "asphalt",
      kind: p.kind,
      name: p.name
    });
  }
  if (isCircuit && startPiece) {
    segList.push({
      stepIdx: 0,
      len: 20,
      radius: 999,
      surf: startPiece.s || "asphalt",
      kind: "start",
      name: "Start (ขาเข้า)"
    });
  }

  const nodes = [];
  for (const seg of segList) {
    const n = Math.max(1, Math.round(seg.len / 8.0));
    const dl = seg.len / n;
    const s = SURFACES[seg.surf] || SURFACES.asphalt;
    let vSurfTop = V_TOP * s.speedMult;
    if (seg.kind === "rough") vSurfTop *= 0.85;
    else if (seg.kind === "slope") vSurfTop *= 0.94;

    let vLim = vSurfTop;
    if (seg.radius < 900) {
      let vCorner = Math.sqrt(LAT_G * s.grip * seg.radius);
      if (seg.kind === "hairpin") vCorner *= 0.88;
      else if (seg.kind === "plat_crn") vCorner *= 0.80;
      else if (seg.kind === "sbend") vCorner *= 0.94;
      vLim = Math.min(vSurfTop, vCorner);
    }
    for (let k = 0; k < n; k++) {
      nodes.push({
        stepIdx: seg.stepIdx,
        dl,
        vLim,
        vSurfTop,
        accelMult: s.accel,
        grip: s.grip,
        b: B_BASE * s.brake,
        radius: seg.radius,
        surf: seg.surf,
        kind: seg.kind,
        name: seg.name
      });
    }
  }

  const m = nodes.length;
  if (m === 0) {
    return {
      estTime: 0, maxV: 0, maxVKmh: 0, minV: 0, minCornerV: 0, minCornerVKmh: 0,
      brakeZones: 0, maxBrakeDrop: 0, maxBrakeDist: 0, brakingStepIndices: new Set(),
      highSlipCornerCount: 0, highSlipStepIndices: new Set(), maxLatRatio: 0,
      cornerSpeedSpread: 0, cornerSpeedSpreadKmh: 0
    };
  }

  const v = nodes.map(nd => nd.vLim);
  const passes = isCircuit ? 2 : 1;

  // Backward pass (braking constraints)
  for (let pass = 0; pass < passes; pass++) {
    for (let i = m - 1; i >= 0; i--) {
      const nxt = isCircuit ? (i + 1) % m : (i + 1 < m ? i + 1 : -1);
      if (nxt !== -1) {
        const vAllow = Math.sqrt(v[nxt] * v[nxt] + 2 * nodes[i].b * nodes[i].dl);
        if (vAllow < v[i]) v[i] = vAllow;
      }
    }
  }

  // Forward pass (speed-dependent tapered acceleration + cornering slip scrub!)
  let vCur = isCircuit ? v[m - 1] : 2.0;
  for (let pass = 0; pass < passes; pass++) {
    if (!isCircuit) vCur = 2.0;
    for (let i = 0; i < m; i++) {
      const nd = nodes[i];
      const vRatio = Math.min(0.98, vCur / Math.max(10.0, nd.vSurfTop));
      let aEff = A_LAUNCH * nd.accelMult * Math.max(0.08, 1.0 - 0.88 * vRatio);
      if (nd.radius < 900) {
        const latReq = (vCur * vCur) / nd.radius;
        const slipRatio = latReq / Math.max(1.0, LAT_G * nd.grip);
        if (slipRatio > 0.30) {
          const scrub = Math.min(0.75, (slipRatio - 0.30) * 0.90);
          aEff *= (1.0 - scrub);
        }
      }
      const vAcc = Math.sqrt(vCur * vCur + 2 * aEff * nd.dl);
      if (vAcc < v[i]) v[i] = vAcc;
      vCur = v[i];
    }
  }

  // Final backward pass for circuit boundary consistency
  if (isCircuit) {
    for (let i = m - 1; i >= 0; i--) {
      const nxt = (i + 1) % m;
      const vAllow = Math.sqrt(v[nxt] * v[nxt] + 2 * nodes[i].b * nodes[i].dl);
      if (vAllow < v[i]) v[i] = vAllow;
    }
  }

  let estTime = 0;
  let maxV = 0;
  let minV = 999;
  let minCornerV = 999;
  let brakeZones = 0;
  let maxBrakeDrop = 0;
  let maxBrakeDist = 0;
  let curDrop = 0;
  let curBDist = 0;
  let inBrake = false;
  const brakingStepIndices = new Set();
  const cornerEntryMap = new Map();
  const highSlipStepIndices = new Set();
  let maxLatRatio = 0;

  for (let i = 0; i < m; i++) {
    const nd = nodes[i];
    const vPrev = isCircuit ? v[(i - 1 + m) % m] : (i === 0 ? 2.0 : v[i - 1]);
    const vAvg = Math.max(4.0, 0.5 * (vPrev + v[i]));
    estTime += nd.dl / vAvg;
    if (v[i] > maxV) maxV = v[i];
    if (v[i] < minV) minV = v[i];
    if (nd.radius < 900) {
      if (v[i] < minCornerV) minCornerV = v[i];
      if (!cornerEntryMap.has(nd.stepIdx)) cornerEntryMap.set(nd.stepIdx, vPrev);
      const latRatio = ((v[i] * v[i]) / nd.radius) / Math.max(1.0, LAT_G * nd.grip);
      if (latRatio > maxLatRatio) maxLatRatio = latRatio;
      // Slip only occurs on loose/low-grip surfaces (Ice / Dirt); Asphalt & Rubber do not slip
      if ((nd.surf === "ice" || nd.surf === "dirt") && latRatio >= 0.45 && nd.radius <= 60) {
        highSlipStepIndices.add(nd.stepIdx);
      }
    }

    const dv = vPrev - v[i];
    if (dv > 0.8) {
      if (!inBrake) {
        inBrake = true;
        brakeZones++;
      }
      curDrop += dv;
      curBDist += nd.dl;
      if (curDrop > maxBrakeDrop) maxBrakeDrop = curDrop;
      if (curBDist > maxBrakeDist) maxBrakeDist = curBDist;
      const nxtIdx = isCircuit ? (i + 1) % m : Math.min(m - 1, i + 1);
      brakingStepIndices.add(nodes[nxtIdx].stepIdx);
    } else {
      inBrake = false;
      curDrop = 0;
      curBDist = 0;
    }
  }

  const entrySpeeds = Array.from(cornerEntryMap.values());
  const cornerSpeedSpread = entrySpeeds.length >= 2
    ? (Math.max(...entrySpeeds) - Math.min(...entrySpeeds))
    : 0;
  const finalMinCornerV = minCornerV < 999 ? Number(minCornerV.toFixed(1)) : Number(maxV.toFixed(1));

  return {
    estTime: Math.max(0.5, Number(estTime.toFixed(2))),
    maxV: Number(maxV.toFixed(1)),
    maxVKmh: Math.round(maxV * 3.6),
    minV: minV < 999 ? Number(minV.toFixed(1)) : 0,
    minCornerV: finalMinCornerV,
    minCornerVKmh: Math.round(finalMinCornerV * 3.6),
    brakeZones,
    maxBrakeDrop: Number(maxBrakeDrop.toFixed(1)),
    maxBrakeDist: Math.round(maxBrakeDist),
    brakingStepIndices,
    highSlipCornerCount: highSlipStepIndices.size,
    highSlipStepIndices,
    maxLatRatio: Number(maxLatRatio.toFixed(2)),
    cornerSpeedSpread: Number(cornerSpeedSpread.toFixed(1)),
    cornerSpeedSpreadKmh: Math.round(cornerSpeedSpread * 3.6)
  };
}

function analyzeGridTrack() {
  return analyzePiecesArray(placedPieces);
}

function analyzePiecesArray(rawPieces) {
  const piecesList = (Array.isArray(rawPieces) ? rawPieces : []).map((it, idx) => ({
    id: it.id !== undefined ? it.id : (idx + 1),
    t: it.t,
    x: Number(it.x) || 0,
    y: Number(it.y) || 0,
    r: ((Number(it.r) || 0) % 4 + 4) % 4,
    s: SURFACES[it.s] ? it.s : "asphalt"
  })).filter(it => PIECES[it.t]);
  const totalPlaced = piecesList.length;
  const startPiece = piecesList.find(p => p.t === "start");

  if (!startPiece) {
    return {
      valid: false,
      reason: "กระดานยังว่างหรือยังไม่ได้วางจุด Start — เลือก Start (1×1) กด R หมุนทิศออกตัว แล้วคลิกวางบนกริด 16×16",
      totalPlaced,
      connectedCount: 0,
      steps: [],
      totalDistExact: 0
    };
  }

  const piecePorts = new Map();
  piecesList.forEach(it => piecePorts.set(it.id, transformPiece(it.t, it.x, it.y, it.r)));

  const startTf = piecePorts.get(startPiece.id);
  const steps = [];
  const visitedIds = new Set([startPiece.id]);

  steps.push({
    piece: startPiece,
    entryPort: startTf.ports[0],
    exitPort: startTf.ports[1],
    inHeading: startTf.ports[1].d,
    outHeading: startTf.ports[1].d,
    turnDir: "straight"
  });

  let curExit = startTf.ports[1];
  let isCircuit = false;
  let hitFinish = false;

  while (true) {
    const nx = curExit.x + DIRS[curExit.d].dx;
    const ny = curExit.y + DIRS[curExit.d].dy;
    const opp = (curExit.d + 2) % 4;
    let found = null;

    for (const it of piecesList) {
      const tf = piecePorts.get(it.id);
      for (let pi = 0; pi < tf.ports.length; pi++) {
        const pt = tf.ports[pi];
        if (pt.x === nx && pt.y === ny && pt.d === opp) {
          found = { piece: it, entryPort: pt, exitPort: tf.ports[1 - pi] };
          break;
        }
      }
      if (found) break;
    }

    if (!found) break;
    if (found.piece.id === startPiece.id) {
      isCircuit = true;
      break;
    }
    if (visitedIds.has(found.piece.id)) break;

    visitedIds.add(found.piece.id);
    const inH = (found.entryPort.d + 2) % 4;
    const outH = found.exitPort.d;
    const spec = PIECES[found.piece.t];
    let turnDir = "straight";

    if (spec.kind === "sbend") {
      turnDir = found.piece.t === "sbend_r" ? "s_right" : "s_left";
    } else if (spec.kind === "loop") {
      turnDir = found.piece.t === "loop_r" ? "loop_r" : "loop_l";
    } else if (outH === (inH + 1) % 4) {
      turnDir = "right";
    } else if (outH === (inH + 3) % 4) {
      turnDir = "left";
    } else if (outH === (inH + 2) % 4) {
      const hx = DIRS[inH].dx, hy = DIRS[inH].dy;
      const dx = found.exitPort.x - found.entryPort.x;
      const dy = found.exitPort.y - found.entryPort.y;
      const cross = hx * dy - hy * dx;
      turnDir = cross >= 0 ? "u_right" : "u_left";
    }

    steps.push({
      piece: found.piece,
      entryPort: found.entryPort,
      exitPort: found.exitPort,
      inHeading: inH,
      outHeading: outH,
      turnDir
    });

    if (found.piece.t === "finish") {
      hitFinish = true;
      break;
    }

    curExit = found.exitPort;
  }

  const trackState = isCircuit ? "circuit" : (hitFinish ? "sprint" : "open");
  const modeLabel = isCircuit ? "Circuit" : (hitFinish ? "Sprint" : "ยังไม่ปิดปลาย");

  // Run 1D Forward-Backward Speed Profile Physics Simulator!
  const phys = simulateTrackPhysics(steps, startPiece, isCircuit);

  let totalDistExact = 0;
  const surfDist = { asphalt: 0, dirt: 0, sand: 0, ice: 0, rubber: 0, boost: 0 };
  let leftTurns = 0, rightTurns = 0;
  let totalCorners = 0;
  let tightCount = 0, cornerCount = 0, sweeperCount = 0, hairpinCount = 0, sbendCount = 0;
  let jumpCount = 0, roughCount = 0, slopeCount = 0, loopCount = 0, platformCount = 0, platCornerCount = 0;
  let minRadius = 999;
  let maxRunup = 0;
  let curRunup = 0;
  let curBoostCarry = 0;
  let prevTurnSide = null;
  let alternatingTurns = 0;
  let surfaceTransitions = 0;

  const hazards = [];
  let hasBoostIntoCorner = false;
  let hasIceCorner = false;
  let hasDirtCorner = false;
  let hasRubberCorner = false;
  let hasSand = false;
  let hasJumpIntoCorner = false;

  if (isCircuit && steps.length > 1) {
    let backRun = 0;
    for (let i = steps.length - 1; i >= 1; i--) {
      const sp = PIECES[steps[i].piece.t];
      if (sp.radius === 999 && sp.kind !== "loop") backRun += sp.exactLen;
      else break;
    }
    curRunup = backRun + 20;
  }

  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    const p = PIECES[st.piece.t];
    const sId = st.piece.s || "asphalt";
    const prevStep = i > 0 ? steps[i - 1] : (isCircuit ? steps[steps.length - 1] : null);
    const prevP = prevStep ? PIECES[prevStep.piece.t] : null;
    const prevSurf = prevStep ? (prevStep.piece.s || "asphalt") : sId;

    totalDistExact += p.exactLen;
    if (p.exactLen > 0) {
      surfDist[sId] = (surfDist[sId] || 0) + p.exactLen;
      if (prevStep && prevSurf !== sId && prevP.exactLen > 0) surfaceTransitions++;
    }

    if (p.kind === "finish") continue;

    const isCornerish = (p.kind === "corner" || p.kind === "hairpin" || p.kind === "sbend" || p.kind === "plat_crn");
    if (sId === "sand") hasSand = true;

    if (p.kind === "jump") jumpCount++;
    if (p.kind === "rough") roughCount++;
    if (p.kind === "slope") slopeCount++;
    if (p.kind === "loop") loopCount++;
    if (p.kind === "platform") platformCount++;
    if (p.kind === "plat_crn") { platformCount++; platCornerCount++; }

    if (isCornerish) {
      totalCorners++;
      minRadius = Math.min(minRadius, p.radius);
      if (p.id === "tight") tightCount++;
      if (p.id === "corner") cornerCount++;
      if (p.id === "sweeper") sweeperCount++;
      if (p.id === "hairpin") hairpinCount++;
      if (p.kind === "sbend") sbendCount++;

      if (st.turnDir === "left" || st.turnDir === "u_left") leftTurns++;
      if (st.turnDir === "right" || st.turnDir === "u_right") rightTurns++;
      if (st.turnDir === "s_right" || st.turnDir === "s_left") { leftTurns++; rightTurns++; alternatingTurns++; }

      const side = (st.turnDir === "left" || st.turnDir === "u_left") ? "L"
                 : (st.turnDir === "right" || st.turnDir === "u_right") ? "R" : null;
      if (side && prevTurnSide && side !== prevTurnSide) alternatingTurns++;
      if (side) prevTurnSide = side;

      const effectiveEntrySpeed = curRunup + curBoostCarry;
      maxRunup = Math.max(maxRunup, effectiveEntrySpeed);

      if (curBoostCarry > 0 && phys.brakingStepIndices.has(i)) {
        hasBoostIntoCorner = true;
        hazards.push({ sev: "crit", text: `ช่อง #${i+1} (${p.name}): พุ่งจาก Boost เกินลิมิตโค้ง R=${p.radius}m → ต้องเปิด Speed + Curve preview ≥ 2 เพื่อชะลอก่อนเข้า` });
      } else if (phys.brakingStepIndices.has(i) && p.radius <= 20 && sId !== "rubber") {
        hazards.push({ sev: "crit", text: `ช่อง #${i+1} (${p.name}): ฟิสิกส์ชี้ว่าเป็นจุดเบรกหนักเข้าหักศอก R=20m → ต้องเปิด Speed = ON` });
      }

      if (prevP && prevP.kind === "jump") {
        hasJumpIntoCorner = true;
        hazards.push({ sev: "crit", text: `ช่อง #${i}→#${i+1}: เนินกระโดด (${prevP.name}) ต่อเข้าโค้ง (${p.name}) → รถลอยเบรกกลางอากาศไม่ได้ ต้องเปิด Speed + Curve ≥ 2` });
      }

      if (sId === "ice") {
        hasIceCorner = true;
        hazards.push({ sev: "crit", text: `ช่อง #${i+1} (${p.name} • Ice): โค้งน้ำแข็งแรงยึดเกาะต่ำมาก → เปิด Slip = ON, เบรกแต่เนิ่นๆ, ลดแรงหักพวงมาลัย` });
      } else if (sId === "dirt") {
        hasDirtCorner = true;
        hazards.push({ sev: "warn", text: `ช่อง #${i+1} (${p.name} • Dirt): โค้งดินรถดริฟต์บาน → เปิด Slip = ON และถ่าง FOV เผื่อมุมขวางลำ` });
      } else if (sId === "rubber") {
        hasRubberCorner = true;
      }

      curRunup = p.radius >= 100 ? Math.min(curRunup, 40) : 0;
      curBoostCarry = 0;
    } else {
      if (sId === "sand") { curRunup = 0; curBoostCarry = 0; }
      else if (sId === "boost") { curRunup += p.exactLen; curBoostCarry = Math.min(160, curBoostCarry + 80); }
      else if (sId === "rubber") { curRunup = Math.min(60, curRunup + p.exactLen * 0.5); curBoostCarry = Math.max(0, curBoostCarry - 40); }
      else { curRunup += p.exactLen; curBoostCarry = Math.max(0, curBoostCarry - 20); }
    }
  }

  if (isCircuit) {
    const startSurf = startPiece.s || "asphalt";
    totalDistExact += 20;
    surfDist[startSurf] = (surfDist[startSurf] || 0) + 20;
  }

  // Track-level physics & geometry flags
  const hasBothDirs = (leftTurns > 0 && rightTurns > 0);
  const hasIce = surfDist.ice > 0;
  const hasDirt = surfDist.dirt > 0;
  const hasBoost = surfDist.boost > 0;
  const isSlip = hasIce || hasDirt;
  const iceRatio = surfDist.ice / Math.max(1, totalDistExact);
  const isPureStraight = (totalCorners === 0 && loopCount === 0);
  const needBraking = (phys.maxBrakeDrop >= 5.0);
  const hasHardBraking = (phys.maxBrakeDrop >= 14.0) || hairpinCount > 0;
  const hasHighSpeedSlip = (isSlip && phys.highSlipCornerCount > 0 && minRadius <= 60);
  const hasMultiSpeedCorners = (totalCorners >= 2 && phys.cornerSpeedSpread >= 12.0);

  // Global hazards & contextual guidance
  if (trackState === "open") {
    hazards.unshift({ sev: "warn", text: `ปลายสนามยังไม่ปิด — วางชิ้น Finish (20m) ปิดท้ายสำหรับสนาม Sprint หรือวนถนนกลับมาเชื่อมจุด Start (+20m ขาเข้า) สำหรับสนาม Circuit` });
  }
  if (isPureStraight && platformCount === 0) {
    hazards.push({ sev: "good", text: `สนามทางตรงล้วน (0 โค้ง): ไม่ต้องเปิด Curve Preview และไม่ต้องส่อง Ray ไกล — เน้นล็อกพวงมาลัยนิ่ง (Smooth steering 0.5) + กด GAS เต็มหลอด` });
  }
  if (loopCount > 0) hazards.push({ sev: "info", text: `มีทางม้วนตีลังกา (${loopCount} จุด): ต้องอัดความเร็วเข้าลูปให้ถึงเกณฑ์ → เปิด Speed = ON และดัน Speed Reward ช่วง Phase 1 = 2.0` });
  if (platformCount > 0) hazards.push({ sev: "crit", text: `มีแพลตฟอร์มไร้กำแพง (${platformCount} ชิ้น${platCornerCount ? `, หักศอก ${platCornerCount}` : ""}): หลุดขอบคือตกทันที → เปิด Track position + Penalty "Stay on the road" (บวกเวลาหลอกเมื่อล้อลงแถบข้างถนน) ช่วยประคอง` });
  if (hasSand) hazards.push({ sev: "info", text: `มีพื้นทรายลึก (Sand ${Math.round(surfDist.sand)}m): รถจะโดนหน่วงช้าลงมาก ความเร็วเข้าโค้งถัดไปจะต่ำลงตามจริง` });
  if (hasRubberCorner) hazards.push({ sev: "good", text: `มีพื้นยางเหนียวบนโค้ง (Rubber): แรงยึดเกาะสูง เข้าโค้งได้คมขึ้นโดยไม่บานง่าย แต่ความเร็วปลายจะถูกจำกัด` });
  if (roughCount > 0) hazards.push({ sev: "warn", text: `มีทางขรุขระ/ลูกระนาด (${roughCount} ชิ้น): เสี่ยงพวงมาลัยสะบัดตอนล้อกระเด้ง → เพิ่ม Smooth steering 0.5 ใน Phase 1–2` });
  if (hasIce && !hasIceCorner) hazards.push({ sev: "warn", text: `มีทางตรงน้ำแข็ง (Ice ${Math.round(surfDist.ice)}m): แรงยึดเกาะต่ำมาก หากหักพวงมาลัยแรงจะเสียอาการ → เพิ่ม Smooth steering 0.5` });
  if (hasHighSpeedSlip && (hasIceCorner || hasDirtCorner)) {
    hazards.push({ sev: "warn", text: `โค้งพื้นลื่นความเร็วสูง (โหลดข้าง ${Math.round(phys.maxLatRatio * 100)}% ใน ${phys.highSlipCornerCount} โค้ง) → เปิด Slip + Steering และถ่าง FOV เผื่อมุมดริฟต์` });
  }
  if (hasMultiSpeedCorners) {
    hazards.push({ sev: "info", text: `ความเร็วเข้าโค้งแต่ละจุดต่างกันมาก (ต่างกัน ~${phys.cornerSpeedSpreadKmh} km/h) → เปิด Speed + ใช้ Hidden Layer เพื่อแยกน้ำหนักพวงมาลัยระหว่างโค้งช้ากับโค้งเร็ว` });
  }
  if (hazards.length === 0) {
    hazards.push({ sev: "good", text: `สนามทางเรียบอัดคันเร่งเต็มหลอดได้ตลอด (0 จุดเบรก • โหลดโค้งต่ำ) เหมาะกับสมอง Direct ขนาดเล็กสุดเพื่อให้คอนเวิร์จเข้า WR ไวสุด` });
  }

  // =======================================================================
  // 4. PHYSICS-DRIVEN VIRGIL BRAIN ARCHITECTURE & ARCHETYPE CLASSIFICATION
  // =======================================================================
  const reasons = [];
  let archetype = { id: "flow", label: "🏎️ Full-Throttle Flow", badgeClass: "badge green" };

  let needSpeed = false;
  let needSteering = false;
  let needSlip = false;
  let needTrackPos = false;
  let rays = 5;
  let fov = 100;
  let range = 180;
  let curvePreview = 0;
  let hiddenLayers = [];
  let hiddenLabel = "None (Direct)";
  let complexity = 0;

  if (isPureStraight && platformCount === 0) {
    // CASE A: Pure Straight / Drag Track (0 corners, walled)
    archetype = { id: "drag", label: "⚡ Pure Drag (ทางตรงล้วน)", badgeClass: "badge" };
    rays = 3;
    fov = 60;
    const lookaheadM = Math.min(48.0, Math.max(36.0, totalDistExact * 0.25));
    range = Math.min(120, Math.max(100, Math.round((lookaheadM / STUD_TO_M) / 10) * 10));
    curvePreview = 0;
    needSpeed = false;
    needSteering = false;
    needSlip = false;
    needTrackPos = false;
    hiddenLayers = [];
    hiddenLabel = "None (Direct)";
    complexity = 0;

    reasons.push(`ไม่มีโค้งเลย (0 โค้ง) → ปิด Curve Preview = 0 และปิด Extra Senses ทั้งหมดเพื่อตัด Weight ขยะ`);
    reasons.push(`ใช้ Distance Rays ต่ำสุด (${rays} เส้น หรือค่าต่ำสุดที่เกมยอม), FOV แคบ ${fov}°, Range ${fmtRangeStuds(range)} แค่พอเช็กผนังซ้าย-ขวา`);
    reasons.push(`สมอง Direct (~8w) จะล็อกพวงมาลัยตรงและเหยียบ GAS เต็มหลอดได้ในไม่กี่ Gen`);
  } else if (isPureStraight && platformCount > 0) {
    // CASE B: Pure Straight on No-Wall Platform
    archetype = { id: "plat_drag", label: "🧱 Straight Platform", badgeClass: "badge amber" };
    rays = 5;
    fov = 80;
    const lookaheadM = Math.min(60.0, Math.max(42.0, totalDistExact * 0.30));
    range = Math.min(150, Math.max(100, Math.round((lookaheadM / STUD_TO_M) / 10) * 10));
    curvePreview = 0;
    needSpeed = false;
    needSteering = false;
    needSlip = hasIce;
    needTrackPos = true;
    complexity = hasIce ? 3 : 1;
    hiddenLayers = hasIce ? [4] : [];
    hiddenLabel = hasIce ? "1 layer (4)" : "None (Direct)";

    reasons.push(`ทางตรงไร้กำแพง (Platform) → เปิด Track position = ON (ระยะห่างเส้นกลาง + มุมรถเทียบถนน) เพื่อเกาะกลางแผ่นไม่ให้ตกเหว`);
    reasons.push(`ปิด Curve = 0 และใช้ ${rays} Rays / FOV ${fov}° พร้อมเปิด Penalty "Stay on the road" ช่วยประคอง`);
  } else {
    // CASE C: Tracks with Corners / Loops (Release 3.4.1: Extreme Multi-Hazard & Boost-into-Corner ready!)
    needSpeed = needBraking || hasBoostIntoCorner || loopCount > 0 || hairpinCount > 0 || platCornerCount > 0 || hasJumpIntoCorner || hasMultiSpeedCorners || (sbendCount > 0 && phys.maxV > 45);
    needSlip = hasIceCorner || hasDirtCorner || (hasIce && (totalCorners > 0 || platformCount > 0)) || (hasSand && totalCorners > 0 && (hasIce || hasDirt || hasBoostIntoCorner));
    // Steering: only when alternating turns, hairpins, platform corners, or multi-speed cornering (keep OFF on 1-dir uniform Ice oval like Frost Rink!)
    needSteering = (hasBothDirs && (totalCorners >= 3 || sbendCount > 0 || needBraking || platCornerCount > 0 || hasIceCorner || hasDirtCorner))
      || hairpinCount > 0
      || platCornerCount > 0
      || hasMultiSpeedCorners
      || hasBoostIntoCorner;
    if (totalCorners <= 1 && hairpinCount === 0 && platCornerCount === 0 && sbendCount === 0 && !hasBoostIntoCorner) {
      needSteering = false;
    }
    // Track position (2 in = Distance to center line + Angle to road) for Virgil single-track:
    // Enable where wall rays alone are insufficient (platforms, jumps, hairpins, boost-into-corner, or multi-surface low-grip)
    needTrackPos = (platformCount > 0)
      || hasJumpIntoCorner
      || hasBoostIntoCorner
      || (jumpCount > 0 && totalCorners > 0)
      || hairpinCount > 0
      || (hasIceCorner && hasBothDirs)
      || (hasDirtCorner && hasBothDirs && needBraking)
      || (surfaceTransitions >= 2 && (hasIce || hasDirt || hasSand) && totalCorners >= 2);

    // Archetype classification
    if (platformCount > 0) archetype = { id: "platform", label: "🧱 No-Wall Platform", badgeClass: "badge red" };
    else if (hasIceCorner || hasDirtCorner) archetype = { id: "drift", label: "❄️ Low-Grip Drift", badgeClass: "badge" };
    else if (loopCount > 0 || hasJumpIntoCorner) archetype = { id: "stunt", label: "🎢 Stunt / Combo", badgeClass: "badge amber" };
    else if (hasHardBraking || (hasBothDirs && needBraking)) archetype = { id: "tech", label: "🛑 Technical Braking", badgeClass: "badge red" };
    else if (hasBothDirs) archetype = { id: "alt", label: "🔀 Alternating Flow", badgeClass: "badge amber" };
    else if (needBraking) archetype = { id: "tight", label: "↩️ Tight Cornering", badgeClass: "badge amber" };
    else if (hasMultiSpeedCorners) archetype = { id: "ms_flow", label: "🏎️ Multi-Speed Flow", badgeClass: "badge green" };
    else archetype = { id: "flow", label: "🏎️ Full-Throttle Flow", badgeClass: "badge green" };

    // Curve Preview driven by braking distance, Boost-into-Corner & alternating corners
    if (hasBoostIntoCorner) {
      curvePreview = 3;
    } else if (phys.maxBrakeDist >= 55 || hasJumpIntoCorner) {
      curvePreview = (hasBothDirs || hairpinCount > 0 || hasIceCorner) ? 3 : 2;
    } else if (needBraking || hairpinCount > 0 || platCornerCount > 0 || (hasBothDirs && totalCorners >= 4)) {
      curvePreview = (hasBothDirs || hairpinCount > 0 || phys.maxBrakeDist >= 36) ? 2 : 1;
    } else if (totalCorners >= 1) {
      curvePreview = 1;
    } else {
      curvePreview = 0;
    }

    // Rays driven by genuine angular resolution needs (9 Rays only on dense tight L+R braking/hairpin/ice-tech; avoid bloat on 2-corner tracks)
    if (hairpinCount > 0 || (hasIceCorner && hasBothDirs) || (minRadius <= 20 && hasBothDirs && (needBraking || totalCorners >= 3))) {
      rays = 9;
    } else if (hasBothDirs || hasIceCorner || hasDirtCorner || minRadius <= 20 || platformCount > 0 || loopCount > 0 || hasMultiSpeedCorners) {
      rays = 7;
    } else {
      rays = 5;
    }

    // FOV driven by sharpest turn angle, high-speed 90° apex visibility (even on Asphalt!), and low-grip drift angle
    const hasFastCornerApex = (minRadius <= 60 && (phys.maxV >= 50.0 || phys.maxLatRatio >= 0.60));
    if (hairpinCount > 0 || hasIceCorner) fov = 130;
    else if (minRadius <= 20 || platCornerCount > 0 || hasDirtCorner) fov = 120;
    else if (hasBothDirs || hasFastCornerApex) fov = 115;
    else if (totalCorners > 0) fov = 100;
    else fov = 80;

    // Range driven by real physical lookahead in METERS, converted to in-game studs (1 m = 2.4 studs; 100/200/300 = 42/83/125m):
    // Needs ~1.07s of high-speed line planning, or braking distance + 0.75s pre-brake buffer
    let lookaheadM = Math.max(phys.maxV * 1.07, phys.maxV * 0.75 + phys.maxBrakeDist * 1.15);
    if (hasIce) {
      lookaheadM = Math.max(lookaheadM, phys.maxV * 1.15 + phys.maxBrakeDist * 1.10);
    }
    if (totalDistExact < 180 && !hasIce && !hasBoostIntoCorner) {
      lookaheadM = Math.min(lookaheadM, Math.max(42.0, totalDistExact * 0.60));
    }
    const rawRangeStuds = lookaheadM / STUD_TO_M;
    range = hasBoostIntoCorner ? 300 : Math.min(300, Math.max(100, Math.round(rawRangeStuds / 10) * 10));

    // Complexity score -> Hidden Layers
    if (needBraking) complexity += 2;
    if (hasHardBraking) complexity += 1;
    if (hasBothDirs) complexity += 2;
    if (totalCorners >= 4 && hasBothDirs) complexity += 2;
    if (hairpinCount > 0) complexity += 3;
    if (minRadius <= 20) complexity += 2;
    if (sbendCount > 0) complexity += 2;
    if (hasIceCorner) complexity += 3;
    else if (hasIce) complexity += 1;
    if (hasDirtCorner) complexity += 2;
    if (hasMultiSpeedCorners) complexity += 2;
    if (hasHighSpeedSlip && hasMultiSpeedCorners) complexity += 1;
    if (loopCount > 0) complexity += 2;
    if (platformCount > 0) complexity += 2;
    if (platCornerCount > 0) complexity += 2;
    if (hasJumpIntoCorner) complexity += 2;
    if (hasBoostIntoCorner) complexity += 3;
    if (surfaceTransitions >= 2 && (hasIce || hasDirt || hasSand)) complexity += 2;
    else if (surfaceTransitions >= 3) complexity += 1;

    // Release 1.2 Virgil Sweet-Spot + Anti-Bottleneck Floor:
    // Never crush >= 9 inputs into only 4 neurons (causes severe underfitting bottleneck on multi-speed corners!)
    const activeInputsC = rays + (needSpeed ? 1 : 0) + (needSteering ? 1 : 0) + (needSlip ? 1 : 0) + (needTrackPos ? 2 : 0) + curvePreview;
    let bottleneckBumped = false;
    if (complexity <= 1 && !needSpeed && !needSlip && !needSteering) {
      hiddenLayers = []; hiddenLabel = "None (Direct)";
    } else if (complexity <= 4) {
      hiddenLayers = [4]; hiddenLabel = "1 layer (4)";
    } else if (complexity <= 7) {
      hiddenLayers = [6]; hiddenLabel = "1 layer (6)";
    } else if (complexity <= 11) {
      hiddenLayers = [8]; hiddenLabel = "1 layer (8)";
    } else if (complexity <= 15) {
      hiddenLayers = [10]; hiddenLabel = "1 layer (10)";
    } else if (complexity <= 19) {
      hiddenLayers = [12]; hiddenLabel = "1 layer (12)";
    } else {
      hiddenLayers = [12, 8]; hiddenLabel = "2 layers (12 → 8)";
    }
    if (hiddenLayers.length === 1) {
      const minSafeH = activeInputsC >= 13 ? 8 : (activeInputsC >= 9 ? 6 : 4);
      if (hiddenLayers[0] < minSafeH) {
        hiddenLayers = [minSafeH];
        hiddenLabel = `1 layer (${minSafeH})`;
        bottleneckBumped = true;
      }
    }

    // Build transparent per-parameter explanations
    if (needBraking) {
      const maxCapNote = rawRangeStuds > 305 ? " (ชนเพดาน Ray → ใช้ Curve Preview ช่วยมองไกลกว่า 125m)" : "";
      reasons.push(`ฟิสิกส์พบ ${phys.brakeZones} จุดเบรก (ลดความเร็วสูงสุด -${phys.maxBrakeDrop} m/s, ระยะเบรก ~${phys.maxBrakeDist}m) → เปิด Speed = ON, Range ${fmtRangeStuds(range)}${maxCapNote}, Curve = ${curvePreview}`);
    } else if (hasMultiSpeedCorners) {
      reasons.push(`กดคันเร่งมิดได้ (0 จุดเบรก) แต่ความเร็วเข้าโค้งแต่ละจุดต่างกันถึง ~${phys.cornerSpeedSpreadKmh} km/h → เปิด Speed = ON เพื่อแยกน้ำหนักพวงมาลัยระหว่างโค้งช้ากับโค้งเร็ว`);
    } else if (loopCount > 0) {
      reasons.push(`มีทางม้วนตีลังกา (Loop) → เปิด Speed = ON เพื่อคุมความเร็วเข้าลูปไม่ให้ร่วง`);
    } else {
      reasons.push(`ฟิสิกส์ยืนยันว่ากดคันเร่งมิดได้ทุกโค้งและเข้าโค้งที่ความเร็วใกล้เคียงกัน → ปิด Speed = OFF เพื่อประหยัด Weight`);
    }

    if (needSlip && !needSteering) {
      reasons.push(`มีโค้งพื้นลื่น (Ice/Dirt) แต่เลี้ยวทิศทางเดียว → เปิด Slip = ON และปิด Steering = OFF (เหมือนสูตร Frost Rink)`);
    } else if (needSlip && needSteering) {
      reasons.push(`มีทั้งโค้งพื้นลื่น (Ice/Dirt) และโค้งสลับซ้าย-ขวา/หลายความเร็ว → เปิดทั้ง Slip และ Steering พร้อมถ่าง FOV ${fov}° เผื่อมุมสไลด์`);
    } else if (needSteering && hasMultiSpeedCorners && !hasBothDirs && hairpinCount === 0) {
      reasons.push(`พื้นทางเรียบไม่สไลด์ → ปิด Slip = OFF (ตัด Weight สูญเปล่า) แต่เปิด Steering = ON + ใช้ ${rays} Rays / FOV ${fov}° เพื่อคุมมุมเลี้ยวให้คมในโค้งต่างความเร็ว`);
    } else if (needSteering) {
      reasons.push(`มีโค้งสลับซ้าย-ขวาหรือหักศอกต่อเนื่องบนพื้นไม่สไลด์ → ปิด Slip = OFF และเปิด Steering = ON + ใช้ ${rays} Rays / FOV ${fov}°`);
    } else {
      reasons.push(`เลี้ยวทิศทางเดียวบนพื้นไม่สไลด์ → ปิด Steering & Slip, ใช้ ${rays} Rays / FOV ${fov}° โฟกัสเส้น Apex ข้างหน้า`);
    }

    if (needTrackPos) {
      const posWhy = [];
      if (platformCount > 0) posWhy.push("แพลตฟอร์มไร้กำแพง");
      if (hasIceCorner || hasDirtCorner) posWhy.push("กู้ทรง/คุมมุมดริฟต์บนพื้นลื่น");
      if (hasJumpIntoCorner || jumpCount > 0) posWhy.push("จัดหน้ารถให้ตรงแนวถนนก่อน/หลังโดด");
      if (hairpinCount > 0) posWhy.push("กลับลำโค้งหักศอก 180°");
      if (posWhy.length === 0) posWhy.push("รอยต่อหลายพื้นผิว");
      reasons.push(`เปิด Track position = ON (ระยะห่างเส้นกลาง + มุมรถเทียบถนน • 2 in) สำหรับ${posWhy.slice(0, 2).join(" & ")}`);
    }

    if (hiddenLayers.length === 0) {
      reasons.push(`ความซับซ้อนต่ำ (${complexity}) → ใช้ None (Direct) เพื่อลดจำนวน Weights ให้เล็กสุดและเข้า WR ไวสุด`);
    } else if (bottleneckBumped) {
      reasons.push(`มี Input ${activeInputsC} เส้น → ดันขั้นต่ำเป็น ${hiddenLabel} (กันคอขวดนิวรอนหากบีบเหลือ 4 โหนด) เพื่อให้แยกจังหวะโค้งและทำไลน์ Non-linear ได้คม`);
    } else {
      reasons.push(`ความซับซ้อนระดับ ${complexity} → แนะนำ ${hiddenLabel} เพื่อให้ทำไลน์ Non-linear (เปิดกว้าง→ตัดใน→คลายออก) ได้เนียนโดยไม่ชนเพดานสมการเส้นตรง`);
    }
  }

  const numInputs = rays + (needSpeed ? 1 : 0) + (needSteering ? 1 : 0) + (needSlip ? 1 : 0) + (needTrackPos ? 2 : 0) + curvePreview;
  let estWeights = 0;
  let prevNodes = numInputs;
  for (const h of hiddenLayers) {
    estWeights += (prevNodes + 1) * h;
    prevNodes = h;
  }
  estWeights += (prevNodes + 1) * 2;

  const minPopComfort = minComfortablePopForWeights(estWeights, "Virgil");
  const estGold = phys.estTime;
  const estWr = calcDefaultWrTarget(estGold);

  // =======================================================================
  // 5. TRACK-ADAPTIVE TUNING MODIFIERS (PHASE 1, 2, 3 & MINI SHOCK)
  // =======================================================================
  const isHeavyBraking = hasHardBraking || (phys.brakeZones >= 2 && phys.maxBrakeDrop >= 10);
  const isExtremeHazard = hasBoostIntoCorner || (hasIceCorner && isHeavyBraking) || (isSlip && surfaceTransitions >= 3);
  const needSmoothP12 = (isPureStraight && (hasBoost || hasIce)) || hasIce || roughCount > 0 || jumpCount > 0 || isExtremeHazard;
  const needSmoothP3 = (hasIceCorner && iceRatio >= 0.30);

  const tuneMods = {
    archetypeId: archetype.id,
    archetypeLabel: archetype.label,
    isPureStraight,
    isSlip, hasIce, hasDirt, hasBoost, hasSand,
    hasRubber: surfDist.rubber > 0,
    hasLoop: loopCount > 0,
    hasPlatform: platformCount > 0,
    hasJump: jumpCount > 0,
    hasRough: roughCount > 0,
    needBraking,
    isHeavyBraking,
    isExtremeHazard,
    p1EndGen: isPureStraight ? 10 : (estWeights <= 24 ? 20 : (estWeights <= 150 ? 25 : 30)),

    // Rewards per phase (Release 3.4.1: Extreme Multi-Hazard tracks use P1 Survival Mode: Speed=0, Finish=5.0, Wall=2.0)
    progressP1: (isHeavyBraking || hasIceCorner || platformCount > 0 || isExtremeHazard) ? 1.5 : 1.0,
    progressP2: isPureStraight ? 0.0 : 0.5,
    finishP1: isExtremeHazard ? 5.0 : ((isHeavyBraking || hasIceCorner || platformCount > 0) ? 4.0 : 3.0),
    finishP2: 2.5,
    finishP3: 2.0,
    speedP1: isExtremeHazard ? (loopCount > 0 ? 1.0 : 0.0) : ((loopCount > 0 || (isPureStraight && !hasIce)) ? 2.0 : ((isHeavyBraking || hasIceCorner) ? 1.0 : 1.5)),
    speedP2: loopCount > 0 ? 0.5 : ((isPureStraight || isHeavyBraking || hasIceCorner || isExtremeHazard) ? 0.0 : 0.5),

    // Penalties per phase (v27 + r3.3: Stay on the road = strip lap-time penalty; Wall=2.0 in P1 for Extreme Hazard)
    wallP1: isExtremeHazard ? 2.0 : ((hasIceCorner || isHeavyBraking) ? 1.5 : 1.0),
    wallP2: (hasIceCorner || hasDirtCorner || isHeavyBraking || isExtremeHazard) ? 1.0 : 0.5,
    wallP3: (hasIceCorner || hasDirtCorner) ? 1.0 : 0.5,
    smoothP1: isExtremeHazard ? 1.0 : (needSmoothP12 ? 0.5 : 0.0),
    smoothP2: needSmoothP12 ? 0.5 : 0.0,
    smoothP3: needSmoothP3 ? 0.5 : 0.0,
    centerP1: (isPureStraight && !platformCount) ? 0.5 : 0.0,
    roadP1: platformCount > 0 ? 2.0 : (!isPureStraight ? 0.5 : 0.0),
    roadP2: platformCount > 0 ? 1.0 : ((hasIceCorner || hasDirtCorner || isHeavyBraking) ? 0.5 : 0.0),
    roadP3: platformCount > 0 ? 0.5 : 0.0
  };

  const extraList = [
    needSpeed ? "Speed ON" : null,
    needSteering ? "Steering ON" : null,
    needSlip ? "Slip ON" : null,
    needTrackPos ? "Track pos ON" : null
  ].filter(Boolean);

  const sensesText = `${extraList.length ? extraList.join(", ") : "ปิดหมดทุกตัว (OFF)"} • Curve preview = ${curvePreview}`;

  return {
    valid: true,
    totalPlaced,
    connectedCount: steps.length,
    disconnectedCount: totalPlaced - steps.length,
    isCircuit,
    hitFinish,
    trackState,
    mode: modeLabel,
    archetype,
    phys,
    totalDistExact,
    distStr: fmtGameDist(totalDistExact),
    steps,
    surfDist,
    hazards,
    reasons,
    brain: {
      rays, fov, range,
      needSpeed, needSteering, needSlip, needTrackPos,
      curvePreview, hiddenLayers, hiddenLabel,
      numInputs, estWeights, minPopComfort, complexity, sensesText
    },
    estGold,
    estWr,
    tuneMods,
    geo: {
      leftTurns, rightTurns, hasBothDirs, totalCorners,
      tightCount, cornerCount, sweeperCount, hairpinCount, sbendCount,
      jumpCount, roughCount, slopeCount, loopCount, platformCount, platCornerCount,
      surfaceTransitions, minRadius, hasBoostIntoCorner, hasJumpIntoCorner,
      hasIce, hasDirt, hasBoost, hasSand, hasIceCorner, hasDirtCorner,
      isPureStraight, needBraking, hasHardBraking, hasHighSpeedSlip, hasMultiSpeedCorners
    }
  };
}

