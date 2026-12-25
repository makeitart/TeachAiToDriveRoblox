# 🏎️ Dante & Virgil — 16×16 Track Analyzer & AI Tuning Console

> **Release 3.6.6** • เว็บแอพช่วยออกแบบ วิเคราะห์ฟิสิกส์สนาม และจูนพารามิเตอร์ AI ขับรถใน Roblox (รองรับทั้ง **Virgil** เฉพาะสนาม และ **Dante** ข้ามสนาม) ทำงานแบบ Vanilla HTML/CSS/JS 100% ไม่ต้องติดตั้ง Build Tool

---

## ✨ ฟีเจอร์หลัก (4 แท็บการทำงาน)

### 1. 🗺️ 16×16 Grid Builder & 1D Physics Analyzer
* **กระดานวาดสนาม 16×16 ช่อง (640m × 640m):** รองรับชิ้นส่วนสนาม 21 แบบ (หมุนได้ 4 ทิศ) และพื้นผิว 6 ชนิด (`Asphalt`, `Dirt`, `Sand`, `Ice`, `Rubber`, `Boost`) พร้อมโหมดย้าย/ตีกรอบเลือกหลายชิ้น, หมุนทั้งกลุ่ม และทาสีพื้นผิว
* **จำลองฟิสิกส์ 1D ช่องต่อช่อง:** คำนวณความเร็วสูงสุด, ความเร็วต่ำสุดในโค้ง, จุดเบรกจริง, ระยะเบรก, แรงเหวี่ยงด้านข้าง และประเมินเวลาเหรียญอัตโนมัติ
* **คำนวณสเปกสมอง Virgil อัตโนมัติ:** แนะนำจำนวน `Rays`, `FOV`, `Range`, `Curve Preview`, Extra Senses และขนาด `Hidden Layers` ที่เหมาะกับสนามนั้นๆ
* **สเกลตรงตามเกมจริง:** คาลิเบรตที่ `1 เมตร = 2.4 studs` (`1 ช่องกริด 40m = 96 studs` • `100 / 200 / 300 studs = 42 / 83 / 125 m`)

### 2. 🎛️ Live Tuning Cockpit (1-Screen Coach Mode)
* **AI Coach นัดเช็ก Gen อัตโนมัติ:** ปรับระยะห่างการเช็กผลตามขนาดสมองและเฟสการเทรน (`Phase 1 → Phase 2 → Phase 3a/3/3b → Mini Shock`)
* **Action-First Diff & Instant Live Preview:** พิมพ์เวลาต่อรอบแล้วเห็นพรีวิวค่าสไลเดอร์ที่จะเปลี่ยนทันที พร้อมไฮไลต์เฉพาะตัวที่ต้องขยับ
* **Closed-Loop Feedback & Guardrails:**
  * รองรับการระบุอาการหน้างาน 7 แบบ (รถส่าย, โค้งบาน, เบรกกลางโค้ง, ขับช้า, ไต่ขอบ, พุ่งอัดกำแพง, วิ่งไม่จบ) พร้อมระบบ Escalation Lv.2 และ Over-correction Back-off
  * **Fix Regression Auto-Recovery:** ถอย Penalty อัตโนมัติเมื่อเวลาช้าลงหลังแก้รอบก่อน
  * **Anti-Shock-Loop & Micro-Creep Guard:** มี Post-Shock Settle, Cooldown, Lifetime Cap และแยกแยะระหว่างรถที่กำลังไต่เวลาดีกับอาการคืบช้า
* **Online Slider Optimizer:** ปรับคูณ `Mutation rate`, `Mutation strength` และ `Crossover` อัตโนมัติจากสถิติในรอบปัจจุบันและ Cross-Track Prior
* **กราฟพัฒนาการ SVG (380px):** รองรับโหมด `Auto / 4 เหรียญ (Broken Axis)` และ `ซูม WR` พร้อมซ้อนเส้นสมองเก่าได้สูงสุด 5 ตัว

### 3. 🧪 Brain Lab, Bayesian Optimizer & Brain X-Ray
* **Autopilot DOE Brain Optimizer (1-Card • 9D ARD GP + EI + TPE):** ระบบตัดสินใจแบบป้ายเดียวจบ (ตัด Human Choice Noise) วางแผนการทดลองอัตโนมัติในกรอบ 10 รอบ (วางฐาน → กวาดแกน Δ1 จนครบทุกแกนพร้อม X-Ray แซงคิว → ยืนยัน Consensus WR Brain → รันซ้ำหา Seed)
* **WR Brain Analytics (fANOVA), Preview & Trial Inspector:** มีปุ่ม **👁️ ดูผลวิเคราะห์เบื้องต้น** (โหมดดูอย่างเดียวครบทุกส่วนทั้ง Draft Consensus + fANOVA + Sweet Spot ตั้งแต่สมองที่ 2–7) และเมื่อสะสมครบ 8+ สมอง จะปลดล็อกเต็มระบบพร้อม **Verified Consensus WR Brain** และหน้าต่าง **🔍 ดูรายละเอียดสมองในคลัง** (Data Utilization Audit, กราฟ X-Ray, Sparkline, Run Logs & Raw JSON)
* **🩻 Brain X-Ray Scanner (Optional 100%):** วางภาพแคปผังสมองจากเกม (`Browse`, ลากวาง หรือ `Ctrl+V`) เพื่อ Auto-Crop 2 ขั้นตอน, รวมวงกลมกลวงที่โดนเส้นพาดขาด (Hollow-Ring Merge), แยก Rays/Senses อัตโนมัติ, ตรวจจับ Ray ดับ/ซ้ำซ้อน (`deadRays` < 15% ทั้งภาพใหม่และย้อนหลัง), วัด % การทำงานของโหนดด้วย Luma-Drop และอ่านข้อความด้วย Lazy-load Tesseract 2-ROI OCR

### 4. 🧠 Dante Hub (Multi-Track Portfolio)
* **Dante Master Brain:** สังเคราะห์สเปกสมองกลางของ Dante จากทุกสนามในคลัง
* **Curriculum Queue & Anti-Forgetting Guard:** จัดลำดับสนามจากง่ายไปยาก เตือนเมื่อ Dante ทำเวลาตกในสนามเก่า และปรับลดแรง Mutation / เพิ่ม Elites อัตโนมัติใน Console

---

## 💾 การสำรองข้อมูล & Cloud Sync

* **แยกข้อมูลอิสระ 100% ต่อผู้ใช้:** เก็บข้อมูลทั้งหมดไว้ใน `localStorage` ของเบราว์เซอร์แต่ละเครื่อง
* **Lossless JSON Center:** Export / Import ได้ 6 สโคป (`Full Workspace`, `Single Track`, `Active Run`, `Lab Archive`, `Dante Pack`, `Single Trial`) พร้อม Checksum ตรวจสอบความถูกต้องและระบบ **Safety Undo** กู้คืนอัตโนมัติก่อนลบ
* **GitHub Secret Gist Sync (Optional):** เชื่อมต่อ Token (สิทธิ์ `gist` เท่านั้น) เพื่อ Auto-Sync ข้ามเครื่องแบบส่วนตัว

---

## 🚀 วิธีใช้งาน

### เปิดใช้งานบน GitHub Pages
1. อัปโหลดไฟล์ทั้งหมดขึ้น GitHub Repository
2. ไปที่ **Settings → Pages** เลือก Branch `main` และโฟลเดอร์ `/ (root)` แล้วกด Save
3. เปิดลิงก์เว็บที่ GitHub Pages สร้างให้ได้เลย

### รันในเครื่อง (Local)
* เปิดไฟล์ `index.html` ด้วยเบราว์เซอร์ได้ทันที หรือรันผ่าน VS Code **Live Server** เพื่อความสะดวกเวลาพัฒนาต่อ

---

## 📁 โครงสร้างโปรเจกต์ (Release 3.6.6)

```text
.
├── index.html              # หน้าเว็บหลัก 4 แท็บ และโครงสร้าง UI ทั้งหมด
├── styles.css              # สไตล์ชีตทั้งหมดของแอพ
├── ARCHITECTURE.md         # แผนที่โครงสร้างโค้ด คีย์ storage และคู่มือส่งไฟล์แก้
├── README.md               # เอกสารแนะนำโปรเจกต์
└── js/
    ├── core.js             # ค่าคงที่ 6 พื้นผิว/21 ชิ้นส่วน, สเกลเกม, helper กลาง
    ├── storage-sync.js     # Lossless JSON Center, Safety Undo, GitHub Gist Sync
    ├── physics-analyzer.js # ฟิสิกส์ 1D, วิเคราะห์เรขาคณิตสนาม & สเปกสมอง Virgil
    ├── grid-builder.js     # กระดาน SVG 16×16, ลาก/ตีกรอบ/หมุน, คลังสนามที่เมมไว้
    ├── dante-hub.js        # วิเคราะห์พอร์ตสนาม (มี Cache) & Dante Hub
    ├── tuning-math.js      # สูตรเฟส, Closed-Loop Feedback, Shock & Online Optimizer
    ├── console-ui.js       # DOM หน้า Live Tuning, Run Log, แชร์บิลด์ & รายงาน
    ├── chart.js            # กราฟ SVG 380px (Broken Axis 4 เหรียญ / WR Zoom)
    ├── brain-xray.js       # Brain X-Ray Scanner, Hollow-Ring Merge, Dead-Ray Guard & 2-ROI OCR
    ├── brain-lab.js        # Bayesian GP+EI+TPE, 3-Wave Coverage, WR fANOVA & Trial Detail Inspector
    └── app.js              # ตัวบูตและโหลดค่าเริ่มต้นเมื่อเปิดหน้าเว็บ
```

> 💡 สำหรับการดูแลและแก้ไขโค้ดในอนาคต สามารถดูรายละเอียดจุดเชื่อมโยงฟังก์ชันและคีย์ `localStorage` ทั้งหมดได้ที่ไฟล์ [`ARCHITECTURE.md`](./ARCHITECTURE.md)