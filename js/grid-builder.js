// =========================================================================
// js/grid-builder.js — 16×16 Grid Builder SVG, Interaction & Saved Tracks
// Dante & Virgil AI Tuning Console (Release 3.6.5)
// =========================================================================

function getPieceAt(cx, cy, ignoreId = null) {
  for (let i = placedPieces.length - 1; i >= 0; i--) {
    const it = placedPieces[i];
    if (it.id === ignoreId) continue;
    const { w, h } = transformPiece(it.t, it.x, it.y, it.r);
    if (cx >= it.x && cx < it.x + w && cy >= it.y && cy < it.y + h) return it;
  }
  return null;
}

function canPlace(ptype, gx, gy, rot, ignoreId = null) {
  const { w, h } = transformPiece(ptype, gx, gy, rot);
  if (gx < 0 || gy < 0 || gx + w > GRID_COLS || gy + h > GRID_ROWS) return false;
  for (let dx = 0; dx < w; dx++) {
    for (let dy = 0; dy < h; dy++) {
      if (getPieceAt(gx + dx, gy + dy, ignoreId)) return false;
    }
  }
  return true;
}

function getSvgTransform(ptype, gx, gy, rot) {
  const p = PIECES[ptype];
  const W = p.w * CELL;
  const H = p.h * CELL;
  const px = gx * CELL;
  const py = gy * CELL;
  if (rot === 0) return `translate(${px},${py})`;
  if (rot === 1) return `translate(${px + H},${py}) rotate(90)`;
  if (rot === 2) return `translate(${px + W},${py + H}) rotate(180)`;
  return `translate(${px},${py + W}) rotate(270)`;
}

function buildPieceSvgInner(ptype, surfId, isGhost) {
  const p = PIECES[ptype];
  const surf = SURFACES[surfId] || SURFACES.asphalt;
  const S = CELL;
  const rw = S * 0.60;
  const wallW = S * 0.72;
  const fill = surf.color;
  const wallCol = p.wall ? "#E2E8F0" : "#38BDF8";
  const op = isGhost ? 0.65 : 1;

  const drawStraightRoad = (hCells, extraMarkup = "") => {
    const H = hCells * S;
    const xWall = (S - wallW) / 2;
    const xRoad = (S - rw) / 2;
    const dashWall = p.wall ? "" : `stroke-dasharray="4,3"`;
    return `
      <g opacity="${op}">
        ${p.wall ? `<rect x="${xWall}" y="0" width="${wallW}" height="${H}" fill="#0F172A" stroke="${wallCol}" stroke-width="2" />`
                 : `<rect x="${xRoad}" y="0" width="${rw}" height="${H}" fill="${fill}" stroke="#38BDF8" stroke-width="2" ${dashWall} />`}
        <rect x="${xRoad}" y="0" width="${rw}" height="${H}" fill="${fill}" />
        <line x1="${S/2}" y1="3" x2="${S/2}" y2="${H-3}" stroke="${surf.stroke}" stroke-width="1.4" stroke-dasharray="4,4" opacity="0.65" />
        ${surfId === "boost" ? `<path d="M ${S*0.35} ${H*0.64} L ${S*0.5} ${H*0.44} L ${S*0.65} ${H*0.64}" fill="none" stroke="#BBF7D0" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` : ""}
        ${extraMarkup}
      </g>
    `;
  };

  if (ptype === "start") {
    return drawStraightRoad(1, `
      <rect x="${S*0.2}" y="${S*0.54}" width="${S*0.6}" height="4" fill="#FACC15" />
      <path d="M ${S*0.32} ${S*0.36} L ${S*0.5} ${S*0.16} L ${S*0.68} ${S*0.36}" fill="none" stroke="#FACC15" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    `);
  }

  if (ptype === "finish") {
    // Checkered finish strip + gantry bar across the middle of the 1x1 straight
    const sq = 4;
    let checks = "";
    for (let i = 0; i < 6; i++) {
      const cx = S * 0.2 + i * sq;
      checks += `<rect x="${cx}" y="${S*0.5 - sq}" width="${sq}" height="${sq}" fill="${i % 2 === 0 ? "#F8FAFC" : "#0F172A"}" />`;
      checks += `<rect x="${cx}" y="${S*0.5}" width="${sq}" height="${sq}" fill="${i % 2 === 0 ? "#0F172A" : "#F8FAFC"}" />`;
    }
    return drawStraightRoad(1, `
      ${checks}
      <line x1="${S*0.10}" y1="${S*0.5}" x2="${S*0.90}" y2="${S*0.5}" stroke="#38BDF8" stroke-width="2" opacity="0.9" />
      <circle cx="${S*0.12}" cy="${S*0.5}" r="2.2" fill="#F8FAFC" />
      <circle cx="${S*0.88}" cy="${S*0.5}" r="2.2" fill="#F8FAFC" />
    `);
  }

  if (ptype === "straight") return drawStraightRoad(1);
  if (ptype === "plat_str") return drawStraightRoad(1, `<text x="${S/2}" y="${S*0.56}" fill="#7DD3FC" font-size="7.5" font-weight="800" text-anchor="middle">PLAT</text>`);
  if (ptype === "bump") return drawStraightRoad(1, `<line x1="${S*0.22}" y1="${S*0.5}" x2="${S*0.78}" y2="${S*0.5}" stroke="#FDE047" stroke-width="3.2" stroke-linecap="round"/>`);
  if (ptype === "whoops") {
    return drawStraightRoad(1, `
      <line x1="${S*0.24}" y1="${S*0.25}" x2="${S*0.76}" y2="${S*0.25}" stroke="#FDBA74" stroke-width="2"/>
      <line x1="${S*0.24}" y1="${S*0.5}" x2="${S*0.76}" y2="${S*0.5}" stroke="#FDBA74" stroke-width="2"/>
      <line x1="${S*0.24}" y1="${S*0.75}" x2="${S*0.76}" y2="${S*0.75}" stroke="#FDBA74" stroke-width="2"/>
    `);
  }
  if (ptype === "jump") {
    return drawStraightRoad(1, `
      <polygon points="${S*0.26},${S*0.76} ${S*0.74},${S*0.76} ${S*0.5},${S*0.20}" fill="#F59E0B" opacity="0.88"/>
      <text x="${S/2}" y="${S*0.92}" fill="#FEF3C7" font-size="6.8" font-weight="800" text-anchor="middle">JUMP</text>
    `);
  }
  if (ptype === "big_jump") {
    return drawStraightRoad(2, `
      <polygon points="${S*0.25},${S*1.65} ${S*0.75},${S*1.65} ${S*0.5},${S*0.32}" fill="#F59E0B" opacity="0.88"/>
      <text x="${S/2}" y="${S*1.88}" fill="#FEF3C7" font-size="6.8" font-weight="800" text-anchor="middle">BIG JUMP</text>
    `);
  }
  if (ptype === "hill") {
    return drawStraightRoad(2, `
      <path d="M ${S*0.32} ${S*1.32} L ${S*0.5} ${S*0.68} L ${S*0.68} ${S*1.32}" fill="none" stroke="#93C5FD" stroke-width="2.4"/>
      <text x="${S/2}" y="${S*1.72}" fill="#E0F2FE" font-size="7.5" font-weight="800" text-anchor="middle">HILL</text>
    `);
  }
  if (ptype === "mountain") {
    return drawStraightRoad(3, `
      <path d="M ${S*0.28} ${S*1.8} L ${S*0.5} ${S*0.8} L ${S*0.72} ${S*1.8}" fill="none" stroke="#93C5FD" stroke-width="2.6"/>
      <text x="${S/2}" y="${S*2.48}" fill="#E0F2FE" font-size="7.5" font-weight="800" text-anchor="middle">MTN</text>
    `);
  }
  if (ptype === "rollers") {
    return drawStraightRoad(2, `
      <line x1="${S*0.22}" y1="${S*0.45}" x2="${S*0.78}" y2="${S*0.45}" stroke="#FDE047" stroke-width="2.8"/>
      <line x1="${S*0.22}" y1="${S*1.0}" x2="${S*0.78}" y2="${S*1.0}" stroke="#FDE047" stroke-width="2.8"/>
      <line x1="${S*0.22}" y1="${S*1.55}" x2="${S*0.78}" y2="${S*1.55}" stroke="#FDE047" stroke-width="2.8"/>
    `);
  }
  if (ptype === "plateau") {
    return drawStraightRoad(4, `
      <rect x="${S*0.24}" y="${S*0.8}" width="${S*0.52}" height="${S*2.4}" fill="rgba(255,255,255,0.12)" stroke="#93C5FD" stroke-width="1.5"/>
      <text x="${S/2}" y="${S*2.08}" fill="#E0F2FE" font-size="7" font-weight="800" text-anchor="middle">BRIDGE</text>
    `);
  }

  if (ptype === "tight") {
    const pathD = `M ${S/2} ${S} A ${S/2} ${S/2} 0 0 1 ${S} ${S/2}`;
    return `<g opacity="${op}"><path d="${pathD}" fill="none" stroke="${wallCol}" stroke-width="${wallW}" /><path d="${pathD}" fill="none" stroke="${fill}" stroke-width="${rw}" /><path d="${pathD}" fill="none" stroke="${surf.stroke}" stroke-width="1.4" stroke-dasharray="4,4" opacity="0.7" /></g>`;
  }
  if (ptype === "plat_crn") {
    const m = (S - rw) / 2;
    return `<g opacity="${op}"><path d="M ${m} ${S} L ${m} ${m} L ${S} ${m} L ${S} ${S-m} L ${S-m} ${S-m} L ${S-m} ${S} Z" fill="${fill}" stroke="#38BDF8" stroke-width="2" stroke-dasharray="4,3"/><path d="M ${S/2} ${S} L ${S/2} ${S/2} L ${S} ${S/2}" fill="none" stroke="${surf.stroke}" stroke-width="1.4" stroke-dasharray="4,4" opacity="0.7"/></g>`;
  }
  if (ptype === "corner") {
    const pathD = `M ${S*0.5} ${S*2} A ${S*1.5} ${S*1.5} 0 0 1 ${S*2} ${S*0.5}`;
    return `<g opacity="${op}"><path d="${pathD}" fill="none" stroke="${wallCol}" stroke-width="${wallW}" /><path d="${pathD}" fill="none" stroke="${fill}" stroke-width="${rw}" /><path d="${pathD}" fill="none" stroke="${surf.stroke}" stroke-width="1.5" stroke-dasharray="5,5" opacity="0.7" /></g>`;
  }
  if (ptype === "sweeper") {
    const pathD = `M ${S*0.5} ${S*3} A ${S*2.5} ${S*2.5} 0 0 1 ${S*3} ${S*0.5}`;
    return `<g opacity="${op}"><path d="${pathD}" fill="none" stroke="${wallCol}" stroke-width="${wallW}" /><path d="${pathD}" fill="none" stroke="${fill}" stroke-width="${rw}" /><path d="${pathD}" fill="none" stroke="${surf.stroke}" stroke-width="1.6" stroke-dasharray="6,5" opacity="0.7" /></g>`;
  }
  if (ptype === "hairpin") {
    const pathD = `M ${S*0.5} ${S} L ${S*0.5} ${S*0.55} A ${S*0.5} ${S*0.42} 0 0 1 ${S*1.5} ${S*0.55} L ${S*1.5} ${S}`;
    return `<g opacity="${op}"><path d="${pathD}" fill="none" stroke="${wallCol}" stroke-width="${wallW}" /><path d="${pathD}" fill="none" stroke="${fill}" stroke-width="${rw}" /><path d="${pathD}" fill="none" stroke="${surf.stroke}" stroke-width="1.4" stroke-dasharray="4,4" opacity="0.75" /></g>`;
  }
  if (ptype === "sbend_r") {
    const pathD = `M ${S*0.5} ${S*2} C ${S*0.5} ${S*0.9}, ${S*1.5} ${S*1.1}, ${S*1.5} 0`;
    return `<g opacity="${op}"><path d="${pathD}" fill="none" stroke="${wallCol}" stroke-width="${wallW}" /><path d="${pathD}" fill="none" stroke="${fill}" stroke-width="${rw}" /><path d="${pathD}" fill="none" stroke="${surf.stroke}" stroke-width="1.5" stroke-dasharray="5,5" opacity="0.75" /></g>`;
  }
  if (ptype === "sbend_l") {
    const pathD = `M ${S*1.5} ${S*2} C ${S*1.5} ${S*0.9}, ${S*0.5} ${S*1.1}, ${S*0.5} 0`;
    return `<g opacity="${op}"><path d="${pathD}" fill="none" stroke="${wallCol}" stroke-width="${wallW}" /><path d="${pathD}" fill="none" stroke="${fill}" stroke-width="${rw}" /><path d="${pathD}" fill="none" stroke="${surf.stroke}" stroke-width="1.5" stroke-dasharray="5,5" opacity="0.75" /></g>`;
  }
  if (ptype === "loop_r") {
    const pathD = `M 0 ${S*0.5} C ${S*0.9} ${S*0.5}, ${S*1.1} ${S*1.5}, ${S*2} ${S*1.5}`;
    return `<g opacity="${op}"><path d="${pathD}" fill="none" stroke="${wallCol}" stroke-width="${wallW}" /><path d="${pathD}" fill="none" stroke="${fill}" stroke-width="${rw}" /><ellipse cx="${S}" cy="${S}" rx="${S*0.42}" ry="${S*0.60}" fill="none" stroke="#38BDF8" stroke-width="4.5" opacity="0.9"/><ellipse cx="${S}" cy="${S}" rx="${S*0.42}" ry="${S*0.60}" fill="none" stroke="#0B1220" stroke-width="1.4" stroke-dasharray="4,3"/><text x="${S}" y="${S+3}" fill="#F8FAFC" font-size="7.8" font-weight="800" text-anchor="middle">LOOP R</text></g>`;
  }
  if (ptype === "loop_l") {
    const pathD = `M 0 ${S*1.5} C ${S*0.9} ${S*1.5}, ${S*1.1} ${S*0.5}, ${S*2} ${S*0.5}`;
    return `<g opacity="${op}"><path d="${pathD}" fill="none" stroke="${wallCol}" stroke-width="${wallW}" /><path d="${pathD}" fill="none" stroke="${fill}" stroke-width="${rw}" /><ellipse cx="${S}" cy="${S}" rx="${S*0.42}" ry="${S*0.60}" fill="none" stroke="#38BDF8" stroke-width="4.5" opacity="0.9"/><ellipse cx="${S}" cy="${S}" rx="${S*0.42}" ry="${S*0.60}" fill="none" stroke="#0B1220" stroke-width="1.4" stroke-dasharray="4,3"/><text x="${S}" y="${S+3}" fill="#F8FAFC" font-size="7.8" font-weight="800" text-anchor="middle">LOOP L</text></g>`;
  }
  return "";
}

function portEdgePoint(pt) {
  const S = CELL;
  const cx = pt.x * S + S / 2;
  const cy = pt.y * S + S / 2;
  if (pt.d === 0) return [cx, pt.y * S];
  if (pt.d === 1) return [(pt.x + 1) * S, cy];
  if (pt.d === 2) return [cx, (pt.y + 1) * S];
  return [pt.x * S, cy];
}


// =========================================================================
// 4. RENDER 16x16 GRID SVG & ANALYSIS REPORT
// =========================================================================
function renderBuilderUi() {
  const sGrid = document.getElementById("surfaceGrid");
  sGrid.innerHTML = Object.values(SURFACES).map(s => `
    <button type="button" class="surf-btn ${selectedSurface === s.id ? "active" : ""}" onclick="selectSurface('${s.id}')">
      <span class="surf-dot" style="background:${s.color};"></span>
      <span>${s.name}</span>
    </button>
  `).join("");
  document.getElementById("surfaceDesc").textContent = SURFACES[selectedSurface].desc;

  const pal = document.getElementById("piecePalette");
  pal.innerHTML = PIECE_CATEGORIES.map(cat => `
    <div class="palette-cat">${cat.title}</div>
    <div class="piece-grid">
      ${cat.ids.map(id => {
        const p = PIECES[id];
        return `
          <button type="button" class="piece-btn ${selectedPieceType === id && currentTool === "place" ? "active" : ""}" onclick="selectPiece('${id}')">
            <div>
              ${p.name}
              <span class="p-meta">${p.sizeLbl} • ${p.rangeLbl}</span>
            </div>
          </button>
        `;
      }).join("")}
    </div>
  `).join("");

  document.getElementById("rotBadge").textContent = `ทิศ: ${currentRot * 90}° (กด R)`;
  [0, 1, 2, 3].forEach(r => {
    document.getElementById("rot" + r).classList.toggle("active", currentRot === r);
  });
  ["Place", "Move", "Rotate", "Paint", "Erase"].forEach(t => {
    const el = document.getElementById("tool" + t);
    if (el) el.classList.toggle("active", currentTool === t.toLowerCase());
  });
  renderSelectionActionBar();
}

function renderGrid() {
  const svg = document.getElementById("trackSvg");
  const W = GRID_COLS * CELL;
  const H = GRID_ROWS * CELL;
  svg.setAttribute("width", W);
  svg.setAttribute("height", H);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

  const analysis = analyzeGridTrack();
  lastGridAnalysis = analysis;

  let out = "";
  out += `<rect x="0" y="0" width="${W}" height="${H}" fill="#08172E" />`;
  for (let x = 0; x <= GRID_COLS; x++) {
    out += `<line x1="${x*CELL}" y1="0" x2="${x*CELL}" y2="${H}" stroke="#1E3A5F" stroke-width="${x % 4 === 0 ? 1.2 : 0.65}" />`;
  }
  for (let y = 0; y <= GRID_ROWS; y++) {
    out += `<line x1="0" y1="${y*CELL}" x2="${W}" y2="${y*CELL}" stroke="#1E3A5F" stroke-width="${y % 4 === 0 ? 1.2 : 0.65}" />`;
  }

  if (placedPieces.length === 0) {
    out += `<text x="${W/2}" y="${H/2 - 8}" fill="#33527A" font-size="16" font-weight="800" text-anchor="middle" pointer-events="none">16 × 16 BLANK GRID (640m × 640m)</text>`;
    out += `<text x="${W/2}" y="${H/2 + 14}" fill="#274366" font-size="12" font-weight="600" text-anchor="middle" pointer-events="none">วางจุด Start ต่อถนน แล้วปิดด้วย Finish (Sprint) หรือวนชน Start (Circuit)</text>`;
  }

  const connectedStepMap = new Map();
  if (analysis.valid) {
    analysis.steps.forEach((st, idx) => connectedStepMap.set(st.piece.id, idx + 1));
  }

  svg.classList.toggle("move-mode", currentTool === "move");
  svg.classList.toggle("dragging", dragMode === "move" || dragMode === "marquee");

  const isMovingSelection = (dragMode === "move" && (dragDelta.dx !== 0 || dragDelta.dy !== 0));
  const marqueePreviewIds = (dragMode === "marquee" && dragMovedEnough && dragStartSvg && dragCurrSvg)
    ? getPieceIdsInMarquee(dragStartSvg, dragCurrSvg)
    : new Set();

  for (const it of placedPieces) {
    const tf = transformPiece(it.t, it.x, it.y, it.r);
    const svgTf = getSvgTransform(it.t, it.x, it.y, it.r);
    const isConn = connectedStepMap.has(it.id);
    const isSel = selectedPieceIds.has(it.id);
    const isMarqHit = marqueePreviewIds.has(it.id);
    const dimForDrag = isMovingSelection && isSel;
    out += `<g transform="${svgTf}" opacity="${dimForDrag ? "0.26" : "1"}">${buildPieceSvgInner(it.t, it.s, false)}</g>`;
    if ((isSel || isMarqHit) && !dimForDrag) {
      out += `<rect x="${it.x*CELL + 1.5}" y="${it.y*CELL + 1.5}" width="${tf.w*CELL - 3}" height="${tf.h*CELL - 3}" fill="rgba(56,189,248,0.16)" stroke="#38BDF8" stroke-width="2.4" rx="4" pointer-events="none"/>`;
    }

    if (isConn) {
      const stepNum = connectedStepMap.get(it.id);
      const bx = it.x * CELL + 10;
      const by = it.y * CELL + 11;
      const badgeStroke = it.t === "finish" ? "#10B981" : (it.t === "start" ? "#FACC15" : "#38BDF8");
      out += `<circle cx="${bx}" cy="${by}" r="7.5" fill="#0F172A" stroke="${badgeStroke}" stroke-width="1.3" opacity="0.92"/>`;
      out += `<text x="${bx}" y="${by + 2.8}" fill="#F8FAFC" font-size="8" font-weight="800" text-anchor="middle">${stepNum}</text>`;
    } else {
      out += `<rect x="${it.x*CELL + 2}" y="${it.y*CELL + 2}" width="${tf.w*CELL - 4}" height="${tf.h*CELL - 4}" fill="none" stroke="#EF4444" stroke-width="1.5" stroke-dasharray="4,3" opacity="0.7"/>`;
    }

    for (const pt of tf.ports) {
      const [px, py] = portEdgePoint(pt);
      const nx = pt.x + DIRS[pt.d].dx;
      const ny = pt.y + DIRS[pt.d].dy;
      const opp = (pt.d + 2) % 4;
      let linked = false;
      for (const other of placedPieces) {
        if (other.id === it.id) continue;
        const otf = transformPiece(other.t, other.x, other.y, other.r);
        if (otf.ports.some(op => op.x === nx && op.y === ny && op.d === opp)) {
          linked = true; break;
        }
      }
      out += `<circle cx="${px}" cy="${py}" r="3.2" fill="${linked ? "#10B981" : "#FACC15"}" stroke="#0B1220" stroke-width="1" />`;
    }
  }

  if (analysis.valid && analysis.steps.length > 1) {
    const pts = [];
    for (const st of analysis.steps) {
      if (st.piece.t === "finish") {
        const [ex, ey] = portEdgePoint(st.entryPort);
        pts.push(`${ex},${ey}`);
        pts.push(`${st.piece.x * CELL + CELL/2},${st.piece.y * CELL + CELL/2}`);
      } else {
        const [ex, ey] = portEdgePoint(st.exitPort);
        pts.push(`${ex},${ey}`);
      }
    }
    if (analysis.isCircuit) {
      const [sx, sy] = portEdgePoint(analysis.steps[0].entryPort);
      pts.unshift(`${sx},${sy}`);
    }
    out += `<polyline points="${pts.join(" ")}" fill="none" stroke="#F8FAFC" stroke-width="1.3" stroke-dasharray="3,4" opacity="0.45" pointer-events="none" />`;
  }

  if (hoverCell) {
    const { x, y } = hoverCell;
    if (currentTool === "place") {
      const ok = canPlace(selectedPieceType, x, y, currentRot);
      const tf = transformPiece(selectedPieceType, x, y, currentRot);
      const svgTf = getSvgTransform(selectedPieceType, x, y, currentRot);
      out += `<g transform="${svgTf}" pointer-events="none">${buildPieceSvgInner(selectedPieceType, selectedSurface, true)}</g>`;
      out += `<rect x="${x*CELL+1}" y="${y*CELL+1}" width="${tf.w*CELL-2}" height="${tf.h*CELL-2}" fill="${ok ? "rgba(56,189,248,0.12)" : "rgba(239,68,68,0.28)"}" stroke="${ok ? "#38BDF8" : "#EF4444"}" stroke-width="2" pointer-events="none"/>`;
    } else if (currentTool === "rotate") {
      const target = getPieceAt(x, y);
      if (target) {
        const tf = transformPiece(target.t, target.x, target.y, target.r);
        out += `<rect x="${target.x*CELL+1}" y="${target.y*CELL+1}" width="${tf.w*CELL-2}" height="${tf.h*CELL-2}" fill="rgba(245,158,11,0.24)" stroke="#F59E0B" stroke-width="2" pointer-events="none"/>`;
      }
    } else if (currentTool === "paint") {
      const target = getPieceAt(x, y);
      if (target) {
        const tf = transformPiece(target.t, target.x, target.y, target.r);
        out += `<rect x="${target.x*CELL+1}" y="${target.y*CELL+1}" width="${tf.w*CELL-2}" height="${tf.h*CELL-2}" fill="${SURFACES[selectedSurface].color}" opacity="0.35" stroke="#F8FAFC" stroke-width="2" pointer-events="none"/>`;
      }
    } else if (currentTool === "erase") {
      const target = getPieceAt(x, y);
      if (target) {
        const tf = transformPiece(target.t, target.x, target.y, target.r);
        out += `<rect x="${target.x*CELL+1}" y="${target.y*CELL+1}" width="${tf.w*CELL-2}" height="${tf.h*CELL-2}" fill="rgba(239,68,68,0.3)" stroke="#EF4444" stroke-width="2" pointer-events="none"/>`;
      }
    } else if (currentTool === "move" && !dragMode) {
      const target = getPieceAt(x, y);
      if (target && !selectedPieceIds.has(target.id)) {
        const tf = transformPiece(target.t, target.x, target.y, target.r);
        out += `<rect x="${target.x*CELL+1}" y="${target.y*CELL+1}" width="${tf.w*CELL-2}" height="${tf.h*CELL-2}" fill="rgba(56,189,248,0.12)" stroke="#7DD3FC" stroke-width="1.8" stroke-dasharray="4,3" pointer-events="none"/>`;
      }
    }
  }

  // Live ghost preview when dragging 1 or more selected pieces
  if (isMovingSelection) {
    const moveOk = canMoveSelection(selectedPieceIds, dragDelta.dx, dragDelta.dy);
    for (const it of placedPieces) {
      if (!selectedPieceIds.has(it.id)) continue;
      const nx = it.x + dragDelta.dx;
      const ny = it.y + dragDelta.dy;
      const tf = transformPiece(it.t, nx, ny, it.r);
      const svgTf = getSvgTransform(it.t, nx, ny, it.r);
      out += `<g transform="${svgTf}" pointer-events="none">${buildPieceSvgInner(it.t, it.s, true)}</g>`;
      out += `<rect x="${nx*CELL+1}" y="${ny*CELL+1}" width="${tf.w*CELL-2}" height="${tf.h*CELL-2}" fill="${moveOk ? "rgba(56,189,248,0.18)" : "rgba(239,68,68,0.32)"}" stroke="${moveOk ? "#38BDF8" : "#EF4444"}" stroke-width="2.2" pointer-events="none"/>`;
    }
  }

  // Live marquee selection rectangle
  if (dragMode === "marquee" && dragMovedEnough && dragStartSvg && dragCurrSvg) {
    const rx = Math.min(dragStartSvg.sx, dragCurrSvg.sx);
    const ry = Math.min(dragStartSvg.sy, dragCurrSvg.sy);
    const rw = Math.abs(dragCurrSvg.sx - dragStartSvg.sx);
    const rh = Math.abs(dragCurrSvg.sy - dragStartSvg.sy);
    out += `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="rgba(56,189,248,0.14)" stroke="#38BDF8" stroke-width="1.8" stroke-dasharray="5,4" pointer-events="none"/>`;
  }

  svg.innerHTML = out;
  renderSelectionActionBar();
  renderGridAnalysis(analysis);
}

function renderGridAnalysis(a) {
  const pieceCountBadge = document.getElementById("pieceCountBadge");
  if (pieceCountBadge) {
    pieceCountBadge.textContent = `${a.totalPlaced} / ${MAX_PIECES} pieces`;
    pieceCountBadge.className = a.totalPlaced >= MAX_PIECES ? "badge red" : (a.totalPlaced >= 100 ? "badge amber" : "badge neutral");
  }
  const archBadge = document.getElementById("gridArchBadge");
  const statusBadge = document.getElementById("gridStatusBadge");
  const weightBadge = document.getElementById("gridWeightBadge");
  const kpis = document.getElementById("gridKpis");
  const physStrip = document.getElementById("gridPhysicsStrip");
  const surfBar = document.getElementById("surfBar");
  const surfLegend = document.getElementById("surfLegend");
  const hazardList = document.getElementById("hazardList");
  const brainTable = document.getElementById("gridBrainTable");
  const brainNotes = document.getElementById("gridBrainNotes");
  const tuneModBox = document.getElementById("gridTuneModBox");

  if (!a.valid) {
    archBadge.textContent = "-";
    archBadge.className = "badge neutral";
    statusBadge.textContent = a.totalPlaced === 0 ? "กริดว่าง 16×16" : "ยังไม่มีจุด Start";
    statusBadge.className = "badge neutral";
    weightBadge.textContent = "Est. ~0w";
    kpis.innerHTML = `
      <div class="kpi-box"><span>โหมด</span><strong>-</strong></div>
      <div class="kpi-box"><span>ระยะทางเกม</span><strong>0 m</strong></div>
      <div class="kpi-box"><span>ชิ้นส่วน (Max 120)</span><strong>${a.totalPlaced} / ${MAX_PIECES}</strong><small>เชื่อม 0 ชิ้น</small></div>
      <div class="kpi-box"><span>Est. Gold</span><strong>-</strong></div>
    `;
    physStrip.innerHTML = `
      <div><span>Top Speed</span><strong>-</strong></div>
      <div><span>Min Corner</span><strong>-</strong></div>
      <div><span>จุดเบรก</span><strong>-</strong></div>
      <div><span>ระยะเบรกสูงสุด</span><strong>-</strong></div>
    `;
    surfBar.innerHTML = "";
    surfLegend.innerHTML = "";
    hazardList.innerHTML = `<li class="hazard-item info">${a.reason}</li>`;
    brainTable.innerHTML = "";
    brainNotes.textContent = "วางจุด Start แล้วต่อชิ้นส่วนบนกริด 16×16 เพื่อจำลองฟิสิกส์และคำนวณสเปกสมอง Virgil อัตโนมัติ";
    tuneModBox.textContent = "รอข้อมูลสนามจากกริด 16×16...";
    return;
  }

  archBadge.textContent = a.archetype.label;
  archBadge.className = a.archetype.badgeClass;

  if (a.trackState === "circuit") {
    statusBadge.textContent = a.disconnectedCount > 0
      ? `Circuit (หลุด ${a.disconnectedCount} ชิ้น)`
      : `Circuit • วนครบรอบ (${a.connectedCount} ชิ้น)`;
    statusBadge.className = a.disconnectedCount > 0 ? "badge amber" : "badge green";
  } else if (a.trackState === "sprint") {
    statusBadge.textContent = a.disconnectedCount > 0
      ? `Sprint • ถึงเส้นชัย (ส่วนเกิน ${a.disconnectedCount})`
      : `Sprint • ครบเส้นชัย (${a.connectedCount} ชิ้น)`;
    statusBadge.className = a.disconnectedCount > 0 ? "badge amber" : "badge green";
  } else {
    statusBadge.textContent = `ยังไม่ปิดปลาย (เชื่อม ${a.connectedCount}/${a.totalPlaced})`;
    statusBadge.className = "badge amber";
  }

  weightBadge.textContent = `Virgil ~${a.brain.estWeights}w (${a.brain.hiddenLabel})`;

  kpis.innerHTML = `
    <div class="kpi-box"><span>โหมดสนาม</span><strong>${a.mode}</strong></div>
    <div class="kpi-box"><span>ระยะทางเกม</span><strong>${a.distStr}</strong><small>จริง ${a.totalDistExact.toFixed(1)} m</small></div>
    <div class="kpi-box"><span>ชิ้นส่วน (Max 120)</span><strong>${a.totalPlaced} / ${MAX_PIECES}</strong><small>เชื่อม ${a.connectedCount} ชิ้น</small></div>
    <div class="kpi-box"><span>Est. Gold</span><strong>~${fmtTime(a.estGold)}</strong><small>จากโปรไฟล์ 1D</small></div>
  `;

  const p = a.phys;
  const latPct = Math.round((p.maxLatRatio || 0) * 100);
  const cell4Label = p.maxBrakeDist > 0 ? "ระยะเบรกสูงสุด" : "โหลดเข้าโค้ง / ต่างความเร็ว";
  const cell4Val = p.maxBrakeDist > 0
    ? `${p.maxBrakeDist} m`
    : `${latPct}%${p.cornerSpeedSpreadKmh >= 20 ? ` • Δ${p.cornerSpeedSpreadKmh} km/h` : ""}`;
  physStrip.innerHTML = `
    <div title="${p.maxV} m/s"><span>Top Speed</span><strong>${p.maxVKmh} km/h</strong></div>
    <div title="${p.minCornerV} m/s"><span>Min Corner</span><strong>${p.minCornerVKmh} km/h</strong></div>
    <div><span>จุดเบรกจริง</span><strong style="color:${p.brakeZones > 0 ? "var(--amber)" : "var(--green)"};">${p.brakeZones} จุด</strong></div>
    <div title="โหลดแรงเหวี่ยงสูงสุดในโค้ง / ผลต่างความเร็วเข้าโค้ง"><span>${cell4Label}</span><strong style="color:${latPct >= 65 && p.maxBrakeDist === 0 ? "var(--amber)" : "var(--accent)"};">${cell4Val}</strong></div>
  `;

  const barSegs = [];
  const legItems = [];
  Object.values(SURFACES).forEach(s => {
    const d = a.surfDist[s.id] || 0;
    if (d > 0) {
      const pct = (d / Math.max(1, a.totalDistExact)) * 100;
      barSegs.push(`<div style="width:${pct.toFixed(1)}%;background:${s.color};" title="${s.name}: ${d.toFixed(1)}m (${pct.toFixed(0)}%)"></div>`);
      legItems.push(`<span style="display:inline-flex;align-items:center;gap:4px;"><span class="surf-dot" style="background:${s.color};width:9px;height:9px;"></span>${s.name} ${pct.toFixed(0)}% (${Math.round(d)}m)</span>`);
    }
  });
  surfBar.innerHTML = barSegs.join("");
  surfLegend.innerHTML = legItems.join("");

  hazardList.innerHTML = a.hazards.map(h => `<li class="hazard-item ${h.sev}">${h.text}</li>`).join("");

  const b = a.brain;
  const raysDisplay = b.rays === 3 ? "3 เส้น (หรือต่ำสุดเกม)" : `${b.rays} เส้น`;
  brainTable.innerHTML = `
    <div class="brain-kv"><span>Distance Rays</span><strong class="hi">${raysDisplay}</strong></div>
    <div class="brain-kv"><span>Field of View</span><strong class="hi">${b.fov}°</strong></div>
    <div class="brain-kv" title="How far each ray can see, in studs (1 m = 2.4 studs • 100/200/300 = 42/83/125m)."><div class="brain-kv-label"><span>Range</span><span class="brain-kv-sub">~${studsToM(b.range)} m (${((b.range * STUD_TO_M) / 40).toFixed(1)} ช่องกริด)</span></div><strong class="hi">${b.range} studs</strong></div>
    <div class="brain-kv"><span>Curve Preview</span><strong class="${b.curvePreview === 0 ? "off" : "hi"}">${b.curvePreview}</strong></div>
    <div class="brain-kv" title="The car knows how fast it is going. (1 input)"><div class="brain-kv-label"><span>Speed Sense</span><span class="brain-kv-sub">รู้ความเร็วรถปัจจุบัน (1 in)</span></div><strong class="${b.needSpeed ? "on" : "off"}">${b.needSpeed ? "ON" : "OFF"}</strong></div>
    <div class="brain-kv" title="The car feels its current steering angle. (1 input)"><div class="brain-kv-label"><span>Steering Sense</span><span class="brain-kv-sub">รู้มุมพวงมาลัยปัจจุบัน (1 in)</span></div><strong class="${b.needSteering ? "on" : "off"}">${b.needSteering ? "ON" : "OFF"}</strong></div>
    <div class="brain-kv" title="The car feels how far it is sliding sideways. Helps it learn to drift. (1 input)"><div class="brain-kv-label"><span>Slip Sense</span><span class="brain-kv-sub">รู้ระยะสไลด์ข้าง/ช่วยดริฟต์ (1 in)</span></div><strong class="${b.needSlip ? "on" : "off"}">${b.needSlip ? "ON" : "OFF"}</strong></div>
    <div class="brain-kv" title="Distance to the center line and angle to the road. (2 inputs)"><div class="brain-kv-label"><span>Track Position</span><span class="brain-kv-sub">ระยะห่างเส้นกลาง + มุมเทียบถนน (2 in)</span></div><strong class="${b.needTrackPos ? "on" : "off"}">${b.needTrackPos ? "ON" : "OFF"}</strong></div>
    <div class="brain-kv" style="grid-column:1 / -1;"><div class="brain-kv-label"><span>Hidden Layers (Complexity ${b.complexity} • 1–24 neurons/ชั้น)</span><span class="brain-kv-sub">ใช้ฝูงสูงสุดตามเลเวลเกม (ตอนนี้ ${getUserLevelPop()} คัน/Gen${getUserLevelPop() >= b.minPopComfort ? " — เพียงพอสบาย" : ` — สมองนี้เริ่มลื่นที่ ≥${b.minPopComfort} คัน`})</span></div><strong class="hi">${b.hiddenLabel} ≈ ${b.estWeights}w</strong></div>
  `;

  brainNotes.innerHTML =
    `<strong>เหตุผลการออกแบบสมอง (${a.archetype.label}):</strong>` +
    `<ul class="reason-list">${a.reasons.map(r => `<li>${r}</li>`).join("")}</ul>`;

  const m = a.tuneMods;
  tuneModBox.textContent =
    `ประเภทสนาม: ${m.archetypeLabel} | Max Pop เลเวลนี้: ${getUserLevelPop()} คัน/Gen | สลับ Phase 1→2: Gen ${m.p1EndGen}\n` +
    `Rewards (P1→P2→P3): Progress ${fmtHalf(m.progressP1)}→${fmtHalf(m.progressP2)}→0 | Finish ${fmtHalf(m.finishP1)}→${fmtHalf(m.finishP2)}→${fmtHalf(m.finishP3)} | Speed ${fmtHalf(m.speedP1)}→${fmtHalf(m.speedP2)}→0 | Lap 10\n` +
    `Penalties (P1→P2→P3): Wall ${fmtHalf(m.wallP1)}→${fmtHalf(m.wallP2)}→${fmtHalf(m.wallP3)} | Smooth ${fmtHalf(m.smoothP1)}→${fmtHalf(m.smoothP2)}→${fmtHalf(m.smoothP3)} | Center ${fmtHalf(m.centerP1)}→0→0 | Road ${fmtHalf(m.roadP1)}→${fmtHalf(m.roadP2)}→${fmtHalf(m.roadP3)}`;
}

function setTool(t) { currentTool = t; if (t !== "move") selectedPieceIds.clear(); renderBuilderUi(); renderGrid(); }
function selectSurface(s) { selectedSurface = s; renderBuilderUi(); renderGrid(); }
function selectPiece(id) { selectedPieceType = id; currentTool = "place"; renderBuilderUi(); renderGrid(); }
function setRot(r) { currentRot = ((r % 4) + 4) % 4; renderBuilderUi(); renderGrid(); }
function rotatePiece() { setRot(currentRot + 1); }
function syncTrackName() {
  customTrackName = document.getElementById("trackNameInput").value.trim();
  saveDraftState();
  refreshConsoleTrackDropdown();
}

function syncMedalInputs(source) {
  if (source === "console") {
    const val = document.getElementById("targetInput").value;
    document.getElementById("fastestInput").value = val;
  } else {
    const val = document.getElementById("fastestInput").value;
    const tEl = document.getElementById("targetInput");
    if (tEl) tEl.value = val;
  }
  trackMedals = {
    bronze: document.getElementById("bronzeInput").value.trim(),
    silver: document.getElementById("silverInput").value.trim(),
    gold: document.getElementById("goldInput").value.trim(),
    fastest: document.getElementById("fastestInput").value.trim()
  };
  saveDraftState();
  updateConsole();
}

function setMedalInputsUI(m) {
  trackMedals = {
    bronze: (m && m.bronze) ? String(m.bronze) : "",
    silver: (m && m.silver) ? String(m.silver) : "",
    gold: (m && m.gold) ? String(m.gold) : "",
    fastest: (m && m.fastest) ? String(m.fastest) : ""
  };
  document.getElementById("bronzeInput").value = trackMedals.bronze;
  document.getElementById("silverInput").value = trackMedals.silver;
  document.getElementById("goldInput").value = trackMedals.gold;
  document.getElementById("fastestInput").value = trackMedals.fastest;
  const tEl = document.getElementById("targetInput");
  if (tEl) tEl.value = trackMedals.fastest;
}

function fillEstTargets() {
  const a = lastGridAnalysis || analyzeGridTrack();
  if (!a || !a.valid) {
    showToast("กรุณาวางสนามบนกริด 16×16 ก่อนคำนวณเวลาประมาณ");
    return;
  }
  const g = a.estGold;
  const f = a.estWr;
  if (!document.getElementById("goldInput").value.trim()) {
    document.getElementById("goldInput").value = fmtTime(g);
  }
  document.getElementById("fastestInput").value = fmtTime(f);
  if (!document.getElementById("silverInput").value.trim()) {
    document.getElementById("silverInput").value = fmtTime(Number((g * 1.12).toFixed(2)));
  }
  if (!document.getElementById("bronzeInput").value.trim()) {
    document.getElementById("bronzeInput").value = fmtTime(Number((g * 1.38).toFixed(2)));
  }
  syncMedalInputs("builder");
  showToast("เติมเวลาประมาณจากฟิสิกส์ 1D แล้ว (แก้เป็นเลขจริงในเกมได้เลย)");
}

// --- Saved Track Library (localStorage + GitHub tracks.json ready) ---
function loadSavedTracks() {
  try {
    const raw = safeGetStorage(SAVED_TRACKS_KEY);
    const arr = JSON.parse(raw || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writeSavedTracks(list) {
  safeSetStorage(SAVED_TRACKS_KEY, JSON.stringify(list));
}

let autoSaveActiveTimer = null;

function getConsoleInputsObj() {
  const wEl = document.getElementById("weightsInput");
  const pEl = document.getElementById("popInput");
  const gEl = document.getElementById("genInput");
  const tEl = document.getElementById("timeInput");
  const sEl = document.getElementById("stagInput");
  return {
    model: currentModel === "Dante" ? "Dante" : "Virgil",
    weights: wEl ? String(wEl.value ?? "0") : "0",
    pop: pEl ? String(pEl.value ?? "0") : "0",
    gen: gEl ? String(gEl.value ?? "0") : "0",
    time: tEl ? String(tEl.value ?? "") : "",
    stag: sEl ? String(sEl.value ?? "0") : "0",
    autoStag: autoStagEnabled !== false,
    runStatus,
    trainingStarted: !!trainingStarted,
    waitingForCheckpoint: !!waitingForCheckpoint,
    coachTargetGen: Number(coachTargetGen) || 10,
    coachTargetReason: String(coachTargetReason || ""),
    lastAppliedParams: lastAppliedParams ? { ...lastAppliedParams } : null,
    prevAppliedParams: prevAppliedParams ? { ...prevAppliedParams } : null,
    lastLoggedFix: lastLoggedFix ? { ...lastLoggedFix, tags: Array.isArray(lastLoggedFix.tags) ? [...lastLoggedFix.tags] : [] } : null,
    obsTags: [...selectedObsTags],
    obsComment: String(obsCommentText || ""),
    actualBrain: actualBrainCustom ? { ...actualBrainCustom } : null,
    phaseOverride: ["auto", "p1", "p2", "p3", "shock"].includes(phaseOverride) ? phaseOverride : "auto"
  };
}

function applyConsoleInputsUI(cs) {
  const s = cs || {};
  const m = s.model === "Dante" ? "Dante" : "Virgil";
  currentModel = m;
  const bV = document.getElementById("btnVirgil");
  const bD = document.getElementById("btnDante");
  if (bV) bV.classList.toggle("active", m === "Virgil");
  if (bD) bD.classList.toggle("active", m === "Dante");
  const lv = document.getElementById("labBtnVirgil");
  const ld = document.getElementById("labBtnDante");
  if (lv) lv.classList.toggle("active", m === "Virgil");
  if (ld) ld.classList.toggle("active", m === "Dante");

  const setVal = (id, val, def) => {
    const el = document.getElementById(id);
    if (el) el.value = (val !== undefined && val !== null && String(val) !== "") ? String(val) : def;
  };
  setVal("weightsInput", s.weights, "0");
  const pUse = (parseInt(s.pop, 10) > 0) ? String(s.pop) : String(getUserLevelPop()); setVal("popInput", pUse, String(getUserLevelPop()));
  setVal("genInput", s.gen, "10");
  const rawT = (s.time !== undefined && s.time !== null && String(s.time) !== "0" && String(s.time).toLowerCase() !== "dnf") ? String(s.time) : "";
  setVal("timeInput", rawT, "");
  setVal("stagInput", s.stag, "0");

  const inferredDnf = s.runStatus === "dnf" || String(s.time || "").trim().toLowerCase() === "dnf";
  runStatus = inferredDnf ? "dnf" : "finished";
  syncRunStatusUi();

  autoStagEnabled = s.autoStag !== false;
  const aBtn = document.getElementById("autoStagBtn");
  if (aBtn) aBtn.classList.toggle("on", autoStagEnabled);

  selectedObsTags = Array.isArray(s.obsTags) ? Array.from(new Set(s.obsTags.map(normalizeObsTagId).filter(Boolean))) : [];
  obsCommentText = typeof s.obsComment === "string" ? s.obsComment : "";
  const cEl = document.getElementById("obsCommentInput");
  if (cEl) cEl.value = obsCommentText;
  actualBrainCustom = (s.actualBrain && typeof s.actualBrain === "object") ? { ...s.actualBrain } : null;

  trainingStarted = !!s.trainingStarted;
  waitingForCheckpoint = s.waitingForCheckpoint !== undefined ? !!s.waitingForCheckpoint : (trainingStarted && rawT === "" && runStatus === "finished");
  coachTargetGen = Number(s.coachTargetGen) || Number(s.gen) || 10;
  coachTargetReason = typeof s.coachTargetReason === "string" ? s.coachTargetReason : "";
  lastAppliedParams = (s.lastAppliedParams && typeof s.lastAppliedParams === "object") ? { ...s.lastAppliedParams } : null;
  prevAppliedParams = (s.prevAppliedParams && typeof s.prevAppliedParams === "object") ? { ...s.prevAppliedParams } : null;
  lastLoggedFix = (s.lastLoggedFix && typeof s.lastLoggedFix === "object")
    ? { ...s.lastLoggedFix, tags: Array.isArray(s.lastLoggedFix.tags) ? s.lastLoggedFix.tags.map(normalizeObsTagId).filter(Boolean) : [], dismissed: !!s.lastLoggedFix.dismissed }
    : null;

  renderObsUi();

  const po = ["auto", "p1", "p2", "p3", "shock"].includes(s.phaseOverride) ? s.phaseOverride : "auto";
  phaseOverride = po;
  ["auto", "p1", "p2", "p3", "shock"].forEach(id => {
    const tab = document.getElementById("tab_" + id);
    if (tab) tab.classList.toggle("active", id === po);
  });
}

function fallbackConsoleStateFromLogs(trackId) {
  const logs = loadLogsForId(trackId);
  if (!logs || logs.length === 0) return null;
  const last = logs[logs.length - 1];
  const model = last.model === "Dante" ? "Dante" : "Virgil";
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
  return {
    model,
    weights: String(last.weights || 0),
    pop: "0",
    gen: String(sched.targetGen),
    time: "",
    runStatus: "finished",
    trainingStarted: true,
    waitingForCheckpoint: true,
    coachTargetGen: sched.targetGen,
    coachTargetReason: sched.reason,
    lastAppliedParams: last.recParams || null,
    prevAppliedParams: last.prevParams || null,
    stag: String(last.stag || 0),
    autoStag: true,
    obsTags: [],
    obsComment: "",
    phaseOverride: "auto"
  };
}

function syncActiveTrackInLibrary() {
  if (!activeSavedTrackId) return;
  const list = loadSavedTracks();
  const idx = list.findIndex(t => t.id === activeSavedTrackId);
  if (idx === -1) return;
  const a = analyzeGridTrack();
  const name = (customTrackName || list[idx].name || "Untitled Track").trim();
  list[idx] = {
    ...list[idx],
    name,
    updatedAt: new Date().toISOString(),
    pieces: placedPieces.map(({ t, x, y, r, s }) => ({ t, x, y, r, s })),
    medals: { ...trackMedals },
    savedBrains: { ...trackSavedBrains },
    consoleState: getConsoleInputsObj(),
    summary: {
      mode: a.valid ? a.mode : "Draft",
      distStr: a.valid ? a.distStr : "0 m",
      pieceCount: placedPieces.length,
      estWeights: a.valid ? a.brain.estWeights : 0,
      archetypeLabel: a.valid ? a.archetype.label : "-"
    }
  };
  writeSavedTracks(list);
  renderSavedTracks();
  refreshConsoleTrackDropdown();
  if (document.getElementById("viewHub") && document.getElementById("viewHub").classList.contains("active")) renderDanteHub();
  scheduleGistAutoSync();
}

function saveDraftState(skipAutoUpdateSaved) {
  const draft = {
    activeSavedTrackId,
    name: customTrackName,
    medals: trackMedals,
    savedBrains: { ...trackSavedBrains },
    consoleState: getConsoleInputsObj(),
    pieces: placedPieces.map(({ t, x, y, r, s }) => ({ t, x, y, r, s }))
  };
  safeSetStorage(DRAFT_STATE_KEY, JSON.stringify(draft));

  // Auto-persist edits directly to the active saved track so users never lose tweaks
  if (!skipAutoUpdateSaved && activeSavedTrackId) {
    clearTimeout(autoSaveActiveTimer);
    autoSaveActiveTimer = setTimeout(() => {
      syncActiveTrackInLibrary();
    }, 450);
  }
}

function loadDraftState() {
  try {
    const raw = safeGetStorage(DRAFT_STATE_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.pieces)) return false;

    const savedList = loadSavedTracks();
    const candidateId = d.activeSavedTrackId || null;
    if (candidateId && savedList.some(t => t.id === candidateId)) {
      activeSavedTrackId = candidateId;
    } else {
      activeSavedTrackId = null;
    }

    placedPieces = d.pieces
      .filter(it => PIECES[it.t] && it.x >= 0 && it.y >= 0)
      .slice(0, MAX_PIECES)
      .map(it => ({
        id: nextPieceUid++,
        t: it.t,
        x: Math.min(GRID_COLS - 1, Math.max(0, Number(it.x) || 0)),
        y: Math.min(GRID_ROWS - 1, Math.max(0, Number(it.y) || 0)),
        r: ((Number(it.r) || 0) % 4 + 4) % 4,
        s: SURFACES[it.s] ? it.s : "asphalt"
      }));

    const savedMatchForBrains = activeSavedTrackId ? savedList.find(t => t.id === activeSavedTrackId) : null;
    trackSavedBrains = (d.savedBrains && typeof d.savedBrains === "object")
      ? { ...d.savedBrains }
      : ((savedMatchForBrains && savedMatchForBrains.savedBrains) ? { ...savedMatchForBrains.savedBrains } : {});

    // Always restore console inputs if saved in draft (even when using Console without drawing a track)
    if (d.consoleState) {
      applyConsoleInputsUI(d.consoleState);
      if (d.consoleState.trainingStarted === undefined) {
        const tid = activeSavedTrackId || "draft";
        const mLogs = loadLogsForId(tid).filter(l => (l.model || "Virgil") === currentModel);
        if (mLogs.length > 0) hydrateCoachFromModelLogs(tid, currentModel);
      }
    } else if (activeSavedTrackId) {
      const savedMatch = savedList.find(t => t.id === activeSavedTrackId);
      applyConsoleInputsUI((savedMatch && savedMatch.consoleState) || fallbackConsoleStateFromLogs(activeSavedTrackId));
    }

    // Never resurrect a ghost track name if the grid is empty and not tied to a saved track
    if (!activeSavedTrackId && placedPieces.length === 0) {
      customTrackName = "";
      document.getElementById("trackNameInput").value = "";
      setMedalInputsUI({ bronze: "", silver: "", gold: "", fastest: "" });
      return false;
    }

    customTrackName = d.name || "";
    document.getElementById("trackNameInput").value = customTrackName;
    setMedalInputsUI(d.medals || {});
    return true;
  } catch {
    return false;
  }
}

function saveCurrentTrack(asNew) {
  const a = lastGridAnalysis || analyzeGridTrack();
  if (placedPieces.length === 0) {
    showToast("กริดยังว่างอยู่ — วางสนามก่อนกดเมม");
    return;
  }
  const list = loadSavedTracks();
  let name = (document.getElementById("trackNameInput").value || "").trim();
  if (!name) {
    name = `Track #${list.length + 1} (${a.valid ? a.distStr : placedPieces.length + " ชิ้น"})`;
    document.getElementById("trackNameInput").value = name;
    customTrackName = name;
  }

  const prevId = activeSavedTrackId;
  const isUpdate = !asNew && activeSavedTrackId && list.some(t => t.id === activeSavedTrackId);
  const id = isUpdate ? activeSavedTrackId : `trk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const record = {
    id,
    name,
    updatedAt: new Date().toISOString(),
    pieces: placedPieces.map(({ t, x, y, r, s }) => ({ t, x, y, r, s })),
    medals: { ...trackMedals },
    savedBrains: { ...trackSavedBrains },
    consoleState: getConsoleInputsObj(),
    summary: {
      mode: a.valid ? a.mode : "Draft",
      distStr: a.valid ? a.distStr : "0 m",
      pieceCount: placedPieces.length,
      estWeights: a.valid ? a.brain.estWeights : 0,
      archetypeLabel: a.valid ? a.archetype.label : "-"
    }
  };

  if (isUpdate) {
    const idx = list.findIndex(t => t.id === id);
    list[idx] = record;
  } else {
    list.unshift(record);
    // Carry over unsaved draft logs if saving fresh draft
    if (!prevId) {
      const draftLogs = loadLogsForId("draft");
      if (draftLogs.length > 0 && loadLogsForId(id).length === 0) {
        saveLogsForId(id, draftLogs);
      }
      const draftTrials = loadTrialsForId("draft");
      if (draftTrials.length > 0 && loadTrialsForId(id).length === 0) {
        saveTrialsForId(id, draftTrials);
      }
    }
  }

  writeSavedTracks(list);
  activeSavedTrackId = id;
  saveDraftState(true);
  renderSavedTracks();
  refreshConsoleTrackDropdown();
  if (document.getElementById("viewHub") && document.getElementById("viewHub").classList.contains("active")) renderDanteHub();
  updateConsole();
  showToast(isUpdate ? `อัปเดตสนาม "${name}" แล้ว` : `เมมสนาม "${name}" ลงคลังแล้ว`);
  scheduleGistAutoSync();
}

function loadSavedTrackById(id, silent) {
  selectedPieceIds.clear();
  const list = loadSavedTracks();
  const found = list.find(t => t.id === id);
  if (!found) return;
  activeSavedTrackId = found.id;
  customTrackName = found.name || "";
  document.getElementById("trackNameInput").value = customTrackName;
  setMedalInputsUI(found.medals || {});
  trackSavedBrains = (found.savedBrains && typeof found.savedBrains === "object") ? { ...found.savedBrains } : {};
  applyConsoleInputsUI(found.consoleState || fallbackConsoleStateFromLogs(found.id) || null);
  if (!actualBrainCustom && trackSavedBrains[currentModel]) {
    applySavedBrainToInputs(trackSavedBrains[currentModel], false);
  }
  placedPieces = (found.pieces || [])
    .filter(it => PIECES[it.t] && it.x >= 0 && it.y >= 0)
    .slice(0, MAX_PIECES)
    .map(it => ({
      id: nextPieceUid++,
      t: it.t,
      x: Math.min(GRID_COLS - 1, Math.max(0, Number(it.x) || 0)),
      y: Math.min(GRID_ROWS - 1, Math.max(0, Number(it.y) || 0)),
      r: ((Number(it.r) || 0) % 4 + 4) % 4,
      s: SURFACES[it.s] ? it.s : "asphalt"
    }));
  if (found.consoleState && found.consoleState.trainingStarted === undefined) {
    const mLogs = loadLogsForId(found.id).filter(l => (l.model || "Virgil") === currentModel);
    if (mLogs.length > 0) hydrateCoachFromModelLogs(found.id, currentModel);
  }
  saveDraftState(true);
  renderGrid();
  renderSavedTracks();
  refreshConsoleTrackDropdown();
  if (document.getElementById("viewHub") && document.getElementById("viewHub").classList.contains("active")) renderDanteHub();
  updateConsole();
  if (!silent) showToast(`โหลดสนาม "${found.name}" แล้ว`);
}

function deleteSavedTrack(id, evt) {
  if (evt) evt.stopPropagation();
  const list = loadSavedTracks();
  const target = list.find(t => t.id === id);
  if (!target) return;
  const tLogs = loadLogsForId(id).length;
  const tTrials = loadTrialsForId(id).length;
  if (!window.confirm(`ยืนยันลบสนาม "${target.name}" (รวม ${tLogs} Run Log และ ${tTrials} สมองในคลังทดลอง)?\n\n(ระบบจะสำรอง Undo ให้อัตโนมัติ เผื่อกดพลาด)`)) return;
  saveUndoSnapshot(`ก่อนลบสนาม "${target.name}"`);
  const next = list.filter(t => t.id !== id);
  writeSavedTracks(next);
  safeRemoveStorage(getLogKeyForId(id));
  safeRemoveStorage(getArchiveKeyForId(id));

  if (activeSavedTrackId === id) {
    clearTimeout(autoSaveActiveTimer);
    if (next.length > 0) {
      // Switch cleanly to the next remaining saved track
      loadSavedTrackById(next[0].id, true);
    } else {
      // No saved tracks left: completely clear workspace so no ghost draft name remains
      activeSavedTrackId = null;
      customTrackName = "";
      trackSavedBrains = {};
      document.getElementById("trackNameInput").value = "";
      setMedalInputsUI({ bronze: "", silver: "", gold: "", fastest: "" });
      applyConsoleInputsUI(null);
      placedPieces = [];
      saveDraftState(true);
      renderGrid();
    }
  }
  renderSavedTracks();
  refreshConsoleTrackDropdown();
  if (document.getElementById("viewHub") && document.getElementById("viewHub").classList.contains("active")) renderDanteHub();
  updateConsole();
  showToast(`ลบสนาม "${target.name}" แล้ว`);
  scheduleGistAutoSync();
}

function newBlankTrack() {
  activeSavedTrackId = null;
  selectedPieceIds.clear();
  customTrackName = "";
  trackSavedBrains = {};
  document.getElementById("trackNameInput").value = "";
  setMedalInputsUI({ bronze: "", silver: "", gold: "", fastest: "" });
  applyConsoleInputsUI(null);
  placedPieces = [];
  saveDraftState(true);
  renderGrid();
  renderSavedTracks();
  refreshConsoleTrackDropdown();
  if (document.getElementById("viewHub") && document.getElementById("viewHub").classList.contains("active")) renderDanteHub();
  updateConsole();
  showToast("เปิดกระดานเปล่า 16×16 สำหรับสร้างสนามใหม่แล้ว");
}

function renderSavedTracks() {
  const list = loadSavedTracks();
  const shelf = document.getElementById("savedTracksShelf");
  const countBadge = document.getElementById("savedCountBadge");
  const stateBadge = document.getElementById("activeTrackStateBadge");
  const btnSaveAsNew = document.getElementById("btnSaveAsNew");

  countBadge.textContent = `${list.length} สนาม`;
  const activeObj = list.find(t => t.id === activeSavedTrackId);
  if (activeObj) {
    stateBadge.textContent = `กำลังแก้ไข: ${activeObj.name}`;
    stateBadge.className = "badge amber";
    btnSaveAsNew.style.display = "inline-block";
  } else {
    stateBadge.textContent = "ร่างใหม่ (ยังไม่เมม)";
    stateBadge.className = "badge neutral";
    btnSaveAsNew.style.display = "none";
  }

  if (list.length === 0) {
    shelf.innerHTML = `<div style="grid-column:1 / -1;font-size:0.78rem;color:var(--muted);padding:6px 4px;">ยังไม่มีสนามที่เมมไว้ — วาดสนาม กรอกเวลาเหรียญ/เป้าเร็วสุด แล้วกดปุ่ม <strong>💾 เมมสนามนี้</strong> เพื่อเก็บไว้เปิดใช้ซ้ำได้ตลอด</div>`;
    return;
  }

  shelf.innerHTML = list.map(t => {
    const isAct = t.id === activeSavedTrackId;
    const m = t.medals || {};
    const s = t.summary || {};
    const gSec = parseTime(m.gold);
    const fSec = parseTime(m.fastest);
    const sb = t.savedBrains || {};
    const sbParts = [];
    if (sb.Virgil) sbParts.push(`V: ${sb.Virgil.hiddenLabel || sb.Virgil.hiddenKey} ${sb.Virgil.weights}w${sb.Virgil.bestTime ? " (" + fmtTime(sb.Virgil.bestTime) + ")" : ""}`);
    if (sb.Dante) sbParts.push(`D: ${sb.Dante.hiddenLabel || sb.Dante.hiddenKey} ${sb.Dante.weights}w${sb.Dante.bestTime ? " (" + fmtTime(sb.Dante.bestTime) + ")" : ""}`);
    const sbLineHtml = sbParts.length > 0
      ? `<div class="saved-brain-mini-line" title="สมองใช้จริงที่เมมไว้กับสนามนี้">💾 ${escapeHtml(sbParts.join(" • "))}</div>`
      : "";
    return `
      <div class="saved-item ${isAct ? "active" : ""}" onclick="loadSavedTrackById('${t.id}')">
        <div class="saved-item-top">
          <div class="saved-item-name">${isAct ? "★ " : ""}${escapeHtml(t.name)}</div>
          <div style="display:inline-flex;gap:4px;flex-shrink:0;">
            <button type="button" class="share-mini" title="แชร์บิลด์สมอง + สถิติของสนามนี้" onclick="copyShareBuildCard('${t.id}', null, event)">📤</button>
            <button type="button" class="del-mini" title="ลบสนามนี้" onclick="deleteSavedTrack('${t.id}', event)">✕</button>
          </div>
        </div>
        <div class="saved-item-meta">
          <span>${escapeHtml(s.mode || "-")}</span>
          <span>• ${escapeHtml(s.distStr || "-")}</span>
          <span>• ${s.pieceCount || (t.pieces ? t.pieces.length : 0)} ชิ้น</span>
          ${s.estWeights ? `<span>• ~${s.estWeights}w</span>` : ""}
        </div>
        ${sbLineHtml}
        <div class="saved-item-medals">
          <span>🥇 ${gSec > 0 ? fmtTime(gSec) : "-"}</span>
          <span style="color:#22D3EE;">⚡ ${fSec > 0 ? fmtTime(fSec) : "-"}</span>
        </div>
      </div>
    `;
  }).join("");
}

function refreshConsoleTrackDropdown() {
  const sel = document.getElementById("consoleTrackSelect");
  if (!sel) return;
  const list = loadSavedTracks();
  const hasValidActive = !!(activeSavedTrackId && list.some(t => t.id === activeSavedTrackId));
  if (!hasValidActive) activeSavedTrackId = null;

  let htmlOpts = "";
  let selectedVal = "";

  if (!hasValidActive) {
    if (placedPieces.length > 0) {
      const draftName = customTrackName ? `[ยังไม่เมม] ${customTrackName}` : "[ยังไม่เมม] ร่างบนกริดปัจจุบัน";
      htmlOpts += `<option value="__draft__">📝 ${escapeHtml(draftName)}</option>`;
      selectedVal = "__draft__";
    } else {
      const emptyLbl = list.length > 0
        ? "— เลือกสนามจากคลังด้านล่าง —"
        : "— ยังไม่มีสนามที่เมมไว้ (กลับไปวาดและกดเมมก่อน) —";
      htmlOpts += `<option value="__empty__" disabled>${emptyLbl}</option>`;
      selectedVal = "__empty__";
    }
  } else {
    selectedVal = activeSavedTrackId;
  }

  list.forEach(t => {
    const s = t.summary || {};
    const gSec = parseTime(t.medals && t.medals.gold);
    const fSec = parseTime(t.medals && t.medals.fastest);
    const extra = [
      s.mode || "-",
      s.distStr || "-",
      gSec > 0 ? `Gold ${fmtTime(gSec)}` : null,
      fSec > 0 ? `เป้า ${fmtTime(fSec)}` : null
    ].filter(Boolean).join(" • ");
    htmlOpts += `<option value="${t.id}">💾 ${escapeHtml(t.name)} (${extra})</option>`;
  });

  sel.innerHTML = htmlOpts;
  sel.value = selectedVal;
}

function onConsoleTrackSelectChange() {
  const val = document.getElementById("consoleTrackSelect").value;
  if (val && val !== "__draft__" && val !== "__empty__") {
    loadSavedTrackById(val, false);
  }
}

function clearGrid() {
  if (placedPieces.length === 0) return;
  if (!window.confirm(`ล้างชิ้นส่วนทั้งหมด ${placedPieces.length} ชิ้นบนกริด 16×16 ใช่หรือไม่?\n\n(ระบบจะสำรอง Undo ให้อัตโนมัติ)`)) return;
  saveUndoSnapshot(`ก่อนล้างกริด "${customTrackName || "ร่างปัจจุบัน"}" (${placedPieces.length} ชิ้น)`);
  placedPieces = [];
  selectedPieceIds.clear();
  if (!activeSavedTrackId) {
    customTrackName = "";
    document.getElementById("trackNameInput").value = "";
  }
  saveDraftState();
  renderGrid();
  refreshConsoleTrackDropdown();
  updateConsole();
  showToast("ล้างชิ้นส่วนบนกริด 16×16 เรียบร้อย");
}

function svgCoordsToFloat(evt) {
  const svg = document.getElementById("trackSvg");
  const rect = svg.getBoundingClientRect();
  const scaleX = (GRID_COLS * CELL) / Math.max(1, rect.width);
  const scaleY = (GRID_ROWS * CELL) / Math.max(1, rect.height);
  const rawSx = (evt.clientX - rect.left) * scaleX;
  const rawSy = (evt.clientY - rect.top) * scaleY;
  const sx = Math.max(0, Math.min(GRID_COLS * CELL, rawSx));
  const sy = Math.max(0, Math.min(GRID_ROWS * CELL, rawSy));
  const cx = Math.max(0, Math.min(GRID_COLS - 1, Math.floor(sx / CELL)));
  const cy = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor(sy / CELL)));
  const inBounds = rawSx >= 0 && rawSy >= 0 && rawSx < GRID_COLS * CELL && rawSy < GRID_ROWS * CELL;
  return { sx, sy, cx, cy, inBounds };
}

function svgCoordsToCell(evt) {
  const c = svgCoordsToFloat(evt);
  if (!c.inBounds) return null;
  return { x: c.cx, y: c.cy };
}

function getPieceIdsInMarquee(p1, p2) {
  const x0 = Math.min(p1.sx, p2.sx);
  const y0 = Math.min(p1.sy, p2.sy);
  const x1 = Math.max(p1.sx, p2.sx);
  const y1 = Math.max(p1.sy, p2.sy);
  const hitIds = new Set();
  for (const it of placedPieces) {
    const { w, h } = transformPiece(it.t, it.x, it.y, it.r);
    const px0 = it.x * CELL;
    const py0 = it.y * CELL;
    const px1 = (it.x + w) * CELL;
    const py1 = (it.y + h) * CELL;
    if (px0 < x1 && px1 > x0 && py0 < y1 && py1 > y0) {
      hitIds.add(it.id);
    }
  }
  return hitIds;
}

function canMoveSelection(idsSet, dx, dy) {
  if (!idsSet || idsSet.size === 0) return false;
  const staticOccupied = new Set();
  for (const it of placedPieces) {
    if (idsSet.has(it.id)) continue;
    const { w, h } = transformPiece(it.t, it.x, it.y, it.r);
    for (let ix = 0; ix < w; ix++) {
      for (let iy = 0; iy < h; iy++) {
        staticOccupied.add(`${it.x + ix},${it.y + iy}`);
      }
    }
  }
  for (const it of placedPieces) {
    if (!idsSet.has(it.id)) continue;
    const nx = it.x + dx;
    const ny = it.y + dy;
    const { w, h } = transformPiece(it.t, nx, ny, it.r);
    if (nx < 0 || ny < 0 || nx + w > GRID_COLS || ny + h > GRID_ROWS) return false;
    for (let ix = 0; ix < w; ix++) {
      for (let iy = 0; iy < h; iy++) {
        if (staticOccupied.has(`${nx + ix},${ny + iy}`)) return false;
      }
    }
  }
  return true;
}

function moveSelectedPieces(dx, dy, silent) {
  pruneSelection();
  if (selectedPieceIds.size === 0 || (dx === 0 && dy === 0)) return false;
  if (!canMoveSelection(selectedPieceIds, dx, dy)) {
    if (!silent) showToast("ติดขอบ 16×16 หรือชนชิ้นส่วนอื่น ย้ายไปตำแหน่งนี้ไม่ได้");
    return false;
  }
  for (const it of placedPieces) {
    if (selectedPieceIds.has(it.id)) {
      it.x += dx;
      it.y += dy;
    }
  }
  saveDraftState();
  renderGrid();
  if (!silent) showToast(`ย้าย ${selectedPieceIds.size} ชิ้นเรียบร้อย`);
  return true;
}

function rotateSelectedGroup() {
  pruneSelection();
  if (selectedPieceIds.size === 0) return;
  if (selectedPieceIds.size === 1) {
    const onlyId = Array.from(selectedPieceIds)[0];
    const hit = placedPieces.find(p => p.id === onlyId);
    if (hit) rotatePlacedInPlace(hit);
    return;
  }

  const selPieces = placedPieces.filter(p => selectedPieceIds.has(p.id));
  let minX = GRID_COLS, minY = GRID_ROWS, maxX = -1, maxY = -1;
  for (const p of selPieces) {
    const { w, h } = transformPiece(p.t, p.x, p.y, p.r);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + w - 1);
    maxY = Math.max(maxY, p.y + h - 1);
  }
  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;
  const origCx = minX + boxW / 2;
  const origCy = minY + boxH / 2;
  const newMinX = Math.max(0, Math.min(GRID_COLS - boxH, Math.round(origCx - boxH / 2)));
  const newMinY = Math.max(0, Math.min(GRID_ROWS - boxW, Math.round(origCy - boxW / 2)));

  const staticOccupied = new Set();
  for (const it of placedPieces) {
    if (selectedPieceIds.has(it.id)) continue;
    const { w, h } = transformPiece(it.t, it.x, it.y, it.r);
    for (let ix = 0; ix < w; ix++) {
      for (let iy = 0; iy < h; iy++) {
        staticOccupied.add(`${it.x + ix},${it.y + iy}`);
      }
    }
  }

  const proposals = [];
  for (const p of selPieces) {
    const { w, h } = transformPiece(p.t, p.x, p.y, p.r);
    const newLx = boxH - ((p.y - minY) + h);
    const newLy = p.x - minX;
    const nx = newMinX + newLx;
    const ny = newMinY + newLy;
    const nr = (p.r + 1) % 4;
    const ntf = transformPiece(p.t, nx, ny, nr);
    if (nx < 0 || ny < 0 || nx + ntf.w > GRID_COLS || ny + ntf.h > GRID_ROWS) {
      showToast("พื้นที่รอบกลุ่มไม่พอหมุนทั้งกลุ่ม 90° (ลองเลื่อนเข้ากลางกริดก่อน)");
      return;
    }
    for (let ix = 0; ix < ntf.w; ix++) {
      for (let iy = 0; iy < ntf.h; iy++) {
        if (staticOccupied.has(`${nx + ix},${ny + iy}`)) {
          showToast("ติดชิ้นส่วนอื่น ไม่สามารถหมุนกลุ่ม 90° ได้");
          return;
        }
      }
    }
    proposals.push({ p, nx, ny, nr });
  }

  for (const prop of proposals) {
    prop.p.x = prop.nx;
    prop.p.y = prop.ny;
    prop.p.r = prop.nr;
  }
  saveDraftState();
  renderGrid();
  showToast(`หมุนกลุ่มที่เลือก (${selPieces.length} ชิ้น) 90° เรียบร้อย`);
}

function paintSelectedPieces() {
  pruneSelection();
  if (selectedPieceIds.size === 0) return;
  for (const p of placedPieces) {
    if (selectedPieceIds.has(p.id)) p.s = selectedSurface;
  }
  saveDraftState();
  renderGrid();
  showToast(`ทาสีพื้นผิว ${SURFACES[selectedSurface].name} ให้ ${selectedPieceIds.size} ชิ้นแล้ว`);
}

function deleteSelectedPieces() {
  pruneSelection();
  const cnt = selectedPieceIds.size;
  if (cnt === 0) return;
  placedPieces = placedPieces.filter(p => !selectedPieceIds.has(p.id));
  selectedPieceIds.clear();
  saveDraftState();
  renderGrid();
  showToast(`ลบ ${cnt} ชิ้นที่เลือกแล้ว`);
}

function selectAllPieces() {
  if (placedPieces.length === 0) {
    showToast("ยังไม่มีชิ้นส่วนบนกริด 16×16");
    return;
  }
  currentTool = "move";
  selectedPieceIds = new Set(placedPieces.map(p => p.id));
  renderBuilderUi();
  renderGrid();
  showToast(`เลือกทั้งหมด ${selectedPieceIds.size} ชิ้นแล้ว — ลากหรือกดปุ่มลูกศรเพื่อย้ายทั้งสนามได้เลย`);
}

function clearSelection() {
  selectedPieceIds.clear();
  dragMode = null;
  dragDelta = { dx: 0, dy: 0 };
  renderGrid();
}

function pruneSelection() {
  const validIds = new Set(placedPieces.map(p => p.id));
  for (const id of Array.from(selectedPieceIds)) {
    if (!validIds.has(id)) selectedPieceIds.delete(id);
  }
}

function renderSelectionActionBar() {
  const bar = document.getElementById("selectionActionBar");
  if (!bar) return;
  pruneSelection();
  const cnt = selectedPieceIds.size;
  if (cnt === 0 && currentTool !== "move") {
    bar.classList.remove("show");
    bar.innerHTML = "";
    return;
  }
  bar.classList.add("show");
  if (cnt === 0) {
    bar.innerHTML = `
      <span>✋ <strong>โหมดย้าย / ตีกรอบ:</strong> ลากชิ้นส่วนเพื่อย้าย • ลากบนพื้นว่างเพื่อตีกรอบเลือกหลายชิ้น • <code>Shift+คลิก</code> เพิ่ม/ลด</span>
      <button type="button" class="nudge-btn" onclick="selectAllPieces()">☑️ เลือกทั้งสนาม</button>
    `;
  } else {
    const surfName = (SURFACES[selectedSurface] && SURFACES[selectedSurface].name) || "Asphalt";
    bar.innerHTML = `
      <div class="btn-row" style="gap:6px;">
        <strong>✅ เลือกอยู่ ${cnt} ชิ้น</strong>
        <div class="nudge-pad" title="ขยับกลุ่มทีละ 1 ช่อง (หรือใช้ปุ่มลูกศรคีย์บอร์ด)">
          <button type="button" class="nudge-btn" onclick="moveSelectedPieces(-1, 0)">⬅️</button>
          <button type="button" class="nudge-btn" onclick="moveSelectedPieces(0, -1)">⬆️</button>
          <button type="button" class="nudge-btn" onclick="moveSelectedPieces(0, 1)">⬇️</button>
          <button type="button" class="nudge-btn" onclick="moveSelectedPieces(1, 0)">➡️</button>
        </div>
      </div>
      <div class="btn-row" style="gap:5px;">
        <button type="button" class="nudge-btn" onclick="rotateSelectedGroup()" title="หมุนกลุ่มที่เลือก 90° ตามเข็ม (กด R)">🔄 หมุน 90°</button>
        <button type="button" class="nudge-btn" onclick="paintSelectedPieces()" title="ทาสีพื้นผิวที่เลือกอยู่ให้ทุกชิ้นในกลุ่ม">🎨 ทา ${escapeHtml(surfName)}</button>
        <button type="button" class="nudge-btn" style="border-color:rgba(239,68,68,0.55);color:#FCA5A5;" onclick="deleteSelectedPieces()" title="ลบทุกชิ้นที่เลือก (กด Del)">🗑️ ลบ</button>
        <button type="button" class="nudge-btn" onclick="clearSelection()" title="ยกเลิกการเลือก (Esc)">✖️</button>
      </div>
    `;
  }
}

function rotatePlacedInPlace(hit) {
  for (let step = 1; step <= 3; step++) {
    const candRot = (hit.r + step) % 4;
    if (canPlace(hit.t, hit.x, hit.y, candRot, hit.id)) {
      hit.r = candRot;
      saveDraftState();
      renderGrid();
      showToast(`หมุน ${PIECES[hit.t].name} เป็น ${candRot * 90}°`);
      return;
    }
  }
  showToast("พื้นที่ข้างเคียงไม่พอหมุนชิ้นนี้ในตำแหน่งเดิม");
}

function setupGridEvents() {
  const svg = document.getElementById("trackSvg");

  svg.addEventListener("pointerdown", e => {
    if (currentTool !== "move" || e.button === 2) return;
    const c = svgCoordsToFloat(e);
    if (!c.inBounds) return;
    e.preventDefault();
    const hit = getPieceAt(c.cx, c.cy);
    if (hit) {
      if (e.shiftKey) {
        if (selectedPieceIds.has(hit.id)) selectedPieceIds.delete(hit.id);
        else selectedPieceIds.add(hit.id);
        suppressNextGridClick = true;
        renderGrid();
        return;
      }
      if (!selectedPieceIds.has(hit.id)) {
        selectedPieceIds = new Set([hit.id]);
      }
      dragMode = "move";
      dragAnchorCell = { x: c.cx, y: c.cy };
      dragDelta = { dx: 0, dy: 0 };
      dragMovedEnough = false;
      renderGrid();
    } else {
      dragMode = "marquee";
      dragStartSvg = { sx: c.sx, sy: c.sy };
      dragCurrSvg = { sx: c.sx, sy: c.sy };
      dragShiftHeld = !!e.shiftKey;
      dragMovedEnough = false;
      renderGrid();
    }
  });

  window.addEventListener("pointermove", e => {
    if (dragMode === "move") {
      const c = svgCoordsToFloat(e);
      const dx = c.cx - dragAnchorCell.x;
      const dy = c.cy - dragAnchorCell.y;
      if (dx !== 0 || dy !== 0) dragMovedEnough = true;
      if (dx !== dragDelta.dx || dy !== dragDelta.dy) {
        dragDelta = { dx, dy };
        renderGrid();
      }
      return;
    }
    if (dragMode === "marquee") {
      const c = svgCoordsToFloat(e);
      dragCurrSvg = { sx: c.sx, sy: c.sy };
      if (Math.hypot(c.sx - dragStartSvg.sx, c.sy - dragStartSvg.sy) > 5) {
        dragMovedEnough = true;
      }
      renderGrid();
      return;
    }
  });

  window.addEventListener("pointerup", () => {
    if (!dragMode) return;
    if (dragMode === "move") {
      const moved = dragMovedEnough && (dragDelta.dx !== 0 || dragDelta.dy !== 0);
      const dx = dragDelta.dx;
      const dy = dragDelta.dy;
      dragMode = null;
      dragAnchorCell = null;
      dragDelta = { dx: 0, dy: 0 };
      if (moved) {
        suppressNextGridClick = true;
        moveSelectedPieces(dx, dy, false);
      } else {
        renderGrid();
      }
    } else if (dragMode === "marquee") {
      const wasDrag = dragMovedEnough && dragStartSvg && dragCurrSvg;
      const p1 = dragStartSvg;
      const p2 = dragCurrSvg;
      const addMode = dragShiftHeld;
      dragMode = null;
      dragStartSvg = null;
      dragCurrSvg = null;
      if (wasDrag) {
        suppressNextGridClick = true;
        const hits = getPieceIdsInMarquee(p1, p2);
        if (addMode) {
          hits.forEach(id => selectedPieceIds.add(id));
        } else {
          selectedPieceIds = hits;
        }
        if (hits.size > 0) showToast(`ตีกรอบเลือก ${selectedPieceIds.size} ชิ้นแล้ว — ลากเพื่อย้ายได้เลย`);
      } else if (!addMode) {
        selectedPieceIds.clear();
      }
      renderGrid();
    }
  });

  svg.addEventListener("mousemove", e => {
    if (dragMode) return;
    const cell = svgCoordsToCell(e);
    if (!hoverCell || !cell || hoverCell.x !== cell.x || hoverCell.y !== cell.y) {
      hoverCell = cell;
      renderGrid();
    }
  });
  svg.addEventListener("mouseleave", () => {
    if (dragMode) return;
    hoverCell = null;
    renderGrid();
  });
  svg.addEventListener("contextmenu", e => {
    e.preventDefault();
    const cell = svgCoordsToCell(e);
    if (!cell) return;
    const hit = getPieceAt(cell.x, cell.y);
    if (hit) {
      placedPieces = placedPieces.filter(p => p.id !== hit.id);
      selectedPieceIds.delete(hit.id);
      saveDraftState();
      renderGrid();
    }
  });
  svg.addEventListener("click", e => {
    if (suppressNextGridClick) {
      suppressNextGridClick = false;
      return;
    }
    if (currentTool === "move") return;
    const cell = svgCoordsToCell(e);
    if (!cell) return;
    if (currentTool === "place") {
      const existingUnique = (selectedPieceType === "start" || selectedPieceType === "finish")
        ? placedPieces.find(p => p.t === selectedPieceType)
        : null;
      if (!existingUnique && placedPieces.length >= MAX_PIECES) {
        showToast(`วางครบโควตาสูงสุด ${MAX_PIECES} ชิ้นแล้ว`);
        return;
      }
      if (canPlace(selectedPieceType, cell.x, cell.y, currentRot, existingUnique ? existingUnique.id : null)) {
        if (existingUnique) {
          placedPieces = placedPieces.filter(p => p.id !== existingUnique.id);
        }
        placedPieces.push({
          id: nextPieceUid++,
          t: selectedPieceType,
          x: cell.x,
          y: cell.y,
          r: currentRot,
          s: selectedSurface
        });
        saveDraftState();
        renderGrid();
      } else {
        showToast("วางทับชิ้นอื่นหรือออกนอกขอบ 16×16 ไม่ได้");
      }
    } else if (currentTool === "rotate") {
      const hit = getPieceAt(cell.x, cell.y);
      if (hit) rotatePlacedInPlace(hit);
    } else if (currentTool === "paint") {
      const hit = getPieceAt(cell.x, cell.y);
      if (hit) {
        hit.s = selectedSurface;
        saveDraftState();
        renderGrid();
      }
    } else if (currentTool === "erase") {
      const hit = getPieceAt(cell.x, cell.y);
      if (hit) {
        placedPieces = placedPieces.filter(p => p.id !== hit.id);
        selectedPieceIds.delete(hit.id);
        saveDraftState();
        renderGrid();
      }
    }
  });

  window.addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") return;
    const builderActive = document.getElementById("viewBuilder") && document.getElementById("viewBuilder").classList.contains("active");
    if (!builderActive) return;

    if ((e.ctrlKey || e.metaKey) && (e.key === "a" || e.key === "A")) {
      e.preventDefault();
      selectAllPieces();
      return;
    }
    if (e.key === "Escape" && selectedPieceIds.size > 0) {
      clearSelection();
      return;
    }
    if (e.key === "r" || e.key === "R") {
      if (currentTool === "move" && selectedPieceIds.size > 0) rotateSelectedGroup();
      else rotatePiece();
      return;
    }
    if (selectedPieceIds.size > 0) {
      if (e.key === "ArrowLeft")  { e.preventDefault(); moveSelectedPieces(-1, 0, true); }
      else if (e.key === "ArrowRight") { e.preventDefault(); moveSelectedPieces(1, 0, true); }
      else if (e.key === "ArrowUp")    { e.preventDefault(); moveSelectedPieces(0, -1, true); }
      else if (e.key === "ArrowDown")  { e.preventDefault(); moveSelectedPieces(0, 1, true); }
      else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSelectedPieces(); }
    }
  });
}

function sendGridToConsole() {
  const a = lastGridAnalysis || analyzeGridTrack();
  if (!a.valid) {
    showToast("กรุณาวางชิ้นส่วน Start บนกริด 16×16 ก่อนส่งผลวิเคราะห์");
    return;
  }
  switchView("console");
  updateConsole();
  showToast("ส่งผลวิเคราะห์จากกริด 16×16 เข้า Console แล้ว!");
}
