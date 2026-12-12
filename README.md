<p align="center">
  <img src="resource_packs/uhcrun-r/textures/ui/title.png" alt="UHCRun Logo" width="600">
</p>

<h1 align="center">UHCRun</h1>

<p align="center">
  <strong>UHC Add-on สำหรับ Minecraft Bedrock Edition</strong><br>
  เกม Ultra Hardcore แบบ Battle Royale ที่สคริปต์จัดการแมตช์ให้ตั้งแต่เริ่มจนจบเกม
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Minecraft-%5B1.26.70%5D-green?style=flat-square" alt="Minecraft 1.26.70">
  <img src="https://img.shields.io/badge/Pack-1.0.7-blue?style=flat-square" alt="Pack version 1.0.7">
  <img src="https://img.shields.io/badge/%40minecraft%2Fserver-2.13.0--beta-orange?style=flat-square" alt="@minecraft/server 2.13.0-beta">
  <img src="https://img.shields.io/badge/Players-54%20%7C%209%20teams-purple?style=flat-square" alt="Players 54, 9 teams">
  <a href="#development"><img src="https://img.shields.io/badge/Tests-419%20passing-brightgreen?style=flat-square" alt="Tests 419 passing"></a>
</p>

---

## สารบัญ

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [How to Play](#how-to-play)
- [Commands](#commands)
- [Project Structure](#project-structure)
- [Development](#development)
- [Documentation](#documentation)
- [Links](#links)

---

## Features

- **วงจรแมตช์ครบชุด** — ตั้งค่าแมตช์ กระจายผู้เล่น เริ่มเกม นับถอยหลังก่อนเปิด PvP จบแมตช์ ประกาศผู้ชนะ และรีเซ็ตแมตช์ใหม่
- **ขอบแมปหดตัว (World Border)** — ลดขนาดตาม checkpoint มีพาร์ติเคิล ทำดาเมจนอกขอบ ล็อกการวางบล็อกเมื่อขอบแคบ และเติมบล็อกนอกขอบสุดท้ายให้เต็ม
- **ทีมและเมนูในเกม** — เลือกทีม ดูอันดับ วาร์ปหาผู้เล่น เมนูแอดมิน และหน้าข้อมูลเครดิต / ฟีเจอร์
- **ชุบชีวิตเพื่อนร่วมทีม** — ใช้หัวผู้เล่น (`minecraft:player_head`) ช่องแชนเนล 8 วินาที ยกเลิกถ้าผู้ชุบเดินเกิน 1 บล็อก และมีคูลดาวน์ 18 วินาที
- **สถิติ อันดับ และกระดานผู้นำ** — เก็บคิล / ตาย คะแนนอันดับ กระดานคะแนนในเกม และ NPC แสดงอันดับ 3 ตัว ข้อมูลอยู่ถาวรด้วย Dynamic Properties ข้ามการรีสตาร์ทเซิร์ฟเวอร์
- **ประกาศคิล** — First Blood, Multi-Kill และ Kill Streak
- **กฎเกมเสริม 12 plugin** — หลอมแร่อัตโนมัติเมื่อขุด ตัดต้นไม้ทั้งต้น TNT จุดระเบิดทันที ตีกระเด็นแบบกำหนดเอง กันตีรัวเกิน 18 CPS (เตะที่ 24 CPS) บังคับ Efficiency IV ให้เครื่องมือขุด และอื่น ๆ
- **เร็วพอสำหรับ 54 ผู้เล่น** — ส่งข้อความ / เสียง / เอฟเฟกต์แบบ batch กระจายงานข้าม tick และจำกัดงานต่อ tick เพื่อไม่ให้ watchdog ฆ่าสคริปต์

## Requirements

| รายการ | เวอร์ชัน |
|---|---|
| Minecraft Bedrock | `1.26.70` (`min_engine_version`) |
| Pack | `1.0.7` — header `26BETA07` |
| `@minecraft/server` | `2.13.0-beta` |
| `@minecraft/server-ui` | `2.5.0-beta` |
| ผู้เล่นสูงสุด | 54 คน แบ่ง 9 ทีม (`team1`–`team9`) |

> [!IMPORTANT]
> เปิด **Beta APIs Experimental Toggle** ใน world settings เพราะ pack ใช้ Script API เวอร์ชัน beta

> [!NOTE]
> เวอร์ชันจริงใน [`behavior_packs/uhcrun-b/manifest.json`](behavior_packs/uhcrun-b/manifest.json) ชนะเอกสารทั้งหมด ถ้าข้อมูลขัดกันให้เชื่อ manifest

## Installation

1. คัดลอกโฟลเดอร์เข้า world:
   - `behavior_packs/uhcrun-b/`
   - `resource_packs/uhcrun-r/`
2. ตั้งค่าเวอร์ชันใน `world_behavior_packs.json` และ `world_resource_packs.json` เป็น `[1, 0, 7]` ให้ตรงกับ manifest ไม่งั้น world จะไม่โหลด pack
3. เปิด Beta APIs Experimental Toggle ใน world settings
4. เข้าเกมแล้วรันคำสั่ง:

```text
/addon:uhcsetup
```

คำสั่งนี้จะโหลดโครงสร้าง `uhc1` ตั้ง ticking area และ gamerule และสร้าง NPC กระดานอันดับ

## How to Play

1. ผู้เล่นเลือกทีมจากเมนูในเกม (`addon:gui` แล้วเลือก **Team**)
2. แอดมินรัน `addon:uhcsetup` เตรียมสนาม แล้วรัน `addon:uhcstart` เริ่มแมตช์
3. ระบบกระจายผู้เล่น เริ่มจับเวลา และเปิด PvP หลังนับถอยหลัง
4. เล่นจนเหลือทีมสุดท้าย ขอบแมปจะบีบพื้นที่เรื่อย ๆ จนจบแมตช์
5. แอดมินใช้ `addon:uhcend` จบแมตช์ทันที หรือ `addon:uhcreset` รีเซ็ตเพื่อเริ่มแมตช์ใหม่

## Commands

ทุกคำสั่งเป็น GameDirector ยกเว้น `addon:tpa` (ทุกคนใช้ได้) ลงทะเบียนใน [`scripts/commands/CustomCommands.js`](behavior_packs/uhcrun-b/scripts/commands/CustomCommands.js)

| Command | ทำอะไร |
|---|---|
| `addon:uhcsetup` | โหลดโครงสร้าง `uhc1` ตั้ง ticking area และ gamerule สร้าง NPC |
| `addon:uhcstart` | กระจายผู้เล่น เริ่มเวลาแข่ง และเปิด PvP |
| `addon:uhcend` | จบแมตช์ ล้าง effect และคืน gamerule |
| `addon:uhcreset` | รีเซ็ตข้อมูลแมตช์และ inventory แล้วสร้าง NPC ใหม่ |
| `addon:tpa` | เปิดเมนูขอวาร์ปไปหาผู้เล่นอื่น |
| `addon:gui` | เปิดเมนูหลักของแอดมิน |
| `addon:check` | พิมพ์ขนาด cache ขณะรัน |
| `addon:db` | พิมพ์ขนาดข้อมูลที่เก็บและจำนวนผู้เล่นบน scoreboard |
| `addon:clear` | ล้าง cache ของแมตช์ (เก็บสถิติสะสมไว้) |
| `addon:clearall` | ล้างทุก cache รวมสถิติผู้เล่นและทีม |

> [!NOTE]
> คำสั่งวงจรแมตช์ (`uhcsetup` / `uhcstart` / `uhcend` / `uhcreset`) รันได้ทีละคำสั่ง ถ้าคำสั่งหนึ่งกำลังทำงานอยู่ คำสั่งอื่นจะตอบ `Busy`

## Project Structure

สคริปต์อยู่ที่ `behavior_packs/uhcrun-b/scripts/` จุดเริ่มต้นคือ [`main.js`](behavior_packs/uhcrun-b/scripts/main.js)

```text
behavior_packs/uhcrun-b/scripts/
├── main.js       # จุดเริ่มต้น: import event 20 ตัว + UI 7 ตัว
├── events/       # 1 ไฟล์ต่อ 1 Bedrock event
├── features/     # โลจิกหลักของเกม
├── plugin/       # กฎเกมเล็ก ๆ แบบ MVC (Controller → Model → Service)
├── commands/     # ตัวจัดการคำสั่งทั้ง 10 คำสั่ง
├── ui/           # ฟอร์มและเมนูในเกม
├── shared/       # โครงสร้างพื้นฐานที่ใช้ร่วมกัน
└── constants/    # ค่าปรับแต่งเกม เช่น CONFIG, TEAMS, SPAWN_CONFIG
```

| โฟลเดอร์ | หน้าที่ |
|---|---|
| `events/` | รับ Bedrock event แล้วส่งต่อให้ handler ผ่าน `runEventHandlers()` |
| `features/` | match, team, border, block-filler, death, kill, revive, rank, stats, leaderboard, cache |
| `plugin/` | กฎเกมเสริม 12 ตัว แยก Controller / Model / Service ต่อกฎ |
| `commands/` | คำสั่งวงจรแมตช์ คำสั่งแอดมิน และ `addon:tpa` |
| `ui/` | เมนูหลัก ทีม อันดับ ชุบชีวิต วาร์ป และเมนูแอดมิน |
| `shared/` | batcher, cache, queue, error handler และ debug |
| `constants/` | ค่าคงที่ของเกมใน `game.js` |
| `resource_packs/uhcrun-r/` | texture, UI, เสียง และ particle |
| `test/` | เครื่องมือ Node.js: unit test และตัวตรวจ API |

> [!WARNING]
> `features/` และ `plugin/` ห้าม import `ui/` ให้เปิดเมนูด้วย `go(player, name)` จาก `shared/MenuRouter.js` แทน และ event หรือ UI ใหม่ต้องเพิ่ม import ใน `main.js` ไม่งั้นจะไม่ทำงาน

## Development

ไม่มี build, lint หรือ format step — แก้ไฟล์ `.js` โดยตรง

```bash
npm install                 # ลง @minecraft/* สำหรับ autocomplete และเครื่องมือใน test/
node test/unit.js           # รัน unit test 419 ตัว ไม่ต้องเปิดเกม
node test/unit.js events    # รันเฉพาะเทสต์ที่มีคำว่า events ในชื่อไฟล์
node test/apicheck.js       # ตรวจชื่อ gameRules และ enum เทียบกับ @minecraft/server
node test/flowchart.js      # พิมพ์กราฟ import ของ scripts/
node test/structure.js behavior_packs/uhcrun-b/scripts
node test/api.js Player     # ดูสมาชิกและ signature ของ API
```

<details>
<summary><strong>เครื่องมืออื่นใน <code>test/</code></strong></summary>

<br>

- `test/changelog.js` — อ่านและแยกหัวข้อ changelog ของ Bedrock
- `test/scriptapi.js` — อ่านเอกสาร Script API พร้อมตัวอย่างโค้ด
- `test/api.js` — ค้นชื่อ API ในไฟล์ `.d.ts` ที่ติดตั้งไว้

</details>

> [!WARNING]
> BDS เก็บ ES module ไว้ในหน่วยความจำ **แก้สคริปต์แล้วต้องรีสตาร์ทเซิร์ฟเวอร์** การใช้ `/reload` ไม่น่าเชื่อถือ

ข้อควรระวังอื่น ๆ:

- เก็บข้อมูลถาวรด้วย Dynamic Properties (จำกัด 900,000 ไบต์ต่อ key)
- ใช้ `player.id` เป็น key ของ cache เสมอ ไม่ใช้ตัว object ผู้เล่น
- งานที่เลื่อนไป tick ถัดไป (เช่น `system.run`) ให้ครอบด้วย `safeTask()` จาก `shared/ErrorHandler.js`

## Documentation

| ไฟล์ | เนื้อหา |
|---|---|
| [`AGENTS.md`](AGENTS.md) | กฎโปรเจกต์ ค่าคงที่ ข้อควรระวัง และวิธีใช้เครื่องมือใน `test/` |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | แผนที่สถาปัตยกรรม: เลเยอร์, event ทั้ง 20 ตัว, ฟีเจอร์, plugin และ flow การทำงาน |
| [`DESIGN.md`](DESIGN.md) | เหตุผลการออกแบบ: pattern, เจ้าของ state, อัลกอริทึม และ trade-off |
| [`IMPLEMENTATION.md`](IMPLEMENTATION.md) | รายละเอียดระดับไฟล์: export ของทั้ง 130 ไฟล์, ค่าคงที่จริง และ quirk ที่มีอยู่ |
| [`MEMORY.md`](MEMORY.md) | ความจำโปรเจกต์ (ข้อเท็จจริงที่ต้องตรวจซ้ำ) |
| [`index.md`](index.md) | ลิงก์เอกสาร Minecraft Bedrock ทั้งหมด |

## Links

- Repository: [github.com/SolightzZ/UhcRun26](https://github.com/SolightzZ/UhcRun26)
- Jayly Script API Docs: https://jaylydev.github.io/scriptapi-docs/latest/modules.html
- Microsoft Script API Reference: https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/?view=minecraft-bedrock-stable
