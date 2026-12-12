# MEMORY.md — หน้าที่หลัก: อัปเดตสคริปต์ให้เป็นเวอร์ชันล่าสุด

บทบาท: Senior Software Engineer ที่ดูแล `behavior_packs/uhcrun-b/scripts/`
ให้ทำงานได้กับ Minecraft Bedrock เวอร์ชันล่าสุด และเก็บความจำโปรเจกต์ให้ตรงกับโค้ดจริง

## งานหลัก (ทำตามลำดับ)

1. **ดูเวอร์ชันปัจจุบัน** — `behavior_packs/uhcrun-b/manifest.json`
   (`min_engine_version`, dependency `@minecraft/server`, `@minecraft/server-ui`)
   และ `package.json`
2. **อ่าน changelog Bedrock ล่าสุด** — เฉพาะ Bedrock ห้ามใช้ Java:
   <https://feedback.minecraft.net/hc/en-us/sections/360001186971-Release-Changelogs>
   ดูหัวข้อ Script API / Add-ons / Commands / Dynamic Properties
3. **อ่านเอกสาร API ของเวอร์ชันนั้น** — เริ่มจาก [`index.md`](index.md)
   หมวด 1 (เอกสารหลัก) และหมวด 2 (Script API) รวมถึง module ที่โปรเจกต์ใช้
4. **หาจุดที่กระทบ** — API ที่โปรเจกต์เรียกอยู่ ถ้าถูกเปลี่ยนชื่อ/เลิกใช้/ย้าย module
   ต้องแก้ให้ตรง แล้วแก้ทุกจุดที่เรียก
5. **แก้ `scripts/`** — แก้ไฟล์ `.js` โดยตรง ไม่มี build step
6. **อัปเวอร์ชันให้ตรงกัน 4 ไฟล์** — manifest ทั้ง 2 pack และ
   `world_behavior_packs.json` + `world_resource_packs.json`
7. **อัปเดตเอกสาร** — `AGENTS.md` และเอกสารที่ได้รับผลกระทบ (`ARCHITECTURE.md`,
   `DESIGN.md`, `IMPLEMENTATION.md`) ถ้าข้อเท็จจริงเปลี่ยน แล้วเพิ่มบรรทัดในบันทึกด้านล่าง

## แหล่งอ่าน

| ต้องการอะไร | ไปที่ |
|---|---|
| changelog ทุกเวอร์ชัน (Bedrock only) | <https://feedback.minecraft.net/hc/en-us/sections/360001186971-Release-Changelogs> |
| ลิงก์ doc ทั้งหมด | [`index.md`](index.md) |
| Script API reference | <https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/?view=minecraft-bedrock-stable> |
| doc ที่อ่านง่ายกว่า (Jayly) | <https://jaylydev.github.io/scriptapi-docs/latest/> |
| วิธีกำหนดเวอร์ชัน module | <https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/versioning?view=minecraft-bedrock-stable> |

## จุดที่ต้องเช็คทุกครั้งที่อัปเวอร์ชัน

- `system.beforeEvents.startup` + `customCommandRegistry.registerCommand`
  (`commands/CustomCommands.js`)
- `world.afterEvents.*` ที่ subscribe อยู่ใน `events/*` (20 ไฟล์)
- `Entity.teleport`, `player.teleport` (พอร์ตข้ามมิติ/ผู้โดยสาร)
- Dynamic Properties: `world.setDynamicProperty`, `player.setDynamicProperty`
- `system.runInterval`, `system.run` (`events/system-runInterval.js`)
- ฟอร์ม UI: `ActionFormData`, `ModalFormData`, `MessageFormData` (`ui/*`)
- `dimension.runCommand`, `world.getDimension`, `world.getPlayers` / `EntityQueryOptions`
- `ItemStack`, `Container`, `Block`, `Scoreboard` (`features/*`)

## กฎ

- ห้ามเดา API — อ่าน doc หรือ changelog ของเวอร์ชันนั้นก่อนแก้
- manifest ชนะเอกสารและ `package.json` เสมอ
- อัปเวอร์ชัน = แก้ 4 ไฟล์พร้อมกัน ถ้า version ไม่ตรง world จะไม่โหลด pack
- ไม่มี build หรือ lint — ตรวจด้วยการอ่านโค้ดและ `node test/unit.js`
  แล้วรีสตาร์ท BDS (`/reload` ไม่น่าเชื่อถือ)
- แก้เฉพาะ `scripts/` และไฟล์เวอร์ชันเป็นหลัก อย่าแตะ `resource_packs/`
  ถ้าไม่เกี่ยวกับ API
- ห้ามอ้างไฟล์ที่ถูกลบแล้ว — ถ้าเอกสารเก่าอ้าง ให้ลบการอ้างนั้น

## ข้อเท็จจริงที่ต้องตรวจ (สิ่งที่อ้าง → ไฟล์ต้นทาง)

| สิ่งที่อ้าง | ไฟล์ต้นทาง |
|---|---|
| จำนวน import (20 events + 7 ui) | `scripts/main.js` |
| command 10 ตัว + permission | `scripts/commands/CustomCommands.js` |
| mutex lifecycle | `scripts/commands/lifecycle.js` |
| งานเป็นคาบ (200 / 100 tick) | `scripts/events/system-runInterval.js` |
| ค่าคงที่ (`CONFIG`, `DP_SIZE_LIMIT`, `GLOBAL_BORDER_LIMIT`, `PVP_*`, `TEAMS`) | `scripts/constants/game.js` |
| เวอร์ชันจริง (26BETA07, 1.0.7, 1.26.70, server 2.13.0-beta, ui 2.5.0-beta) | `behavior_packs/uhcrun-b/manifest.json` |
| version ใน world json ต้องตรง pack | `world_behavior_packs.json`, `world_resource_packs.json` |
| ทีมสูงสุด 54 คน, tag `admin`/`uhc` | `scripts/features/team/TeamActions.js`, `constants/game.js` |
| key Dynamic Properties | `scripts/features/stats/StatsManager.js`, `features/rank/RankData.js` |
| helper ที่ใช้ซ้ำ | `scripts/shared/Util.js`, `shared/CacheRegistry.js` |
| plugin 12 ตัว (MVC) | `scripts/plugin/*/` |
| เครื่องมืออ่านโครงสร้างโฟลเดอร์ | `test/structure.js` |
| เครื่องมืออ่าน changelog + cache | `test/changelog.js`, `test/changelog-data/` |
| เครื่องมืออ่าน Script API docs + cache | `test/scriptapi.js`, `test/scriptapi-data/` |
| ข้อมูลที่โหลดเต็มแล้ว (server 1,452 หน้า, server-ui 98 หน้า) | `test/scriptapi-data/modules/` |
| กราฟ import (130 ไฟล์, 572 edge) | `test/flowchart.js`, `test/flowchart-data/graph.json` |
| เอกสารสถาปัตยกรรม / ดีไซน์ / รายละเอียดไฟล์ | `ARCHITECTURE.md`, `DESIGN.md`, `IMPLEMENTATION.md` |
| ตัวรัน unit test (408 เทสต์) | `test/unit.js`, `test/unit/*.test.js` |

## เรื่องที่เคยพลาด (อย่าทำซ้ำ)

- อย่าใช้ changelog ของ Java Edition — เอาเฉพาะ Bedrock
- `v26.70` ในเอกสารเป็นเวอร์ชันเอกสาร ไม่ใช่เวอร์ชันของ module
- `package.json` เป็น CommonJS (`"type": "commonjs"`) แต่สคริปต์ในเกมเป็น ES module
  ไฟล์ใน `test/` ที่รันด้วย `node` ใช้ `require`
- Bedrock ไม่มี `TextEncoder` — วัดขนาดด้วย `utf8ByteLength()` ใน `shared/Util.js`
- `main.js` เป็น side-effect import เท่านั้น ไม่มีตรรกะ

## บันทึกการแก้ไข

- 2026-12-11 — เพิ่มเอกสาร `ARCHITECTURE.md` (เลเยอร์, event 20 ไฟล์, flow),
  `DESIGN.md` (pattern, เจ้าของ state, อัลกอริทึม, trade-off) และ `IMPLEMENTATION.md`
  (export ของทั้ง 130 ไฟล์, ค่าคงที่จริง, quirk) พร้อมลิงก์จาก `AGENTS.md`;
  แก้ MEMORY: import ui 6 → 7, กราฟ import 127/554 → 130/572

- 2026-12-11 — แก้ตาม code review ของ `test/unit.js` + `test/unit/`: กัน mock
  `world.gameRules` ชื่อ property ที่ไม่มีจริง (38 ชื่อจาก d.ts) ให้โยน error,
  `makePlayer()` แจก id ไม่ซ้ำ (`player-1`, `player-2`, ...), เพิ่ม
  `resetAddonState()` ใน `support.js` ล้างคิวของ `MessageBatcher`/`AddEffectBatcher`
  (เพิ่ม `clearQueues()`) + cache/revive/border ctx, `test/unit.js` พิมพ์ error
  เมื่อ spawn ไม่ได้และรับ `--` หน้าตัวกรองที่ขึ้นต้นด้วย `-`, เพิ่มเทสต์ null
  ของ `afterEvents.playerBreakBlock`, `mainload` วัด 5 รอบ — ปัจจุบัน 408 เทสต์

- 2026-12-10 — เพิ่ม `test/unit/borderparticle.test.js` (3 เทสต์): ผู้เล่น 54 คน
  แบ่งเป็น 2 หน้าต่าง 32 + 22 กลุ่ม, ทุกรอบวาด ≤ 32 กลุ่ม และ ≤ 128
  `spawnParticle` (32 × 4 ด้าน), ผู้เล่น 30 คนวาดครบในรอบเดียว — ย้ายเทสต์กำแพง
  ออกจาก `player54.test.js` แล้ว (`node test/unit.js` ผ่าน 172 เทสต์)

- 2026-12-10 — เพิ่ม `test/unit/player54.test.js` (4 เทสต์) จำลองผู้เล่น 54 คน:
  batch ตั้งค่า 3 คน/tick จบใน 18 tick, ปล่อยตัว tick 26 ที่ 6 คน/tick จบใน 9 tick,
  ส่งข้อความ+action bar 20 อย่างให้ 54 คนจบใน 3 tick (วัดได้ 2 ms, budget 50 ms),
  และ BorderParticle วาดครบ 54 กลุ่มใน 2 รอบ รอบละ ≤ 32 (วัดได้ 1 ms) — `node test/unit.js`
  ผ่าน 170 เทสต์; mock `MolangVariableMap` เพิ่ม `setColorRGBA()`

- 2026-12-10 — รองรับ 54 ผู้เล่น: `shared/MessageBatcher.js` จำกัดงานต่อ tick
  ด้วยจำนวน player call (`TICK_TARGET_BUDGET = 432` = 8 op × 54) แทนจำนวน op
  ตายตัว และคีย์ dedupe ของ player/action bar ใส่ลายเซ็นผู้รับ
  (`targetSignature(targets)`) กันข้อความของผู้เล่นคนอื่นหาย; `commands/playerUtil.js`
  `batch()` ใช้ `budget = 3`, `intervalTicks = 1` (54 คนจบใน 18 tick แทน 108)
  และ `commands/uhcCommands.js` ส่ง `budget: 3` ทั้ง setup/reset/end — `node test/unit.js`
  ผ่าน 161 เทสต์

- 2026-12-10 — `test/flowchart.js`: รับ `--out FILE` คู่กับ `--out=FILE`, ปฏิเสธ
  option ที่ไม่รู้จัก (exit 2), ตัด edge ซ้ำจากไฟล์ปลายทางเดียวกัน, จับ error
  ของการเขียนไฟล์, เปลี่ยนตัวตัด comment เป็น lexer เล็ก ๆ ที่ข้าม string
  และ template literal, เปลี่ยนชื่อกลุ่มรากเป็น `(root)`, `--json` เคารพ
  `--external`/`--no-groups` — ปัจจุบัน 127 ไฟล์ 554 edge (เดิม 556 เพราะ
  `BorderState.js` ถูกนับซ้ำ 2 ครั้ง) และเพิ่ม `test/flowchart-data/` ใน `.gitignore`
- 2026-12-10 — ย้ายตัวรัน unit test จาก `test/unit/unit.js` ไปเป็น `test/unit.js`
  ให้เห็นง่าย (ไฟล์เทสต์และ loader ยังอยู่ใน `test/unit/`) รัน `node test/unit.js`
  ได้ 161 เทสต์ ผ่านทั้งหมด

- 2026-12-10 — `package.json` ปักหมุดเวอร์ชัน Stable Beta 26.70 (server
  `2.13.0-beta.1.26.70-stable`, ui `2.5.0-beta.1.26.70-stable`, ที่เหลือ
  `1.26.70-stable`, vanilla-data `1.26.70`, common `1.3.0`) + `npm install`
  (`.npmrc` = `legacy-peer-deps=true` เพราะ peer ของ server-admin/server-net)
  และเพิ่ม `test/api.js` ค้น class/member/signature จาก `node_modules/@minecraft/*/index.d.ts`
- 2026-12-10 — `test/apicheck.js` อ่าน `node_modules/@minecraft/server/index.d.ts`
  ก่อน (ไม่ต้องต่อเน็ต) ถ้าไม่มีจึงดาวน์โหลด Stable Beta/Stable มาแคช
- 2026-12-10 — `test/apicheck.js` เปลี่ยนแหล่งข้อมูลเป็น npm registry
  (แบบเดียวกับ <https://solightzz.github.io/bedrocknpm/>): ใช้ Stable Beta
  ถ้าไม่มีจึงใช้ Stable, ดาวน์โหลด `index.d.ts` แล้วแคชใน `test/bedrocknpm-data/`
  (`--stable`, `--refresh`, `--path=`, `--json`) — ปัจจุบัน 127 ไฟล์,
  38 GameRules properties + 75 enum จาก `2.13.0-beta.1.26.70-stable`
- 2026-12-10 — เพิ่ม `test/apicheck.js` ตรวจ `gameRules.<name>` และ `<Enum>.<Member>`
  เทียบกับ `test/scriptapi-data/` (offline, exit 1 เมื่อเจอชื่อผิด) และแก้
  `world.gameRules.locatorBar` → `world.gameRules.playerWaypoints =
  PlayerWaypointsMode.Off` (2026-12-10 แก้เป็น property ตาม `@minecraft/server`
  2.13.0-beta; ตรวจด้วย `test/api.js GameRules` แล้วมี `playerWaypoints`) · อัป `package.json` เป็น
  `2.13.0-beta.1.26.70-stable` / `2.5.0-beta.1.26.70-stable` / `vanilla-data 1.26.70`
- 2026-12-10 — 1.26.70 ไม่มี breaking change ที่กระทบ `scripts/` — เพิ่ม
  `gamerule invisiblearmor false` ใน `uhcSetup` / `uhcReset` / `uhcEnd`
  (`commands/uhcCommands.js`) เพราะ `GameRules` API ยังไม่มี property นี้
  (ตั้งผ่าน command เท่านั้น) เพื่อไม่ให้ armor ซ่อนระหว่างแมตช์
- 2026-12-10 — เพิ่ม `test/scriptapi.js` (อ่าน docs ของ Jayly ตาม `index.md`:
  module, class, member, `--code`, `--search`, `--beta`, `--all`)
- 2026-12-10 — `scriptapi.js` เป็นภาษาอังกฤษทั้งหมด และใช้ `--deep=server`
  โหลดครบ 1,452 หน้า (9 MB) — `C/Player-beta.json` มี 121 members + 2 examples
- 2026-12-10 — `scriptapi.js` อ่านตัวอย่างระดับคลาส (`examples`: demo.ts, Source ฯลฯ)
  และมี `--deep=MODULE` โหลดหน้าคลาสเต็มทั้ง module
- 2026-12-10 — cache ของ `scriptapi.js` แยกโฟลเดอร์ตาม module
  (`test/scriptapi-data/modules/<module>/E|C|I|V|F|T/*.json`, beta มี suffix `-beta`)
- 2026-12-10 — แก้ `test/scriptapi.js` ตาม code review: fetch timeout 20 วินาที +
  retry 1 ครั้ง, cache หน้าเสีย/`index.json` เสียอ่านใหม่ไม่ทำให้คำสั่งตาย,
  `--member` ที่ไม่มีชื่อคลาสแจ้ง error exit 2, เพิ่ม `--limit=N`,
  เตือนเมื่อไม่มีหน้า beta/stable ตามที่ขอ, JSDoc typedef + `module.exports`
- 2026-12-10 — เขียน `test/changelog.js` ใหม่ตาม code review: JSDoc typedef,
  fetch timeout 20 วินาที, cache เสียไม่ทำให้ `--list` พัง, ตรวจ `--section=` ว่าง,
  เขียน cache แบบ atomic, export ฟังก์ชัน pure สำหรับทดสอบ
- 2026-12-10 — `test/changelog.js` เก็บข้อมูลที่อ่านแล้วเป็น JSON ใน
  `test/changelog-data/` (26.20–26.70) ใช้ `--refresh` เพื่ออัปเดต
- 2026-12-10 — เพิ่ม `test/changelog.js` (อ่าน changelog ตามเวอร์ชัน,
  `--section`, `--grep`, `--file`; feedback.minecraft.net ตอบ 403 จึงใช้ mcbe.news แทน)
- 2026-12-10 — ตั้งหน้าที่หลักเป็น "อัปเดต `scripts/` ตามเวอร์ชัน Bedrock ล่าสุด"
  พร้อมแหล่งอ่าน (changelog Bedrock, `index.md`) และรายการ API ที่ต้องเช็ค
- 2026-12-10 — อัป manifest 2 pack + world json เป็น `26BETA07`, `1.0.7`, `1.26.70`,
  `@minecraft/server` 2.13.0-beta, `@minecraft/server-ui` 2.5.0-beta
- 2026-12-10 — เขียน `AGENTS.md` ใหม่ อ้างเฉพาะไฟล์ที่มีอยู่จริง + สรุป Script API v26.70
- 2026-12-10 — เพิ่ม `test/structure.js` และวิธีใช้ใน `AGENTS.md`
