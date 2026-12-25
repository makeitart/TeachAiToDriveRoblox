// =========================================================================
// js/core.js — Constants, Shared State, View Toggles & Core Utilities
// Dante & Virgil AI Tuning Console (Release 3.6.6)
// =========================================================================


// =========================================================================
// 1. CONSTANTS: 6 SURFACES & 21 TRACK PIECES (EXACT ARC LENGTHS + FINISH)
// =========================================================================
const APP_VERSION = "Release 3.6.6";
const GRID_COLS = 16;
const GRID_ROWS = 16;
const CELL = 40;
const MAX_PIECES = 120;
const STUD_TO_M = 5 / 12; // สเกลจริงในเกม: 1 m = 2.4 studs (100=42m, 200=83m, 300=125m • 1 ช่องกริด 40m = 96 studs)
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
  { name: "Range (studs)", desc: "“How far each ray can see, in studs.” — ระยะมองเห็นไกลสุดของแต่ละเส้น (สเกลจริงในเกม: 1 m = 2.4 studs • 1 ช่องกริด 40m = 96 studs) เช่น 100 studs = 42m (~1.0 ช่อง), 200 studs = 83m (~2.1 ช่อง), 300 studs = 125m (~3.1 ช่อง) หากระยะเบรก+ตั้งลำเกิน 125m ให้ดัน Range สุดที่ 300 และใช้ Curve Preview ช่วยมองไกลกว่า Ray" },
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

function formatSensesStr(b, mode) {
  if (!b) return mode === "short0" ? "0 sense" : (mode === "on" ? "OFF หมด" : "OFF");
  if (mode === "status") {
    return [
      `Speed ${b.speed ? "ON" : "OFF"}`,
      `Steering ${b.steering ? "ON" : "OFF"}`,
      `Slip ${b.slip ? "ON" : "OFF"}`,
      `Track pos ${b.trackPos ? "ON" : "OFF"}`
    ].join(" | ");
  }
  const short = (mode === "short" || mode === "short0");
  const onSuffix = (mode === "on");
  const list = [
    b.speed ? (short ? "Spd" : (onSuffix ? "Speed ON" : "Speed")) : null,
    b.steering ? (short ? "Str" : (onSuffix ? "Steering ON" : "Steering")) : null,
    b.slip ? (short ? "Slp" : (onSuffix ? "Slip ON" : "Slip")) : null,
    b.trackPos ? (short ? "Pos" : (onSuffix ? "Track pos ON" : "TrackPos")) : null
  ].filter(Boolean);
  if (list.length === 0) return onSuffix ? "OFF หมด" : (mode === "short0" ? "0 sense" : "OFF");
  return list.join(mode === "spaced" ? " + " : (onSuffix ? ", " : "+"));
}

function formatBrainLine(b) {
  if (!b) return "-";
  const hLbl = b.hiddenLabel || (b.hiddenKey === "direct" ? "None (Direct)" : b.hiddenKey);
  return `${b.rays} Rays | FOV ${b.fov}° | Range ${fmtRangeStuds(b.range)} | Curve ${b.curvePreview} | Senses: ${formatSensesStr(b)} | Hidden: ${hLbl} (~${b.weights}w)`;
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove("show"), 1900);
}
