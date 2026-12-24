// =========================================================================
// js/core.js — Constants, Storage, Lossless JSON Center, Undo & Gist Sync
// Dante & Virgil AI Tuning Console (Release 3.5.4)
// =========================================================================


// =========================================================================
// 1. CONSTANTS: 6 SURFACES & 21 TRACK PIECES (EXACT ARC LENGTHS + FINISH)
// =========================================================================
const APP_VERSION = "Release 3.5.4";
const GRID_COLS = 16;
const GRID_ROWS = 16;
const CELL = 40;
const MAX_PIECES = 120;
const STUD_TO_M = 0.28; // มาตรฐาน Roblox: 1 stud = 0.28 m (1 ช่องกริด 40m ≈ 143 studs)
function studsToM(studs) { return Math.round((Number(studs) || 0) * STUD_TO_M); }
function fmtRangeStuds(studs) { const s = Math.round(Number(studs) || 0); return `${s} studs (~${studsToM(s)}m)`; }
const USER_LEVEL_POP_KEY = "dv_console_user_level_pop";
function getUserLevelPop() {
  const v = parseInt(safeGetStorage(USER_LEVEL_POP_KEY) || "0", 10);
  return (v && v > 0) ? v : 40;
}
function saveUserLevelPop(popVal) {
  const v = Math.floor(Number(popVal) || 0);
  if (v > 0) safeSetStorage(USER_LEVEL_POP_KEY, String(v));
}
function minComfortablePopForWeights(weights, model) {
  const w = Math.max(1, Number(weights) || 16);
  let pop = 25;
  if (w <= 20) pop = 20;
  else if (w <= 55) pop = 30;
  else if (w <= 110) pop = 40;
  else if (w <= 180) pop = 50;
  else if (w <= 280) pop = 60;
  else pop = 75;
  if (model === "Dante") pop = Math.max(40, pop);
  return pop;
}
function parseHiddenKey(key) {
  if (!key || key === "direct") return { mode: 0, l1: 6, l2: 8 };
  const parts = String(key).split(",").map(n => parseInt(n, 10)).filter(n => !isNaN(n) && n >= 1);
  if (parts.length === 0) return { mode: 0, l1: 6, l2: 8 };
  const clamp24 = n => Math.min(24, Math.max(1, n));
  if (parts.length === 1) return { mode: 1, l1: clamp24(parts[0]), l2: 8 };
  return { mode: 2, l1: clamp24(parts[0]), l2: clamp24(parts[1]) };
}
function buildHiddenKey(mode, l1, l2) {
  const m = parseInt(mode, 10) || 0;
  const clamp24 = (n, def) => Math.min(24, Math.max(1, parseInt(n, 10) || def));
  if (m <= 0) return "direct";
  if (m === 1) return String(clamp24(l1, 6));
  return `${clamp24(l1, 12)},${clamp24(l2, 8)}`;
}

const DIRS = [
  { dx: 0, dy: -1 }, // 0 = N
  { dx: 1, dy: 0 },  // 1 = E
  { dx: 0, dy: 1 },  // 2 = S
  { dx: -1, dy: 0 }  // 3 = W
];

const SURFACES = {
  asphalt: { id: "asphalt", name: "Asphalt", color: "#475569", stroke: "#94A3B8", grip: 1.00, speedMult: 1.00, accel: 1.00, brake: 1.00, desc: "Asphalt: Full grip. ถนนปกติ แรงยึดเกาะเต็มที่" },
  dirt:    { id: "dirt",    name: "Dirt",    color: "#92400E", stroke: "#D97706", grip: 0.62, speedMult: 0.92, accel: 0.85, brake: 0.65, desc: "Dirt: Loose ground. แรงยึดเกาะต่ำ รถจะดริฟต์บานออกกว้าง" },
  sand:    { id: "sand",    name: "Sand",    color: "#CA8A04", stroke: "#FDE047", grip: 0.72, speedMult: 0.58, accel: 0.55, brake: 1.15, desc: "Sand: Deep sand. ทรายลึก ชะลอความเร็วรถทุกคันลงอย่างมาก" },
  ice:     { id: "ice",     name: "Ice",     color: "#0284C7", stroke: "#7DD3FC", grip: 0.28, speedMult: 0.95, accel: 0.55, brake: 0.30, desc: "Ice: Almost no grip. แทบไม่มีแรงยึดเกาะ ต้องเบรกแต่เนิ่นๆ และหักพวงมาลัยเบาๆ" },
  rubber:  { id: "rubber",  name: "Rubber",  color: "#6D28D9", stroke: "#C4B5FD", grip: 1.35, speedMult: 0.82, accel: 1.05, brake: 1.25, desc: "Rubber: Sticky. ยึดเกาะโค้งแน่นเป็นพิเศษ แต่ความเร็วปลาย (Top speed) ลดลง" },
  boost:   { id: "boost",   name: "Boost",   color: "#15803D", stroke: "#4ADE80", grip: 1.00, speedMult: 1.35, accel: 1.65, brake: 1.00, desc: "Boost: เร่งดันรถพุ่งไปข้างหน้าทะลุความเร็วปลายปกติ" }
};

const PIECE_CATEGORIES = [
  { title: "จุดเริ่ม/เส้นชัย ทางตรง & โค้งระนาบ (หมุน 4 ทิศ)", ids: ["start", "finish", "straight", "tight", "corner", "sweeper", "hairpin", "sbend_r", "sbend_l"] },
  { title: "เนิน ทางชัน & ลูกระนาด (หมุน 4 ทิศ)", ids: ["bump", "whoops", "hill", "jump", "big_jump", "mountain", "rollers", "plateau"] },
  { title: "ทางม้วน & แพลตฟอร์มไร้กำแพง (หมุน 4 ทิศ)", ids: ["loop_r", "loop_l", "plat_str", "plat_crn"] }
];

// Exact centerline arc lengths (summed as float, then rounded to nearest 10m just like the game!)
const ARC_TIGHT   = (Math.PI * 20) / 2;       // 31.4159m
const ARC_CORNER  = (Math.PI * 60) / 2;       // 94.2478m
const ARC_SWEEPER = (Math.PI * 100) / 2;      // 157.0796m
const ARC_HAIRPIN = Math.PI * 20;             // 62.8319m
const ARC_SBEND   = 2 * 50 * Math.asin(0.8);  // 92.7295m

const PIECES = {
  start:    { id:"start",    name:"Start",           sizeLbl:"1×1", rangeLbl:"20m",    exactLen:20,          w:1, h:1, ports:[[0,0,2],[0,0,0]], kind:"start",    radius:999, angle:0,   wall:true },
  finish:   { id:"finish",   name:"Finish",          sizeLbl:"1×1", rangeLbl:"20m",    exactLen:20,          w:1, h:1, ports:[[0,0,2],[0,0,0]], kind:"finish",   radius:999, angle:0,   wall:true },
  straight: { id:"straight", name:"Straight",        sizeLbl:"1×1", rangeLbl:"40m",    exactLen:40,          w:1, h:1, ports:[[0,0,2],[0,0,0]], kind:"straight", radius:999, angle:0,   wall:true },
  tight:    { id:"tight",    name:"Tight Corner",    sizeLbl:"1×1", rangeLbl:"31.4m",  exactLen:ARC_TIGHT,   w:1, h:1, ports:[[0,0,2],[0,0,1]], kind:"corner",   radius:20,  angle:90,  wall:true },
  corner:   { id:"corner",   name:"Corner",          sizeLbl:"2×2", rangeLbl:"94.2m",  exactLen:ARC_CORNER,  w:2, h:2, ports:[[0,1,2],[1,0,1]], kind:"corner",   radius:60,  angle:90,  wall:true },
  sweeper:  { id:"sweeper",  name:"Sweeper",         sizeLbl:"3×3", rangeLbl:"157.1m", exactLen:ARC_SWEEPER, w:3, h:3, ports:[[0,2,2],[2,0,1]], kind:"corner",   radius:100, angle:90,  wall:true },
  hairpin:  { id:"hairpin",  name:"Hairpin",         sizeLbl:"1×2", rangeLbl:"62.8m",  exactLen:ARC_HAIRPIN, w:2, h:1, ports:[[0,0,2],[1,0,2]], kind:"hairpin",  radius:20,  angle:180, wall:true },
  sbend_r:  { id:"sbend_r",  name:"S-Bend Right",    sizeLbl:"2×2", rangeLbl:"92.7m",  exactLen:ARC_SBEND,   w:2, h:2, ports:[[0,1,2],[1,0,0]], kind:"sbend",    radius:50,  angle:90,  wall:true },
  sbend_l:  { id:"sbend_l",  name:"S-Bend Left",     sizeLbl:"2×2", rangeLbl:"92.7m",  exactLen:ARC_SBEND,   w:2, h:2, ports:[[1,1,2],[0,0,0]], kind:"sbend",    radius:50,  angle:90,  wall:true },

  bump:     { id:"bump",     name:"Bump",            sizeLbl:"1×1", rangeLbl:"40m",    exactLen:40,          w:1, h:1, ports:[[0,0,2],[0,0,0]], kind:"rough",    radius:999, angle:0,   wall:true },
  whoops:   { id:"whoops",   name:"Whoops",          sizeLbl:"1×1", rangeLbl:"40m",    exactLen:40,          w:1, h:1, ports:[[0,0,2],[0,0,0]], kind:"rough",    radius:999, angle:0,   wall:true },
  hill:     { id:"hill",     name:"Hill",            sizeLbl:"2×1", rangeLbl:"80m",    exactLen:80,          w:1, h:2, ports:[[0,1,2],[0,0,0]], kind:"slope",    radius:999, angle:0,   wall:true },
  jump:     { id:"jump",     name:"Jump",            sizeLbl:"1×1", rangeLbl:"40m",    exactLen:40,          w:1, h:1, ports:[[0,0,2],[0,0,0]], kind:"jump",     radius:999, angle:0,   wall:true },
  big_jump: { id:"big_jump", name:"Big Jump",        sizeLbl:"2×1", rangeLbl:"80m",    exactLen:80,          w:1, h:2, ports:[[0,1,2],[0,0,0]], kind:"jump",     radius:999, angle:0,   wall:true },
  mountain: { id:"mountain", name:"Mountain",        sizeLbl:"3×1", rangeLbl:"120m",   exactLen:120,         w:1, h:3, ports:[[0,2,2],[0,0,0]], kind:"slope",    radius:999, angle:0,   wall:true },
  rollers:  { id:"rollers",  name:"Rollers",         sizeLbl:"2×1", rangeLbl:"80m",    exactLen:80,          w:1, h:2, ports:[[0,1,2],[0,0,0]], kind:"rough",    radius:999, angle:0,   wall:true },
  plateau:  { id:"plateau",  name:"Plateau",         sizeLbl:"4×1", rangeLbl:"160m",   exactLen:160,         w:1, h:4, ports:[[0,3,2],[0,0,0]], kind:"slope",    radius:999, angle:0,   wall:true },

  loop_r:   { id:"loop_r",   name:"Loop Right",      sizeLbl:"2×2", rangeLbl:"180m",   exactLen:180,         w:2, h:2, ports:[[0,0,3],[1,1,1]], kind:"loop",     radius:999, angle:0,   wall:true },
  loop_l:   { id:"loop_l",   name:"Loop Left",       sizeLbl:"2×2", rangeLbl:"180m",   exactLen:180,         w:2, h:2, ports:[[0,1,3],[1,0,1]], kind:"loop",     radius:999, angle:0,   wall:true },
  plat_str: { id:"plat_str", name:"Platform Str.",   sizeLbl:"1×1", rangeLbl:"40m",    exactLen:40,          w:1, h:1, ports:[[0,0,2],[0,0,0]], kind:"platform", radius:999, angle:0,   wall:false },
  plat_crn: { id:"plat_crn", name:"Platform Corner", sizeLbl:"1×1", rangeLbl:"31.4m",  exactLen:ARC_TIGHT,   w:1, h:1, ports:[[0,0,2],[0,0,1]], kind:"plat_crn", radius:20,  angle:90,  wall:false }
};

function fmtGameDist(exactMeters) {
  const rounded10 = Math.round(exactMeters / 10) * 10;
  if (rounded10 >= 1000) return `${(rounded10 / 1000).toFixed(2)} km`;
  return `${rounded10} m`;
}

function calcDefaultWrTarget(goldSec) {
  if (!goldSec || goldSec <= 0) return 0;
  const mult = goldSec < 10 ? 0.98 : (goldSec < 20 ? 0.97 : 0.96);
  return Number((goldSec * mult).toFixed(2));
}

// =========================================================================
// 2. 16x16 BLANK GRID BUILDER STATE & GEOMETRY ENGINE
// =========================================================================
let placedPieces = [];
let nextPieceUid = 1;
let currentTool = "place"; // 'place' | 'move' | 'rotate' | 'paint' | 'erase'
let selectedPieceType = "start";
let selectedSurface = "asphalt";
let currentRot = 0;
let hoverCell = null;
let selectedPieceIds = new Set();
let dragMode = null; // null | 'move' | 'marquee'
let dragStartSvg = null;
let dragCurrSvg = null;
let dragAnchorCell = null;
let dragDelta = { dx: 0, dy: 0 };
let dragMovedEnough = false;
let dragShiftHeld = false;
let suppressNextGridClick = false;
let lastGridAnalysis = null;
let customTrackName = "";
let activeSavedTrackId = null;
let trackMedals = { bronze: "", silver: "", gold: "", fastest: "" };
let trackSavedBrains = {}; // { Virgil?: SavedBrainObj, Dante?: SavedBrainObj }
let showParamDescriptions = false;
const DESC_PREF_KEY = "dv_console_show_param_desc";
let showChangedOnly = false;
const CHANGED_ONLY_KEY = "dv_console_changed_only";
let optDrawerOpen = false;
let phaseOverrideOpen = false;

const PARAM_INFO = {
  // REWARDS
  progress:  { label: "Progress",         short: "คะแนนตามระยะทางทุกระยะที่วิ่งไปบนรอบ", detail: "“Points for every bit of the lap the car covers.” — ให้คะแนนตามระยะทางที่วิ่งคืบหน้า ช่วยจูงมือรถตอน Phase 1 ให้วิ่งไปข้างหน้าไม่หยุดนิ่ง พอเข้า Phase 3 ปิดเป็น 0 เพื่อโฟกัสเวลาล้วน" },
  finish:    { label: "Finish bonus",     short: "โบนัสก้อนใหญ่เมื่อวิ่งเข้าเส้นชัย", detail: "“Big bonus for crossing the finish line.” — โบนัสก้อนใหญ่ทันทีที่เข้าเส้นชัย (และจะถูก Wall penalty หักลดลงถ้าชนกำแพง) ช่วยแยกคันที่จบออกจากคันที่ตก/ชนกลางทาง" },
  lap:       { label: "Lap time",         short: "รางวัลเมื่อจบเร็วกว่า Time Limit (ตัวหลัก)", detail: "“Rewards finishing well under the time limit.” — หัวใจหลักของการล่าสถิติ ยิ่งทำเวลาต่ำกว่าลิมิตมาก คะแนนยิ่งพุ่ง (ตั้ง 10 เสมอเพื่อเป็นเป้าหมายหลัก)" },
  speed:     { label: "Speed",            short: "รางวัลตามความเร็วเฉลี่ยตลอดการวิ่ง", detail: "“Rewards a high average speed.” — กระตุ้นให้รถกล้าเหยียบคันเร่งเต็มหลอดช่วงเปิดหัวหรือเข้า Loop แต่ช่วงบีบโค้ง/Phase 3 ควรลดหรือปิดเป็น 0 เพื่อไม่ให้รถพุ่งชนแทนที่จะเบรก" },
  survival:  { label: "Survival",         short: "รางวัลตามเวลาที่ขับอยู่ได้นานก่อนยอมแพ้", detail: "“Rewards driving for longer before giving up.” — ควรปิดเป็น 0 แทบทุกกรณี เพราะถ้าเปิดไว้ AI จะจงใจขับคลานช้าๆ เพื่อยืดเวลาปั๊มคะแนนก่อนจบ" },
  // PENALTIES
  smooth:    { label: "Smooth steering",  short: "หักคะแนนเมื่อหักพวงมาลัยกระตุก/ส่ายไปมา", detail: "“Penalty for jerky, nervous steering.” — ลดอาการพวงมาลัยสะบัด/โยกแก้โค้ง (Scrub) และจำเป็นบนพื้น Ice หรือทางขรุขระ แต่ถ้าตั้งสูงไปในสนามเรียบรถจะหักเข้าโค้งช้า" },
  center:    { label: "Stay centered",    short: "หักคะแนนเมื่อเบี่ยงห่างจากเส้นกลางถนน", detail: "“Penalty for drifting away from the center line.” — ใช้ช่วยดัดรถให้ตรงในสนามทางตรงล้วนช่วงแรก แต่สนามมีโค้งต้องปิดเป็น 0 เพราะไลน์เร็วที่สุดต้องชิดขอบใน (Apex)" },
  wall:      { label: "Wall penalty",     short: "หักคะแนนเมื่อชนกำแพงจริง + หักลด Finish bonus (ชนแรงโดนหนัก)", detail: "“Wall hits cost points and shrink the bonus for a finished lap. Harder hits cost more.” — หักเฉพาะตอนชนกำแพงจริง (ไม่หักตอนแค่เฉียด!) และยิ่งชนแรงยิ่งหักลดโบนัสเข้าเส้นชัยหนัก ตั้ง 1.0–1.5 ช่วงเปิดหัว/เบรกหนัก และ 0.5 ใน Phase 3" },
  road:      { label: "Stay on the road", short: "บวกเวลาต่อรอบหลอก (+X วิ) ทุกวินาทีที่วิ่งลงแถบข้างถนน", detail: "“Every second on the strip beside the road counts as this many extra seconds of lap time.” — ทุก 1 วิที่ล้อลงแถบข้างถนน (ไหล่ทาง/Curb Strip) จะถูกบวกเวลาต่อรอบเพิ่ม X วิในคะแนนฟิตเนส! เปิด (0.5–2.0) ในสนามแพลตฟอร์มไร้กำแพงหรือดัดไม่ให้บานลงไหล่ทาง แต่ใน Phase 3 สนามมีกำแพงควรปิดเป็น 0 เพื่อไม่ให้โดนบวกเวลาหลอกตอนตัดขอบใน" },
  // EVOLUTION
  elites:    { label: "Elites",           short: "จำนวนคันแชมป์ที่ก๊อปข้ามรุ่นเหมือนเดิม 100%", detail: "“Best cars copied unchanged, so good drivers are never lost.” — เก็บรถที่เก่งสุดไว้โดยไม่สุ่มแก้ (Virgil ใช้ 1 เพื่อทุ่มลูกหลานลองสูตรใหม่ ส่วน Dante ใช้ 2–3 เพื่อกันลืมสนามเก่า)" },
  rate:      { label: "Mutation rate",    short: "สัดส่วน % ของ Weights ที่ถูกเปลี่ยนในลูกแต่ละคัน", detail: "“Share of weights that change in each child.” — ยิ่งสูงยิ่งสุ่มแก้หลายเส้นพร้อมกัน (Phase 1 สูงเพื่อหาทางรอด, Phase 3 ต่ำให้ขยับเฉลี่ยแค่ ~1–2 เส้น/คัน เพื่อไม่ให้ไลน์เดิมพัง)" },
  strength:  { label: "Mutation strength",short: "ระยะก้าวที่ Weight แต่ละเส้นขยับ (กว้าง=สำรวจ / แคบ=ขัดละเอียด)", detail: "“How far a changed weight moves. Big steps explore, small steps fine-tune.” — 0.14–0.16 กระโดดแรงหาไลน์ใหม่, 0.03–0.05 ขยับแผ่วๆ รีดเสี้ยววินาที, Shock เร่งชั่วคราวเพื่อหลุดหลุม" },
  crossover: { label: "Crossover",        short: "สัดส่วน % ของลูกหลานที่ผสมสมองจากพ่อแม่ 2 คัน", detail: "“Share of children that mix the brains of two parents.” — ช่วยรวมจุดเด่นช่วงเปิดหัว (10–15%) แต่ใน Phase 3 ของสมองเล็กควรปิดเป็น 0% เพราะการผ่าผสมสมองที่จูนเป๊ะแล้วมักทำให้ไลน์พัง" }
};

const BRAIN_GLOSSARY = [
  { name: "Rays (Distance Rays)", desc: "“Distance sensors that measure how far away the wall is.” — จำนวนเส้นเลเซอร์วัดระยะห่างกำแพงข้างหน้า โค้งเดียวใช้ 5 เส้น โค้งซับซ้อน/ความเร็วสูง/สลับซ้ายขวาใช้ 7–9 เส้น" },
  { name: "Field of view (°)", desc: "“How wide the rays fan out in front of the car.” — มุมแผ่ของเส้นเลเซอร์หน้ารถ โค้ง 90° ความเร็วสูงหรือสลับซ้าย-ขวาใช้ 115° เพื่อให้เห็นขอบในตอนพับเข้า Apex ส่วนหักศอกหรือพื้นน้ำแข็ง/ดินเปิด 120°–135°" },
  { name: "Range (studs)", desc: "“How far each ray can see, in studs.” — ระยะมองเห็นไกลสุดของแต่ละเส้น (1 stud = 0.28 m • 1 ช่องกริด 40m ≈ 143 studs) เช่น 260 studs ≈ 73m (~1.8 ช่อง), 300 studs ≈ 84m (~2.1 ช่อง) หากระยะเบรก+ตั้งลำเกิน 84m ให้ดัน Range สุดที่ 300 และใช้ Curve Preview ช่วยมองไกลกว่า Ray" },
  { name: "Curve Preview", desc: "จำนวนจุดล่วงหน้าที่บอกความโค้งของสนามข้างหน้า (0–3) ช่วยให้รถเตรียมเบรกและวางไลน์ก่อนถึงโค้ง" },
  { name: "Speed (1 input)", desc: "“The car knows how fast it is going.” — รับรู้ความเร็วปัจจุบันของรถ จำเป็นสำหรับจุดเบรก, ทางม้วน (Loop), และสนามที่มีหลายโค้งความเร็วต่างกัน" },
  { name: "Steering (1 input)", desc: "“The car feels its current steering angle.” — รับรู้มุมพวงมาลัยที่หักอยู่ ช่วยลดอาการโยกแก้โค้ง (Scrub) และสลับโค้งซ้าย-ขวาได้นิ่งขึ้น" },
  { name: "Slip (1 input)", desc: "“The car feels how far it is sliding sideways. Helps it learn to drift.” — รับรู้ระยะสไลด์ออกด้านข้าง ใช้เฉพาะพื้นลื่น (Ice และ Dirt) ส่วนบน Asphalt/Rubber รถไม่สไลด์ ควรปิด OFF เพื่อไม่ให้เปลือง Weight เปล่า" },
  { name: "Track position (2 inputs)", desc: "“Distance to the center line and angle to the road.” — รับรู้ระยะห่างจากเส้นกลางถนน + มุมเอียงรถเทียบแนวถนน (เป็นค่ากลางที่ไม่ยึดติดสนาม! ช่วยมากกับ Dante ข้ามสนาม, แพลตฟอร์มไร้กำแพง, ดริฟต์, เนินกระโดด และหักศอก)" },
  { name: "Hidden Layers & Neurons (1–24)", desc: "“More layers can learn trickier driving, but learn more slowly. More neurons can hold more ideas about driving.” — ปรับได้ 1–24 นิวรอนทั้ง 2 เลเยอร์: DIRECT (None) ไวสุด • STANDARD (1 layer) ทำไลน์ Non-linear ได้ดี • DEEP (2 layers) ท่ายาก/จำหลายสนาม (ยิ่ง Weights เยอะยิ่งควรรอให้ Max Pop ตามเลเวลสูงพอเพื่อให้เทรนไม่อืด)" }
];
const UNDO_SNAPSHOT_KEY = "dv_console_undo_snapshot";
const LOSSLESS_SCHEMA   = "dv-console-lossless-v1";
let jcScope = "workspace";
let jcSingleTrialId = null;
let jcImportMode = "merge"; // 'merge' | 'replace'
let lastInMemoryUndo = null;
let lastWrAnalytics = null;
// Permanent patch-proof keys (never change across future updates!)
const SAVED_TRACKS_KEY = "dv_console_saved_tracks";
const DRAFT_STATE_KEY  = "dv_console_active_draft";
const LOG_KEY_PREFIX   = "dv_console_log_";
const ARCHIVE_KEY_PREFIX = "dv_console_trials_";
const OPT_PREF_KEY     = "dv_console_opt_enabled";
const OVERLAY_PREF_KEY = "dv_console_chart_overlay";
const CHART_SCALE_PREF_KEY = "dv_console_chart_scale";
let onlineOptEnabled = true;
let chartOverlayEnabled = true;
let chartScaleMode = "auto"; // "auto" | "broken" (Type 1: 4 medals broken axis) | "zoom" (Type 2: WR ultra-zoom)
let lastBayesianCands = [];
let trialsSortMode = "chrono"; // "chrono" (#1->#N) | "pb" (fastest first)
const TRIALS_SORT_PREF_KEY = "dv_console_trials_sort";
const GIST_CFG_KEY     = "dv_console_gist_cfg";
const GIST_FILENAME    = "dv_tuning_console_data.json";

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// =========================================================================
// RELEASE 3.0: 100% LOSSLESS JSON ENGINE (6 SCOPES + CHECKSUM + AUTO-DETECT
// UNIVERSAL IMPORTER + AUTO-UNDO SAFETY SNAPSHOT)
// =========================================================================
function computeJsonChecksum(str) {
  let h = 0x811c9dc5;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function wrapLosslessJson(kind, dataObj) {
  const canonical = JSON.stringify(dataObj);
  return {
    schema: LOSSLESS_SCHEMA,
    appVersion: APP_VERSION,
    kind,
    exportedAt: new Date().toISOString(),
    checksum: computeJsonChecksum(canonical),
    data: dataObj
  };
}

function collectPrefsObj() {
  return {
    userLevelPop: getUserLevelPop(),
    onlineOptEnabled: !!onlineOptEnabled,
    chartOverlayEnabled: !!chartOverlayEnabled,
    chartScaleMode: ["auto", "broken", "zoom"].includes(chartScaleMode) ? chartScaleMode : "auto",
    trialsSortMode: trialsSortMode === "pb" ? "pb" : "chrono",
    showParamDescriptions: !!showParamDescriptions,
    showChangedOnly: !!showChangedOnly
  };
}

function applyPrefsObj(prefs) {
  if (!prefs || typeof prefs !== "object") return;
  if (prefs.userLevelPop > 0) saveUserLevelPop(prefs.userLevelPop);
  if (typeof prefs.onlineOptEnabled === "boolean") {
    onlineOptEnabled = prefs.onlineOptEnabled;
    safeSetStorage(OPT_PREF_KEY, onlineOptEnabled ? "1" : "0");
  }
  if (typeof prefs.chartOverlayEnabled === "boolean") {
    chartOverlayEnabled = prefs.chartOverlayEnabled;
    safeSetStorage(OVERLAY_PREF_KEY, chartOverlayEnabled ? "1" : "0");
  }
  if (prefs.chartScaleMode === "auto" || prefs.chartScaleMode === "broken" || prefs.chartScaleMode === "zoom") {
    chartScaleMode = prefs.chartScaleMode;
    safeSetStorage(CHART_SCALE_PREF_KEY, chartScaleMode);
  }
  if (prefs.trialsSortMode === "pb" || prefs.trialsSortMode === "chrono") {
    trialsSortMode = prefs.trialsSortMode;
    safeSetStorage(TRIALS_SORT_PREF_KEY, trialsSortMode);
  }
  if (typeof prefs.showParamDescriptions === "boolean") {
    showParamDescriptions = prefs.showParamDescriptions;
    safeSetStorage(DESC_PREF_KEY, showParamDescriptions ? "1" : "0");
    applyParamDescUi();
  }
  if (typeof prefs.showChangedOnly === "boolean") {
    showChangedOnly = prefs.showChangedOnly;
    safeSetStorage(CHANGED_ONLY_KEY, showChangedOnly ? "1" : "0");
    applyChangedOnlyUi();
  }
}

function buildFullWorkspaceData() {
  const tracks = loadSavedTracks();
  const logs = {};
  const trials = {};
  tracks.forEach(t => {
    const l = loadLogsForId(t.id);
    if (l.length > 0) logs[t.id] = l;
    const tr = loadTrialsForId(t.id);
    if (tr.length > 0) trials[t.id] = tr;
  });
  const draftLogs = loadLogsForId("draft");
  if (draftLogs.length > 0) logs["draft"] = draftLogs;
  const draftTrials = loadTrialsForId("draft");
  if (draftTrials.length > 0) trials["draft"] = draftTrials;
  const draftRaw = safeGetStorage(DRAFT_STATE_KEY);
  let draftObj = null;
  try { draftObj = draftRaw ? JSON.parse(draftRaw) : null; } catch {}
  return {
    prefs: collectPrefsObj(),
    activeSavedTrackId,
    draft: draftObj,
    tracks,
    logs,
    trials
  };
}

function buildSingleTrackLosslessData() {
  const a = lastGridAnalysis || analyzeGridTrack();
  const tid = activeSavedTrackId || "draft";
  const savedObj = activeSavedTrackId ? loadSavedTracks().find(t => t.id === activeSavedTrackId) : null;
  const trackRecord = {
    id: tid,
    name: (customTrackName || (savedObj && savedObj.name) || "Custom Track").trim(),
    updatedAt: new Date().toISOString(),
    cols: GRID_COLS,
    rows: GRID_ROWS,
    pieces: placedPieces.map(({ t, x, y, r, s }) => ({ t, x, y, r, s })),
    medals: { ...trackMedals },
    savedBrains: JSON.parse(JSON.stringify(trackSavedBrains || {})),
    consoleState: getConsoleInputsObj(),
    summary: {
      mode: a.valid ? a.mode : "Draft",
      distStr: a.valid ? a.distStr : "0 m",
      pieceCount: placedPieces.length,
      estWeights: a.valid ? a.brain.estWeights : 0,
      archetypeLabel: a.valid ? a.archetype.label : "-"
    }
  };
  return {
    userLevelPop: getUserLevelPop(),
    track: trackRecord,
    logs: loadLogsForId(tid),
    trials: loadTrialsForId(tid)
  };
}

function buildActiveRunLosslessData() {
  const r = lastRec || computeRecommendation();
  const tid = r.track.id;
  const allLogs = loadLogsForId(tid);
  return {
    trackId: tid,
    trackName: r.track.name,
    model: currentModel,
    userLevelPop: getUserLevelPop(),
    actualBrain: getEffectiveActualBrain(r.track, currentModel),
    consoleState: getConsoleInputsObj(),
    logs: allLogs
  };
}

function buildTrialArchiveLosslessData() {
  const r = lastRec || computeRecommendation();
  const tid = r.track.id;
  return {
    trackId: tid,
    trackName: r.track.name,
    model: currentModel,
    userLevelPop: getUserLevelPop(),
    trials: loadTrialsForId(tid)
  };
}

function buildSingleTrialLosslessData(trialId) {
  const r = lastRec || computeRecommendation();
  const tid = r.track.id;
  const tr = loadTrialsForId(tid).find(x => x.id === trialId) || null;
  return {
    trackId: tid,
    trackName: r.track.name,
    trial: tr
  };
}

function buildDantePackLosslessData() {
  const tracks = loadSavedTracks();
  const danteLogs = {};
  const danteTrials = {};
  tracks.forEach(t => {
    const dl = loadLogsForId(t.id).filter(l => (l.model || "Virgil") === "Dante");
    if (dl.length > 0) danteLogs[t.id] = dl;
    const dt = loadTrialsForId(t.id).filter(tr => (tr.model || "Virgil") === "Dante");
    if (dt.length > 0) danteTrials[t.id] = dt;
  });
  const p = analyzeTrackPortfolio();
  return {
    userLevelPop: getUserLevelPop(),
    danteMasterBrain: p.danteBrain,
    tracks,
    logs: danteLogs,
    trials: danteTrials
  };
}

function saveUndoSnapshot(label) {
  try {
    const snap = {
      label: String(label || "ก่อนเปลี่ยนแปลง"),
      savedAt: new Date().toISOString(),
      envelope: wrapLosslessJson("workspace", buildFullWorkspaceData())
    };
    lastInMemoryUndo = snap;
    safeSetStorage(UNDO_SNAPSHOT_KEY, JSON.stringify(snap));
    renderUndoUi();
  } catch {}
}

function getLatestUndoSnapshot() {
  if (lastInMemoryUndo && lastInMemoryUndo.envelope) return lastInMemoryUndo;
  try {
    const raw = safeGetStorage(UNDO_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.envelope) return parsed;
  } catch {}
  return null;
}

function renderUndoUi() {
  const snap = getLatestUndoSnapshot();
  const pill = document.getElementById("undoPillBtn");
  const strip = document.getElementById("jcUndoStrip");
  const txt = document.getElementById("jcUndoText");
  if (!snap) {
    if (pill) pill.classList.remove("show");
    if (strip) strip.classList.remove("show");
    return;
  }
  const tStr = snap.savedAt ? new Date(snap.savedAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }) : "";
  if (pill) {
    pill.classList.add("show");
    pill.title = `กู้คืน: ${snap.label} (${tStr})`;
  }
  if (strip && txt) {
    strip.classList.add("show");
    txt.textContent = `↩️ Safety Undo ล่าสุด: ${snap.label}${tStr ? ` (${tStr})` : ""}`;
  }
}

function restoreLastUndoSnapshot() {
  const snap = getLatestUndoSnapshot();
  if (!snap || !snap.envelope) {
    showToast("ไม่มีข้อมูล Undo ให้กู้คืน");
    return;
  }
  if (!window.confirm(`กู้คืนข้อมูลกลับไปตอน "${snap.label}" ใช่หรือไม่?`)) return;
  restoreWorkspaceData(snap.envelope.data, "replace");
  safeRemoveStorage(UNDO_SNAPSHOT_KEY);
  lastInMemoryUndo = null;
  renderUndoUi();
  showToast(`↩️ กู้คืน "${snap.label}" สำเร็จ 100%!`);
  scheduleGistAutoSync();
}

function openJsonCenter(scope, singleTrialId) {
  const panel = document.getElementById("jsonCenterPanel");
  if (!panel) return;
  jcSingleTrialId = singleTrialId || null;
  panel.classList.add("open");
  setJsonCenterScope(scope || "workspace");
  renderUndoUi();
  if (panel.scrollIntoView) panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function closeJsonCenter() {
  const panel = document.getElementById("jsonCenterPanel");
  if (panel) panel.classList.remove("open");
}

function setJsonImportMode(mode) {
  jcImportMode = mode === "replace" ? "replace" : "merge";
  const mBtn = document.getElementById("jcModeMerge");
  const rBtn = document.getElementById("jcModeReplace");
  if (mBtn) mBtn.classList.toggle("active", jcImportMode === "merge");
  if (rBtn) rBtn.classList.toggle("active", jcImportMode === "replace");
}

function setJsonCenterScope(scope) {
  jcScope = scope || "workspace";
  const singleTab = document.getElementById("jcTab_single_trial");
  if (singleTab) singleTab.style.display = (jcScope === "single_trial" && jcSingleTrialId) ? "inline-block" : "none";
  ["workspace", "track", "active_run", "trial_archive", "dante_pack", "single_trial"].forEach(k => {
    const el = document.getElementById("jcTab_" + k);
    if (el) el.classList.toggle("active", k === jcScope);
  });

  let payload;
  if (jcScope === "track") payload = wrapLosslessJson("track", buildSingleTrackLosslessData());
  else if (jcScope === "active_run") payload = wrapLosslessJson("active_run", buildActiveRunLosslessData());
  else if (jcScope === "trial_archive") payload = wrapLosslessJson("trial_archive", buildTrialArchiveLosslessData());
  else if (jcScope === "dante_pack") payload = wrapLosslessJson("dante_pack", buildDantePackLosslessData());
  else if (jcScope === "single_trial" && jcSingleTrialId) payload = wrapLosslessJson("single_trial", buildSingleTrialLosslessData(jcSingleTrialId));
  else payload = wrapLosslessJson("workspace", buildFullWorkspaceData());

  const ta = document.getElementById("jcText");
  if (ta) ta.value = JSON.stringify(payload, null, 2);
  inspectJsonCenterTextarea();
}

function detectAndValidateJsonPayload(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return { ok: false, status: "warn", summary: "ช่อง JSON ว่างอยู่ — กดเลือกแท็บด้านบนเพื่อ Export หรือวาง JSON เพื่อนำเข้า", meta: "0 KB" };
  let parsed;
  try { parsed = JSON.parse(text); } catch {
    return { ok: false, status: "err", summary: "❌ รูปแบบ JSON ไม่ถูกต้อง (Parse Error)", meta: `${(text.length / 1024).toFixed(1)} KB` };
  }
  const sizeKb = `${(text.length / 1024).toFixed(1)} KB`;

  // Check Lossless v1 Envelope
  if (parsed && parsed.schema === LOSSLESS_SCHEMA && parsed.kind && parsed.data) {
    const calcHash = computeJsonChecksum(JSON.stringify(parsed.data));
    const hashOk = !parsed.checksum || parsed.checksum === calcHash;
    const hashTag = hashOk ? `Checksum OK (${calcHash})` : `⚠️ Checksum ถูกแก้ไขมือ`;
    const d = parsed.data;
    if (parsed.kind === "workspace") {
      const tCnt = Array.isArray(d.tracks) ? d.tracks.length : 0;
      const lCnt = d.logs ? Object.values(d.logs).reduce((a, x) => a + (Array.isArray(x) ? x.length : 0), 0) : 0;
      const trCnt = d.trials ? Object.values(d.trials).reduce((a, x) => a + (Array.isArray(x) ? x.length : 0), 0) : 0;
      return { ok: true, kind: "workspace", parsed, data: d, status: hashOk ? "ok" : "warn", summary: `📦 Full Workspace (${tCnt} สนาม • ${lCnt} Log • ${trCnt} สมองใน Lab • Lossless 100%)`, meta: `${sizeKb} • ${hashTag}` };
    }
    if (parsed.kind === "track" && d.track) {
      const lCnt = Array.isArray(d.logs) ? d.logs.length : 0;
      const trCnt = Array.isArray(d.trials) ? d.trials.length : 0;
      return { ok: true, kind: "track", parsed, data: d, status: hashOk ? "ok" : "warn", summary: `🏁 สนาม "${d.track.name || "Untitled"}" (${(d.track.pieces || []).length} ชิ้น • ${lCnt} Log • ${trCnt} สมองใน Lab)`, meta: `${sizeKb} • ${hashTag}` };
    }
    if (parsed.kind === "active_run") {
      const lCnt = Array.isArray(d.logs) ? d.logs.length : 0;
      return { ok: true, kind: "active_run", parsed, data: d, status: hashOk ? "ok" : "warn", summary: `📜 Active Run Log "${d.trackName || "-"}" (${d.model || "Virgil"} • ${lCnt} รอบ + สมองจริง)`, meta: `${sizeKb} • ${hashTag}` };
    }
    if (parsed.kind === "trial_archive") {
      const trCnt = Array.isArray(d.trials) ? d.trials.length : 0;
      return { ok: true, kind: "trial_archive", parsed, data: d, status: hashOk ? "ok" : "warn", summary: `🧪 คลังทดลอง Lab "${d.trackName || "-"}" (${trCnt} สมอง • พร้อม rawLogs)`, meta: `${sizeKb} • ${hashTag}` };
    }
    if (parsed.kind === "single_trial" && d.trial) {
      const w = (d.trial.brain && d.trial.brain.weights) || 0;
      return { ok: true, kind: "single_trial", parsed, data: d, status: hashOk ? "ok" : "warn", summary: `🧬 สมองเดี่ยว ${w}w (PB ${d.trial.pb ? fmtTime(d.trial.pb) : "DNF"} • ${(d.trial.rawLogs || d.trial.points || []).length} จุด)`, meta: `${sizeKb} • ${hashTag}` };
    }
    if (parsed.kind === "dante_pack") {
      const tCnt = Array.isArray(d.tracks) ? d.tracks.length : 0;
      const lCnt = d.logs ? Object.values(d.logs).reduce((a, x) => a + (Array.isArray(x) ? x.length : 0), 0) : 0;
      return { ok: true, kind: "dante_pack", parsed, data: d, status: hashOk ? "ok" : "warn", summary: `🧠 Dante Multi-Track Pack (${tCnt} สนาม • ${lCnt} Dante Logs)`, meta: `${sizeKb} • ${hashTag}` };
    }
  }

  // Backward compatibility with legacy v1.x / v2.x JSON exports!
  if (parsed && Array.isArray(parsed.tracks)) {
    const lCnt = parsed.logs ? Object.values(parsed.logs).reduce((a, x) => a + (Array.isArray(x) ? x.length : 0), 0) : 0;
    const trCnt = parsed.trials ? Object.values(parsed.trials).reduce((a, x) => a + (Array.isArray(x) ? x.length : 0), 0) : 0;
    return { ok: true, kind: "legacy_library", parsed, data: parsed, status: "ok", summary: `📦 Legacy Backup (${parsed.tracks.length} สนาม • ${lCnt} Log • ${trCnt} สมองใน Lab)`, meta: `${sizeKb} • v${parsed.version || "2.x"}` };
  }
  if (parsed && Array.isArray(parsed.pieces)) {
    return { ok: true, kind: "legacy_track", parsed, data: parsed, status: "ok", summary: `🏁 Legacy Single Track "${parsed.name || "Untitled"}" (${parsed.pieces.length} ชิ้น)`, meta: `${sizeKb} • v${parsed.version || "2.x"}` };
  }
  return { ok: false, status: "err", summary: "❌ ไม่รู้จักโครงสร้างไฟล์ JSON นี้", meta: sizeKb };
}

function inspectJsonCenterTextarea() {
  const ta = document.getElementById("jcText");
  const strip = document.getElementById("jcInspectStrip");
  const txt = document.getElementById("jcInspectText");
  const meta = document.getElementById("jcInspectMeta");
  if (!ta || !strip || !txt || !meta) return;
  const res = detectAndValidateJsonPayload(ta.value);
  strip.className = `jc-inspect-strip ${res.status}`;
  txt.textContent = res.summary;
  meta.textContent = res.meta;
}

function copyJsonCenterText() {
  const ta = document.getElementById("jcText");
  if (!ta || !ta.value.trim()) { showToast("ไม่มีข้อมูล JSON ให้คัดลอก"); return; }
  copyText(ta.value, "📋 คัดลอก Lossless JSON แล้ว!");
}

function downloadJsonCenterFile() {
  const ta = document.getElementById("jcText");
  if (!ta || !ta.value.trim()) { showToast("ไม่มีข้อมูล JSON ให้ดาวน์โหลด"); return; }
  const safeName = (customTrackName || "track").replace(/[^a-zA-Z0-9ก-๙_-]+/g, "_");
  const dateStr = new Date().toISOString().slice(0, 10);
  const fnameMap = {
    workspace: `dv_workspace_lossless_${dateStr}.json`,
    track: `${safeName}_full_track_${dateStr}.json`,
    active_run: `${safeName}_${currentModel}_runlog_${dateStr}.json`,
    trial_archive: `${safeName}_${currentModel}_lab_archive_${dateStr}.json`,
    single_trial: `${safeName}_${currentModel}_trial_${dateStr}.json`,
    dante_pack: `dante_pack_lossless_${dateStr}.json`
  };
  const fname = fnameMap[jcScope] || `dv_backup_${dateStr}.json`;
  const blob = new Blob([ta.value], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fname;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`📥 ดาวน์โหลด ${fname} (Lossless 100%) แล้ว!`);
}

function handleJsonCenterFileUpload(evt) {
  const file = evt.target.files && evt.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const ta = document.getElementById("jcText");
    if (ta) ta.value = String(reader.result || "");
    inspectJsonCenterTextarea();
    showToast(`📂 โหลดไฟล์ "${file.name}" แล้ว — กดปุ่ม "✅ นำเข้าข้อมูลจาก JSON นี้" เพื่อยืนยัน`);
  };
  reader.readAsText(file);
  evt.target.value = "";
}

function mergeLogsSmart(localArr, remoteArr) {
  const byKey = new Map();
  (localArr || []).forEach(x => byKey.set(`${x.gen}|${x.model || "Virgil"}`, x));
  (remoteArr || []).forEach(x => byKey.set(`${x.gen}|${x.model || "Virgil"}`, x));
  return Array.from(byKey.values()).sort((a, b) => a.gen - b.gen);
}

function restoreWorkspaceData(d, mode) {
  const isReplace = mode === "replace";
  if (isReplace) {
    const oldSaved = loadSavedTracks();
    oldSaved.forEach(t => {
      safeRemoveStorage(getLogKeyForId(t.id));
      safeRemoveStorage(getArchiveKeyForId(t.id));
    });
    safeRemoveStorage(getLogKeyForId("draft"));
    safeRemoveStorage(getArchiveKeyForId("draft"));
  }

  if (d.prefs) applyPrefsObj(d.prefs);
  else if (d.userLevelPop > 0) saveUserLevelPop(d.userLevelPop);

  const incoming = Array.isArray(d.tracks) ? d.tracks : [];
  const existing = isReplace ? [] : loadSavedTracks();
  const byId = new Map();
  existing.forEach(t => byId.set(t.id, t));
  incoming.forEach(t => {
    if (!t || !Array.isArray(t.pieces)) return;
    const tid = t.id || `trk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    byId.set(tid, {
      id: tid,
      name: String(t.name || "Untitled Track"),
      updatedAt: t.updatedAt || new Date().toISOString(),
      pieces: t.pieces.filter(it => PIECES[it.t]).slice(0, MAX_PIECES),
      medals: {
        bronze: (t.medals && t.medals.bronze) || "",
        silver: (t.medals && t.medals.silver) || "",
        gold: (t.medals && t.medals.gold) || "",
        fastest: (t.medals && t.medals.fastest) || ""
      },
      savedBrains: (t.savedBrains && typeof t.savedBrains === "object") ? JSON.parse(JSON.stringify(t.savedBrains)) : {},
      consoleState: t.consoleState ? JSON.parse(JSON.stringify(t.consoleState)) : null,
      summary: t.summary || {}
    });
  });
  const mergedTracks = Array.from(byId.values());
  writeSavedTracks(mergedTracks);

  if (d.logs && typeof d.logs === "object") {
    Object.entries(d.logs).forEach(([tid, arr]) => {
      if (!Array.isArray(arr)) return;
      if (isReplace) saveLogsForId(tid, arr);
      else saveLogsForId(tid, mergeLogsSmart(loadLogsForId(tid), arr));
    });
  }
  if (d.trials && typeof d.trials === "object") {
    Object.entries(d.trials).forEach(([tid, arr]) => {
      if (!Array.isArray(arr)) return;
      if (isReplace) saveTrialsForId(tid, arr);
      else mergeTrialsForId(tid, arr);
    });
  }
  if (d.draft && (isReplace || placedPieces.length === 0)) {
    safeSetStorage(DRAFT_STATE_KEY, JSON.stringify(d.draft));
  }

  if (d.activeSavedTrackId && mergedTracks.some(t => t.id === d.activeSavedTrackId)) {
    loadSavedTrackById(d.activeSavedTrackId, true);
  } else if (mergedTracks.length > 0 && (isReplace || !activeSavedTrackId)) {
    loadSavedTrackById(mergedTracks[0].id, true);
  } else {
    loadDraftState();
    renderSavedTracks();
    refreshConsoleTrackDropdown();
    renderGrid();
    updateConsole();
  }
  if (document.getElementById("viewHub") && document.getElementById("viewHub").classList.contains("active")) renderDanteHub();
  return mergedTracks.length;
}

function executeUniversalJsonImport() {
  const ta = document.getElementById("jcText");
  if (!ta) return;
  const info = detectAndValidateJsonPayload(ta.value);
  if (!info.ok) {
    showToast(info.summary || "JSON ไม่ถูกต้อง");
    return;
  }

  const isReplace = jcImportMode === "replace";
  if (isReplace && (info.kind === "workspace" || info.kind === "legacy_library")) {
    if (!window.confirm("โหมด Replace จะแทนที่สนาม/Log/Lab ในเครื่องทั้งหมดด้วยไฟล์นี้ (สำรอง Undo ไว้ให้ก่อน) — ยืนยันหรือไม่?")) return;
  }
  saveUndoSnapshot(`ก่อน Import JSON (${info.kind})`);

  const d = info.data;
  if (info.kind === "workspace" || info.kind === "legacy_library") {
    const cnt = restoreWorkspaceData(d, jcImportMode);
    closeJsonCenter();
    showToast(`✅ นำเข้า Full Workspace สำเร็จ (${cnt} สนาม • Lossless 100%)`);
    scheduleGistAutoSync();
    return;
  }

  if (info.kind === "track" && d.track) {
    if (d.userLevelPop > 0 && d.userLevelPop > getUserLevelPop()) saveUserLevelPop(d.userLevelPop);
    const trk = d.track;
    const tid = (trk.id && trk.id !== "draft") ? trk.id : `trk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const saved = loadSavedTracks();
    const record = {
      id: tid,
      name: String(trk.name || "Imported Track"),
      updatedAt: trk.updatedAt || new Date().toISOString(),
      pieces: (trk.pieces || []).filter(it => PIECES[it.t]).slice(0, MAX_PIECES),
      medals: {
        bronze: (trk.medals && trk.medals.bronze) || "",
        silver: (trk.medals && trk.medals.silver) || "",
        gold: (trk.medals && trk.medals.gold) || "",
        fastest: (trk.medals && trk.medals.fastest) || ""
      },
      savedBrains: (trk.savedBrains && typeof trk.savedBrains === "object") ? JSON.parse(JSON.stringify(trk.savedBrains)) : {},
      consoleState: trk.consoleState ? JSON.parse(JSON.stringify(trk.consoleState)) : null,
      summary: trk.summary || {}
    };
    const idx = saved.findIndex(x => x.id === tid);
    if (idx !== -1) saved[idx] = record;
    else saved.unshift(record);
    writeSavedTracks(saved);

    if (Array.isArray(d.logs)) {
      if (isReplace) saveLogsForId(tid, d.logs);
      else saveLogsForId(tid, mergeLogsSmart(loadLogsForId(tid), d.logs));
    }
    if (Array.isArray(d.trials)) {
      if (isReplace) saveTrialsForId(tid, d.trials);
      else mergeTrialsForId(tid, d.trials);
    }
    loadSavedTrackById(tid, true);
    closeJsonCenter();
    showToast(`✅ นำเข้าสนาม "${record.name}" ครบชุด (+${(d.logs || []).length} Log, +${(d.trials || []).length} Lab) แล้ว!`);
    scheduleGistAutoSync();
    return;
  }

  if (info.kind === "active_run") {
    const r = lastRec || computeRecommendation();
    const tid = (d.trackId && loadSavedTracks().some(t => t.id === d.trackId)) ? d.trackId : r.track.id;
    if (tid !== r.track.id && tid !== "draft") loadSavedTrackById(tid, true);
    if (d.userLevelPop > 0 && d.userLevelPop > getUserLevelPop()) saveUserLevelPop(d.userLevelPop);
    if (Array.isArray(d.logs)) {
      if (isReplace) saveLogsForId(tid, d.logs);
      else saveLogsForId(tid, mergeLogsSmart(loadLogsForId(tid), d.logs));
    }
    if (d.consoleState) applyConsoleInputsUI(d.consoleState);
    if (d.actualBrain) applyBrainSpecToConsole(d.actualBrain, "โหลด Active Run + สมองจริงแล้ว");
    hydrateCoachFromModelLogs(tid, d.model || currentModel);
    saveDraftState();
    updateConsole();
    closeJsonCenter();
    showToast(`✅ กู้คืน Active Run Log (${(d.logs || []).length} รอบ) เรียบร้อย!`);
    scheduleGistAutoSync();
    return;
  }

  if (info.kind === "trial_archive") {
    const r = lastRec || computeRecommendation();
    const tid = (d.trackId && loadSavedTracks().some(t => t.id === d.trackId)) ? d.trackId : r.track.id;
    if (tid !== r.track.id && tid !== "draft") loadSavedTrackById(tid, true);
    if (Array.isArray(d.trials)) {
      if (isReplace) saveTrialsForId(tid, d.trials);
      else mergeTrialsForId(tid, d.trials);
    }
    updateConsole();
    closeJsonCenter();
    showToast(`✅ นำเข้าคลังทดลอง Lab (${(d.trials || []).length} สมอง) เรียบร้อย!`);
    scheduleGistAutoSync();
    return;
  }

  if (info.kind === "single_trial" && d.trial) {
    const r = lastRec || computeRecommendation();
    const tid = (d.trackId && loadSavedTracks().some(t => t.id === d.trackId)) ? d.trackId : r.track.id;
    mergeTrialsForId(tid, [d.trial]);
    updateConsole();
    closeJsonCenter();
    showToast(`✅ นำเข้าสมอง ${(d.trial.brain && d.trial.brain.weights) || "?"}w เข้าคลังทดลองแล้ว!`);
    scheduleGistAutoSync();
    return;
  }

  if (info.kind === "dante_pack") {
    const cnt = restoreWorkspaceData(d, "merge");
    setModel("Dante");
    closeJsonCenter();
    showToast(`✅ นำเข้า Dante Pack (${cnt} สนาม) เรียบร้อย!`);
    scheduleGistAutoSync();
    return;
  }

  if (info.kind === "legacy_track") {
    activeSavedTrackId = null;
    if (typeof d.name === "string") {
      customTrackName = d.name;
      document.getElementById("trackNameInput").value = d.name;
    }
    setMedalInputsUI(d.medals || {});
    trackSavedBrains = (d.savedBrains && typeof d.savedBrains === "object") ? { ...d.savedBrains } : {};
    if (d.consoleState) applyConsoleInputsUI(d.consoleState);
    placedPieces = (d.pieces || [])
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
    saveDraftState();
    renderGrid();
    renderSavedTracks();
    refreshConsoleTrackDropdown();
    updateConsole();
    closeJsonCenter();
    showToast("✅ โหลดสนาม Legacy JSON เรียบร้อย");
  }
}

// =========================================================================
// LEGACY DATA AUTO-MIGRATION (v9-v12 -> Permanent Keys)
// =========================================================================
function migrateLegacyStorage() {
  try {
    // 1. Saved tracks from v12
    if (!safeGetStorage(SAVED_TRACKS_KEY)) {
      const oldTracks = safeGetStorage("dv_saved_tracks_v12");
      if (oldTracks) safeSetStorage(SAVED_TRACKS_KEY, oldTracks);
    }
    // 2. Active draft from v12
    if (!safeGetStorage(DRAFT_STATE_KEY)) {
      const oldDraft = safeGetStorage("dv_active_draft_v12");
      if (oldDraft) safeSetStorage(DRAFT_STATE_KEY, oldDraft);
    }
    // 3. Per-track Run Logs from v12 (including draft logs) & earlier v9-v11 logs
    if (window.localStorage) {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k) continue;
        if (k.startsWith("dv_tuning_log_v12_")) {
          const suffix = k.slice("dv_tuning_log_v12_".length);
          const newKey = LOG_KEY_PREFIX + suffix;
          if (!safeGetStorage(newKey)) {
            const val = safeGetStorage(k);
            if (val) safeSetStorage(newKey, val);
          }
        }
      }
      // Fallback for v11/v10/v9 single-grid logs into draft if draft log is empty
      if (!safeGetStorage(LOG_KEY_PREFIX + "draft")) {
        for (const oldKey of ["dv_tuning_log_v11_grid16x16", "dv_tuning_log_v10_grid16x16", "dv_tuning_log_v9_grid16x16"]) {
          const val = safeGetStorage(oldKey);
          if (val && val !== "[]") {
            safeSetStorage(LOG_KEY_PREFIX + "draft", val);
            break;
          }
        }
      }
    }
  } catch {}
}

// =========================================================================
// PRIVATE GITHUB SECRET GIST AUTO-SYNC (ZERO INTERFERENCE MULTI-USER)
// =========================================================================
let autoSyncTimer = null;
let isSyncBusy = false;

function loadGistCfg() {
  try {
    const raw = safeGetStorage(GIST_CFG_KEY);
    const cfg = JSON.parse(raw || "{}");
    return {
      token: String(cfg.token || "").trim(),
      gistId: String(cfg.gistId || "").trim(),
      autoSync: cfg.autoSync !== false,
      lastSyncAt: cfg.lastSyncAt || ""
    };
  } catch {
    return { token: "", gistId: "", autoSync: true, lastSyncAt: "" };
  }
}

function saveGistCfg(cfg) {
  safeSetStorage(GIST_CFG_KEY, JSON.stringify({
    token: String(cfg.token || "").trim(),
    gistId: String(cfg.gistId || "").trim(),
    autoSync: cfg.autoSync !== false,
    lastSyncAt: cfg.lastSyncAt || ""
  }));
}

function setSyncStatus(state, label, detailMsg) {
  const dot = document.getElementById("syncDot");
  const pillText = document.getElementById("syncPillText");
  const badge = document.getElementById("syncPanelBadge");
  const detail = document.getElementById("syncStatusDetail");
  if (dot) dot.className = `sync-dot ${state}`;
  if (pillText) pillText.textContent = label;
  if (badge) {
    badge.textContent = label;
    badge.className = state === "synced" ? "badge green"
      : (state === "syncing" ? "badge amber"
      : (state === "error" ? "badge red" : "badge neutral"));
  }
  if (detail && detailMsg !== undefined) detail.textContent = detailMsg;
}

function renderSyncPanelState() {
  const cfg = loadGistCfg();
  const tIn = document.getElementById("gistTokenInput");
  const gIn = document.getElementById("gistIdInput");
  const aChk = document.getElementById("autoSyncCheck");
  if (tIn && !tIn.value) tIn.value = cfg.token;
  if (gIn && !gIn.value) gIn.value = cfg.gistId;
  if (aChk) aChk.checked = cfg.autoSync;

  if (cfg.token && cfg.gistId) {
    const timeStr = cfg.lastSyncAt ? new Date(cfg.lastSyncAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }) : "";
    setSyncStatus("synced", timeStr ? `Gist Synced ${timeStr}` : "Gist Connected",
      `เชื่อมต่อ Secret Gist ส่วนตัวแล้ว (ID: ${cfg.gistId.slice(0, 8)}…${cfg.gistId.slice(-4)}) • ${cfg.autoSync ? "Auto-Sync เปิดอยู่" : "โหมดซิงก์ด้วยมือ"}`);
  } else {
    setSyncStatus("local", "Local Only", "กำลังเก็บข้อมูลเฉพาะในเครื่องนี้ (Local Storage) — ปลอดภัยและแยกจากผู้ใช้อื่น 100%");
  }
}

function toggleSyncPanel(forceState) {
  const p = document.getElementById("syncPanel");
  if (!p) return;
  if (typeof forceState === "boolean") p.classList.toggle("open", forceState);
  else p.classList.toggle("open");
  if (p.classList.contains("open")) {
    const cfg = loadGistCfg();
    document.getElementById("gistTokenInput").value = cfg.token;
    document.getElementById("gistIdInput").value = cfg.gistId;
    document.getElementById("autoSyncCheck").checked = cfg.autoSync;
    renderSyncPanelState();
    renderUndoUi();
  }
}

function toggleTokenVis() {
  const el = document.getElementById("gistTokenInput");
  el.type = el.type === "password" ? "text" : "password";
}

function copyGistId() {
  const id = (document.getElementById("gistIdInput").value || "").trim() || loadGistCfg().gistId;
  if (!id) { showToast("ยังไม่มี Gist ID — กดสร้าง Secret Gist ก่อน"); return; }
  copyText(id, "คัดลอก Secret Gist ID แล้ว");
}

function saveSyncToggle() {
  const cfg = loadGistCfg();
  cfg.autoSync = document.getElementById("autoSyncCheck").checked;
  saveGistCfg(cfg);
  renderSyncPanelState();
}

function buildSyncPayload() {
  const tracks = loadSavedTracks();
  const logsMap = {};
  const trialsMap = {};
  tracks.forEach(t => {
    const l = loadLogsForId(t.id);
    if (l.length > 0) logsMap[t.id] = l;
    const tr = loadTrialsForId(t.id);
    if (tr.length > 0) trialsMap[t.id] = tr;
  });
  const draftLogs = loadLogsForId("draft");
  if (draftLogs.length > 0) logsMap["draft"] = draftLogs;
  const draftTrials = loadTrialsForId("draft");
  if (draftTrials.length > 0) trialsMap["draft"] = draftTrials;
  return {
    version: "3.2",
    exportedAt: new Date().toISOString(),
    userLevelPop: getUserLevelPop(),
    tracks,
    logs: logsMap,
    trials: trialsMap
  };
}

function scheduleGistAutoSync() {
  const cfg = loadGistCfg();
  if (!cfg.token || !cfg.gistId || !cfg.autoSync) return;
  clearTimeout(autoSyncTimer);
  setSyncStatus("syncing", "รอซิงก์...");
  autoSyncTimer = setTimeout(() => {
    pushToGist(true);
  }, 1100);
}

async function connectAndSyncGist() {
  const token = (document.getElementById("gistTokenInput").value || "").trim();
  const gistId = (document.getElementById("gistIdInput").value || "").trim();
  const autoSync = document.getElementById("autoSyncCheck").checked;
  if (!token) {
    showToast("กรุณาวาง GitHub Token (สิทธิ์ gist) ก่อน");
    return;
  }

  if (!gistId) {
    // Create a brand new PRIVATE Secret Gist automatically
    if (isSyncBusy) return;
    isSyncBusy = true;
    setSyncStatus("syncing", "กำลังสร้าง Secret Gist...", "กำลังสร้าง Secret Gist ส่วนตัวบนบัญชี GitHub ของคุณ...");
    try {
      const payload = buildSyncPayload();
      const resp = await fetch("https://api.github.com/gists", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Accept": "application/vnd.github+json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          description: "Dante & Virgil AI Tuning Console — Private Track & Run Log Backup",
          public: false,
          files: {
            [GIST_FILENAME]: { content: JSON.stringify(payload, null, 2) }
          }
        })
      });
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        throw new Error(errBody.message || `HTTP ${resp.status}`);
      }
      const created = await resp.json();
      const newId = created.id;
      document.getElementById("gistIdInput").value = newId;
      saveGistCfg({ token, gistId: newId, autoSync, lastSyncAt: payload.exportedAt });
      renderSyncPanelState();
      showToast("สร้าง Secret Gist ส่วนตัว & ซิงก์ข้อมูลเรียบร้อย!");
    } catch (err) {
      setSyncStatus("error", "เชื่อมต่อไม่สำเร็จ", `สร้าง Gist ไม่สำเร็จ: ${err.message} (เช็กว่า Token ติ๊กสิทธิ์ gist แล้ว)`);
      showToast("สร้าง Secret Gist ไม่สำเร็จ");
    } finally {
      isSyncBusy = false;
    }
  } else {
    // Connect to existing Secret Gist: ALWAYS pull & smart-merge first so remote data is never overwritten!
    saveGistCfg({ token, gistId, autoSync, lastSyncAt: "" });
    const beforeCount = loadSavedTracks().length;
    await pullFromGist(false);
    if (beforeCount > 0) {
      await pushToGist(true);
    }
  }
}

async function pushToGist(silent) {
  const cfg = loadGistCfg();
  const token = (document.getElementById("gistTokenInput").value || "").trim() || cfg.token;
  const gistId = (document.getElementById("gistIdInput").value || "").trim() || cfg.gistId;
  if (!token || !gistId) {
    if (!silent) showToast("กรุณาใส่ Token และ Gist ID (หรือกดสร้าง Secret Gist ใหม่)");
    return;
  }
  if (isSyncBusy) return;
  isSyncBusy = true;
  setSyncStatus("syncing", "กำลังอัปขึ้น Gist...");
  try {
    const payload = buildSyncPayload();
    const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      method: "PATCH",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: { content: JSON.stringify(payload, null, 2) }
        }
      })
    });
    if (!resp.ok) {
      const errBody = await resp.json().catch(() => ({}));
      throw new Error(errBody.message || `HTTP ${resp.status}`);
    }
    saveGistCfg({ token, gistId, autoSync: cfg.autoSync, lastSyncAt: payload.exportedAt });
    renderSyncPanelState();
    if (!silent) showToast(`ซิงก์ขึ้น Secret Gist แล้ว (${payload.tracks.length} สนาม)`);
  } catch (err) {
    setSyncStatus("error", "Push ล้มเหลว", `อัปโหลดไม่สำเร็จ: ${err.message}`);
    if (!silent) showToast("Push ขึ้น Gist ไม่สำเร็จ");
  } finally {
    isSyncBusy = false;
  }
}

async function pullFromGist(silent) {
  const cfg = loadGistCfg();
  const token = (document.getElementById("gistTokenInput").value || "").trim() || cfg.token;
  const gistId = (document.getElementById("gistIdInput").value || "").trim() || cfg.gistId;
  if (!token || !gistId) {
    if (!silent) showToast("กรุณาใส่ Token และ Gist ID ก่อนดึงข้อมูล");
    return;
  }
  if (isSyncBusy) return;
  isSyncBusy = true;
  setSyncStatus("syncing", "กำลังดึงจาก Gist...");
  try {
    const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      method: "GET",
      cache: "no-store",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github+json"
      }
    });
    if (!resp.ok) {
      const errBody = await resp.json().catch(() => ({}));
      throw new Error(errBody.message || `HTTP ${resp.status}`);
    }
    const gist = await resp.json();
    const fileObj = (gist.files && gist.files[GIST_FILENAME]) || (gist.files && Object.values(gist.files)[0]);
    if (!fileObj || !fileObj.content) throw new Error("ไม่พบไฟล์ข้อมูลใน Gist นี้");

    const parsed = JSON.parse(fileObj.content);
    if (!parsed || !Array.isArray(parsed.tracks)) throw new Error("รูปแบบไฟล์ใน Gist ไม่ถูกต้อง");
    if (parsed.userLevelPop && parsed.userLevelPop > getUserLevelPop()) saveUserLevelPop(parsed.userLevelPop);

    // On silent boot pull, only apply if remote is newer than our last sync OR local is empty
    if (silent && cfg.lastSyncAt && parsed.exportedAt && parsed.exportedAt <= cfg.lastSyncAt && loadSavedTracks().length > 0) {
      renderSyncPanelState();
      return;
    }

    // Smart merge by newest updatedAt so no device accidentally wipes newer data
    const existing = loadSavedTracks();
    const byId = new Map();
    existing.forEach(t => byId.set(t.id, t));
    parsed.tracks.forEach(t => {
      if (!t || !Array.isArray(t.pieces)) return;
      const tid = t.id || `trk_${Date.now().toString(36)}`;
      const prev = byId.get(tid);
      if (!prev || !prev.updatedAt || (t.updatedAt && t.updatedAt >= prev.updatedAt)) {
        byId.set(tid, {
          id: tid,
          name: String(t.name || "Untitled Track"),
          updatedAt: t.updatedAt || new Date().toISOString(),
          pieces: t.pieces.filter(it => PIECES[it.t]).slice(0, MAX_PIECES),
          medals: {
            bronze: (t.medals && t.medals.bronze) || "",
            silver: (t.medals && t.medals.silver) || "",
            gold: (t.medals && t.medals.gold) || "",
            fastest: (t.medals && t.medals.fastest) || ""
          },
          savedBrains: (t.savedBrains && typeof t.savedBrains === "object") ? { ...t.savedBrains } : {},
          consoleState: t.consoleState || null,
          summary: t.summary || {}
        });
      }
    });

    const merged = Array.from(byId.values());
    writeSavedTracks(merged);

    if (parsed.logs && typeof parsed.logs === "object") {
      Object.entries(parsed.logs).forEach(([tid, remoteArr]) => {
        if (!Array.isArray(remoteArr)) return;
        const localArr = loadLogsForId(tid);
        // Merge logs deduplicating by gen+model+time
        const seen = new Set(localArr.map(x => `${x.gen}|${x.model}|${x.time}|${x.stag}`));
        const combined = [...localArr];
        remoteArr.forEach(x => {
          const sig = `${x.gen}|${x.model}|${x.time}|${x.stag}`;
          if (!seen.has(sig)) {
            seen.add(sig);
            combined.push(x);
          }
        });
        combined.sort((a, b) => a.gen - b.gen);
        saveLogsForId(tid, combined);
      });
    }

    if (parsed.trials && typeof parsed.trials === "object") {
      Object.entries(parsed.trials).forEach(([tid, remoteTrials]) => {
        if (Array.isArray(remoteTrials) && remoteTrials.length > 0) {
          mergeTrialsForId(tid, remoteTrials);
        }
      });
    }

    saveGistCfg({ token, gistId, autoSync: cfg.autoSync, lastSyncAt: parsed.exportedAt || new Date().toISOString() });
    renderSavedTracks();

    // Automatically snap into the real synced saved track (so user is never stuck on an empty/ghost draft!)
    if (merged.length > 0) {
      const activeExists = activeSavedTrackId && merged.some(t => t.id === activeSavedTrackId);
      if (activeExists) {
        loadSavedTrackById(activeSavedTrackId, true);
      } else {
        const byName = customTrackName ? merged.find(t => t.name === customTrackName) : null;
        if (byName) {
          loadSavedTrackById(byName.id, true);
        } else if (!silent || placedPieces.length === 0) {
          loadSavedTrackById(merged[0].id, true);
        } else {
          refreshConsoleTrackDropdown();
          updateConsole();
        }
      }
    } else {
      refreshConsoleTrackDropdown();
      updateConsole();
    }
    renderSyncPanelState();
    if (!silent) showToast(`ดึงข้อมูลจาก Secret Gist สำเร็จ (รวม ${merged.length} สนาม)`);
  } catch (err) {
    setSyncStatus("error", "Pull ล้มเหลว", `ดึงข้อมูลไม่สำเร็จ: ${err.message}`);
    if (!silent) showToast("Pull จาก Gist ไม่สำเร็จ");
  } finally {
    isSyncBusy = false;
  }
}

function disconnectGist() {
  clearTimeout(autoSyncTimer);
  safeRemoveStorage(GIST_CFG_KEY);
  document.getElementById("gistTokenInput").value = "";
  document.getElementById("gistIdInput").value = "";
  document.getElementById("autoSyncCheck").checked = true;
  renderSyncPanelState();
  showToast("ยกเลิกการเชื่อมต่อ & ล้าง Token ออกจากเครื่องนี้แล้ว (สนามในเครื่องยังอยู่ครบ)");
}

function wipeLocalOnly() {
  if (!window.confirm("ล้างข้อมูลทั้งหมดในเครื่องนี้ (สนาม + Run Logs + คลังทดลอง) ใช่หรือไม่?\n\nข้อมูลบน Secret Gist จะไม่ถูกกระทบ และสามารถกด ↩️ กู้คืนล่าสุด ได้ก่อนปิดหน้านี้")) return;
  saveUndoSnapshot("ก่อนล้างข้อมูลทั้งเครื่อง (Wipe Local)");
  // Safely disconnects Gist FIRST so Auto-Sync NEVER deletes anything on Gist!
  clearTimeout(autoSyncTimer);
  clearTimeout(autoSaveActiveTimer);
  const saved = loadSavedTracks();
  saved.forEach(t => {
    safeRemoveStorage(getLogKeyForId(t.id));
    safeRemoveStorage(getArchiveKeyForId(t.id));
  });
  safeRemoveStorage(getLogKeyForId("draft"));
  safeRemoveStorage(getArchiveKeyForId("draft"));
  safeRemoveStorage(SAVED_TRACKS_KEY);
  safeRemoveStorage(DRAFT_STATE_KEY);
  safeRemoveStorage(GIST_CFG_KEY);

  activeSavedTrackId = null;
  customTrackName = "";
  trackSavedBrains = {};
  placedPieces = [];
  document.getElementById("trackNameInput").value = "";
  setMedalInputsUI({ bronze: "", silver: "", gold: "", fastest: "" });
  document.getElementById("gistTokenInput").value = "";
  document.getElementById("gistIdInput").value = "";
  document.getElementById("autoSyncCheck").checked = true;
  applyConsoleInputsUI(null);

  renderSavedTracks();
  refreshConsoleTrackDropdown();
  if (document.getElementById("viewHub") && document.getElementById("viewHub").classList.contains("active")) renderDanteHub();
  renderGrid();
  updateConsole();
  renderSyncPanelState();
  renderUndoUi();
  showToast("ล้างข้อมูลในเครื่องแล้ว (กด ↩️ กู้คืนล่าสุด ได้ถ้ากดพลาด)");
}

function switchView(view) {
  document.getElementById("viewBuilder").classList.toggle("active", view === "builder");
  document.getElementById("viewConsole").classList.toggle("active", view === "console");
  document.getElementById("viewLab").classList.toggle("active", view === "lab");
  document.getElementById("viewHub").classList.toggle("active", view === "hub");
  document.getElementById("navBuilder").classList.toggle("active", view === "builder");
  document.getElementById("navConsole").classList.toggle("active", view === "console");
  document.getElementById("navLab").classList.toggle("active", view === "lab");
  document.getElementById("navHub").classList.toggle("active", view === "hub");
  if (view === "console" || view === "lab") updateConsole();
  if (view === "hub") renderDanteHub();
}

function switchLabSubTab(tab) {
  const isXray = (tab === "xray");
  const pOpt = document.getElementById("labPaneOptimizer");
  const pXray = document.getElementById("labPaneXray");
  const bOpt = document.getElementById("labSubTabOpt");
  const bXray = document.getElementById("labSubTabXray");
  if (pOpt) pOpt.style.display = isXray ? "none" : "block";
  if (pXray) pXray.style.display = isXray ? "block" : "none";
  if (bOpt) bOpt.classList.toggle("active", !isXray);
  if (bXray) bXray.classList.toggle("active", isXray);
  if (isXray) {
    if (typeof renderXrayUi === "function") renderXrayUi();
  } else if (typeof renderExperimentLab === "function" && typeof lastRec !== "undefined" && lastRec) {
    renderExperimentLab(lastRec);
  }
}

function togglePhaseOverrideBar() {
  phaseOverrideOpen = !phaseOverrideOpen;
  const bar = document.getElementById("phaseOverrideBar");
  if (bar) bar.classList.toggle("open", phaseOverrideOpen || phaseOverride !== "auto");
}

function toggleOptDrawer() {
  optDrawerOpen = !optDrawerOpen;
  const d = document.getElementById("optDrawer");
  if (d) d.classList.toggle("open", optDrawerOpen);
}

function applyChangedOnlyUi() {
  const wrap = document.getElementById("paramColumnsWrap");
  const btn = document.getElementById("toggleChangedOnlyBtn");
  if (wrap) wrap.classList.toggle("changed-only", !!showChangedOnly);
  if (btn) {
    btn.classList.toggle("on", !!showChangedOnly);
    btn.textContent = showChangedOnly ? "👁️ แสดงครบ 13 ตัว" : "👁️ เฉพาะที่เปลี่ยน";
  }
}

function toggleChangedOnlyMode() {
  showChangedOnly = !showChangedOnly;
  safeSetStorage(CHANGED_ONLY_KEY, showChangedOnly ? "1" : "0");
  applyChangedOnlyUi();
}

const memStore = {};
function safeGetStorage(key) { try { return window.localStorage.getItem(key); } catch { return memStore[key] || null; } }
function safeSetStorage(key, val) { memStore[key] = val; try { window.localStorage.setItem(key, val); } catch {} }
function safeRemoveStorage(key) { delete memStore[key]; try { window.localStorage.removeItem(key); } catch {} }

const snap = (val, step, min, max) => Math.min(max, Math.max(min, Number((Math.round(val / step) * step).toFixed(4))));
const fmtHalf = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const parseTime = (str) => {
  const s = String(str || "").trim();
  if (!s || s === "0") return 0;
  if (s.includes(":")) {
    const parts = s.split(":").map(Number);
    if (parts.some(isNaN)) return 0;
    return parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  const n = parseFloat(s);
  return isNaN(n) || n < 0 ? 0 : n;
};
const fmtTime = (sec) => {
  if (!sec || sec <= 0) return "-";
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(2).padStart(5, "0");
  return `${m}:${s}`;
};

function copyText(text, okMsg) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(okMsg)).catch(() => fallbackCopy(text, okMsg));
  } else {
    fallbackCopy(text, okMsg);
  }
}

function fallbackCopy(text, okMsg) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); showToast(okMsg); } catch { showToast("คัดลอกไม่สำเร็จ"); }
  document.body.removeChild(ta);
}

function formatBrainLine(b) {
  if (!b) return "-";
  const senses = [
    b.speed ? "Speed" : null,
    b.steering ? "Steering" : null,
    b.slip ? "Slip" : null,
    b.trackPos ? "TrackPos" : null
  ].filter(Boolean);
  const hLbl = b.hiddenLabel || (b.hiddenKey === "direct" ? "None (Direct)" : b.hiddenKey);
  return `${b.rays} Rays | FOV ${b.fov}° | Range ${fmtRangeStuds(b.range)} | Curve ${b.curvePreview} | Senses: ${senses.length ? senses.join("+") : "OFF"} | Hidden: ${hLbl} (~${b.weights}w)`;
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove("show"), 1900);
}
