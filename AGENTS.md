# AGENTS.md — UHCRun (UHC Bedrock addon)

ไฟล์นี้เป็นเอกสารหลักของโปรเจกต์ อ้างเฉพาะไฟล์ที่มีอยู่จริงตอนนี้
สคริปต์อยู่ที่ `behavior_packs/uhcrun-b/scripts` จุดเริ่มต้นคือ `main.js`

## ไฟล์ที่มีในโปรเจกต์ตอนนี้

| ไฟล์ / โฟลเดอร์ | ใช้ทำอะไร |
|---|---|
| `AGENTS.md` | เอกสารนี้ — กฎ, ค่าคงที่, ข้อควรระวัง |
| `ARCHITECTURE.md` | แผนที่สถาปัตยกรรมของ `scripts/`: เลเยอร์, event ทั้ง 20 ตัว, ฟีเจอร์, plugin, shared, command, UI, flow การทำงาน |
| `DESIGN.md` | ดีไซน์ของ `scripts/`: pattern ที่ใช้, เจ้าของ state แต่ละตัว, data model, อัลกอริทึม (batcher, tree felling, border, block filler, CPS), error policy, trade-off |
| `IMPLEMENTATION.md` | รายละเอียดระดับไฟล์: export ของทั้ง 130 ไฟล์, ค่าคงที่จริง, โน้ตการทำงานของแต่ละระบบ, quirk ที่มีอยู่, วิธีตรวจ |
| `MEMORY.md` | ความจำโปรเจกต์ (facts ที่ต้องตรวจซ้ำ) |
| `index.md` | รวมลิงก์เอกสาร Minecraft Bedrock |
| `package.json` | dependency ของ `@minecraft/*` สำหรับ editor/autocomplete |
| `behavior_packs/uhcrun-b/` | ตัว addon: `manifest.json`, `scripts/`, `functions/`, `entities/`, `recipes/`, `loot_tables/`, `structures/`, `features/`, `feature_rules/`, `trading/` |
| `resource_packs/uhcrun-r/` | resource pack (texture, UI) |
| `world_behavior_packs.json`, `world_resource_packs.json` | ผูก pack เข้ากับ world นี้ |
| `level.dat`, `levelname.txt`, `db/` | ข้อมูล world (อย่าแก้มือ) |
| `log.log` | log ของเซิร์ฟเวอร์ |
| `test/` | เครื่องมือรันด้วย `node` — `structure.js`, `changelog.js`, `scriptapi.js`, `apicheck.js`, `api.js`, `flowchart.js`, `unit.js` (รัน `node test/unit.js`) |
| `test/changelog-data/` | ข้อมูล changelog ที่แยกหัวข้อแล้ว (JSON ต่อเวอร์ชัน) |
| `test/flowchart-data/` | ผลลัพธ์ของ `flowchart.js` (`graph.json`, `flowchart.md`) — อยู่ใน `.gitignore` |
| `test/unit/` | ไฟล์เทสต์ `*.test.js`, `register.js`, `hooks.mjs`, `stub-table.cjs`, `event-stubs.js`, `support.js` (`makePlayer`, `resetAddonState`), `mock/` (ใช้จาก `test/unit.js`) |
| `.agents/skills/` | skill ของ Bedrock Script API (`server`, `server-ui`, `server-admin`, `server-net`, `vanilla-data` ฯลฯ) |

## สรุป Minecraft Bedrock Script API v26.70

Script API คือชุด API สำหรับเขียน Add-on และระบบเกมด้วย JavaScript/TypeScript
ใน Minecraft Bedrock Edition แยกเป็น Modules ตามหน้าที่

`v26.70` คือเวอร์ชันของเอกสาร ไม่ใช่เวอร์ชันของ module — แต่ละ module
มีเลขเวอร์ชันของตัวเอง (เช่น `@minecraft/server` เป็น 2.x.x)

### Modules

| Module | เวอร์ชันในเอกสาร | หน้าที่ |
|---|---|---|
| `@minecraft/common` | 1.3.0 | type และ error ที่ module อื่นใช้ร่วม |
| `@minecraft/server` | 2.12.0 (stable) | API หลัก: world, player, entity, block, item, event |
| `@minecraft/server` | 2.13.0-beta | API หลักเวอร์ชันทดลอง |
| `@minecraft/server-ui` | 2.4.0 (stable) | ฟอร์มและเมนูในเกม |
| `@minecraft/server-ui` | 2.5.0-beta | UI เวอร์ชันทดลอง |
| `@minecraft/server-gametest` | 1.0.0-beta | เขียน test, สร้างผู้เล่นจำลอง |
| `@minecraft/server-net` | 1.0.0-beta | HTTP / WebSocket (BDS เท่านั้น) |
| `@minecraft/server-admin` | 1.0.0-beta | จัดการ Dedicated Server |
| `@minecraft/server-editor` | 0.1.0-beta | ส่วนขยายของ Minecraft Editor |
| `@minecraft/server-graphics` | 1.0.0 / 1.1.0-beta | แสง สี น้ำ บรรยากาศ |
| `@minecraft/debug-utilities` | 1.0.0-beta | วาดรูป/ข้อความ debug, วัดเวลา |
| `@minecraft/diagnostics` | 1.0.0-beta | ตรวจหาและวิเคราะห์ปัญหา |
| `@minecraft/gameplay-utilities` | — | helper เช่น `nextEvent()` (ต้องลงเพิ่ม) |
| `@minecraft/math` | — | เวกเตอร์และคณิตศาสตร์ (ต้องลงเพิ่ม) |
| `@minecraft/vanilla-data` | — | ชื่อ id ของ block/item/entity (ต้องลงเพิ่ม) |

### Stable กับ Beta

| ประเภท | ความหมาย |
|---|---|
| Stable | ใช้ได้จริง เน้นความเข้ากันได้ |
| Beta | ทดลอง อาจเปลี่ยนได้ ไม่รับประกันความเข้ากันได้ |

Beta ต้องเปิด Beta APIs Experiment ใน world และต้องประกาศเวอร์ชันใน
`manifest.json` ให้ตรง

### แนวทางใช้ในโปรเจกต์นี้

1. ระบบเกมหลัก → `@minecraft/server`
2. UI / ฟอร์ม → `@minecraft/server-ui`
3. Event → subscribe ใน `events/*` แล้วส่งต่อผ่าน `runEventHandlers()`
4. เก็บข้อมูล → Dynamic Properties
5. Test → `@minecraft/server-gametest`
6. Debug → `@minecraft/debug-utilities`, `diagnostics`

## เวอร์ชันจริงของโปรเจกต์ (manifest ชนะเสมอ)

`behavior_packs/uhcrun-b/manifest.json`: header `26BETA07`, pack version `1.0.7`,
`min_engine_version` 1.26.70, dependencies `@minecraft/server` **2.13.0-beta**
และ `@minecraft/server-ui` **2.5.0-beta**
`resource_packs/uhcrun-r/manifest.json` ใช้ header/version/min_engine เดียวกัน
`world_behavior_packs.json` / `world_resource_packs.json` ต้องใส่ version `[1, 0, 7]`
ให้ตรง pack ไม่งั้น world จะไม่โหลด pack
ถ้าเอกสารกับ manifest ขัดกัน ให้เชื่อ manifest

`package.json` ใช้สำหรับ autocomplete และ `test/api.js` เท่านั้น
กติกาเวอร์ชัน: **Stable Beta ล่าสุด ถ้าไม่มีจึงใช้ Stable** (ที่มา:
<https://solightzz.github.io/bedrocknpm/>)

| package | version |
|---|---|
| `@minecraft/server` | `2.13.0-beta.1.26.70-stable` |
| `@minecraft/server-ui` | `2.5.0-beta.1.26.70-stable` |
| `debug-utilities`, `server-admin`, `server-net` | `1.0.0-beta.1.26.70-stable` |
| `server-editor` | `0.1.0-beta.1.26.70-stable` |
| `server-gametest` | `1.0.0-beta.1.26.70-stable` |
| `vanilla-data` | `1.26.70` |
| `common` | `1.3.0` |

ติดตั้งด้วย `npm install` — `.npmrc` ตั้ง `legacy-peer-deps=true`
เพราะ `server-admin`/`server-net` ประกาศ peer `@minecraft/server@^2.9.0`
ซึ่งไม่รับ pre-release (เกมยังใช้ manifest ไม่ใช้ package.json)
ไม่มี build step — แก้ `.js` แล้วรันได้เลย

## โครงสร้างโค้ด

ภาพรวมเชิงสถาปัตยกรรม (เลเยอร์, ตาราง event, flow การทำงาน, วิธีเพิ่มโค้ด)
อยู่ใน [`ARCHITECTURE.md`](ARCHITECTURE.md) เหตุผลการออกแบบ (pattern, เจ้าของ state,
อัลกอริทึม, trade-off) อยู่ใน [`DESIGN.md`](DESIGN.md) รายละเอียดระดับไฟล์
(export, ค่าคงที่, quirk) อยู่ใน [`IMPLEMENTATION.md`](IMPLEMENTATION.md)
เอกสารนี้สรุปกฎที่ต้องทำตาม

- `main.js` เป็น side-effect import อย่างเดียว: 20 ไฟล์ `events/*` + 7 ไฟล์ `ui/*`
  ถ้าเพิ่ม event subscription หรือ UI entry ต้องเพิ่ม import ที่นี่ (UI
  ลงทะเบียนตัวเองกับ `shared/MenuRouter.js` ตอนโหลด ถ้าไม่ import ก็เปิดไม่ได้)
- ทิศทาง dependency: `events/` → `features/` | `plugin/` | `ui/` และ
  `features/` ห้าม import `ui/` ให้เรียกผ่าน `go(player, name)` จาก
  `shared/MenuRouter.js` แทน (UI ลงทะเบียนชื่อไว้เอง)
- `events/world-*.js` 1 ไฟล์ = 1 event แล้ว fan out ผ่าน `runEventHandlers()`
  (`shared/Util.js`) ซึ่ง try/catch แยกทุก handler ตัวหนึ่งพังไม่ล้มตัวอื่น
- `plugin/*/` เป็น MVC: `Controller.js` (รับ event) → `Model.js` (config/state)
  → `Service.js` (side effect) — event เรียก Controller ไม่เรียก Service ตรง ๆ
  plugin ที่มี: anticheat-cps, auto-smelt, axe, block-interact-guard, enchant,
  fishing-hod, item-consume-effects, item-pickup, knockback, plate-knockback,
  projectile-hit-sounds, tnt-instant
- `features/` : border, block-filler, cache, death, kill, leaderboard, match,
  rank, revive, stats, team
- `shared/` : `Util.js`, `ErrorHandler.js`, `Debug.js`, `CacheRegistry.js`,
  `LRUMap.js`, `MessageBatcher.js`, `AddEffectBatcher.js`, `State_Queue.js`,
  `MenuRouter.js`, `BatchPlayers.js`, `OpQueue.js`
- `shared/components/` — ชิ้นส่วนที่ใช้ซ้ำ แทน logic ที่เคยเขียนซ้ำใน `plugin/*`:
  `Cooldown.js` (กันเรียกซ้ำต่อ key ด้วย LRUMap/Map), `SoundCycle.js` (ไล่รายการเสียงวน),
  `HeldItem.js` `wearHeldItem()` (สึกหรอไอเท็มในมือ + เสียงตอนแตก)
- `shared/OpQueue.js` component คิว FIFO แบบ head index — API: `push`, `peek`,
  `at(i)`, `shift`, `take(n)`, `drain`, `pop`, `removeAt(i)`, `clear`, `toArray`,
  `[Symbol.iterator]`, `length`, `isEmpty` ใช้แทน `array.shift()`/`splice(0,n)`
  ที่เป็น O(n) ต่อครั้ง ทำให้คิวยาวไม่กลายเป็น O(n²)
  ใช้ใน `MessageBatcher.js`, `AddEffectBatcher.js`, `BlockFillerFillQueue.js`,
  `plugin/axe/Model.js`, `plugin/item-pickup/Model.js`, `State_Queue.js`
  (deathQueue ยังเป็น array เพราะจำกัด 64)
- `shared/Debug.js` รวมเครื่องมือ debug: `debugLog/Info/Warn/Error`, `debugTable`,
  `debugGroup`, `debugCount`, `debugTime/TimeEnd`, `debugTrace`, `debugAssert`,
  และ `createTestRunner()` — ปิดไว้เริ่มต้น เปิดด้วย `setDebugEnabled(true)`
  และมี fallback เมื่อ console ของเกมไม่มี table/group/count/time
- `shared/ErrorHandler.js` รวม helper เรื่อง error ทั้งหมด: `safeTask`, `tryCatch`,
  `tryAsync`, `handleAsync`, `propagate`, `assert`, `UhcError`, `logError`,
  `logWarn` — `Util.js` re-export ต่อให้ ของเดิมจึงยังใช้ได้
- `ui/` : `menu/`, `rank/`, `revive/`, `team/` — ใช้ `shared/MenuRouter.js`
  (`setNav` ตอนโหลด, `go` ตอนเปิดเมนู)
- `shared/BatchPlayers.js` `batchPlayers(players, step, { batchSize,
  intervalTicks, onDone })` เป็นเจ้าของเดียวของการไล่ผู้เล่นข้าม tick
  (`commands/playerUtil.js` `batch()` เรียกตัวนี้) — ห้ามเขียน
  `system.runInterval` ไล่ผู้เล่นเองในไฟล์ใหม่
- ค่าปรับแต่งอยู่ใน `constants/game.js`: `CONFIG`, `DP_SIZE_LIMIT`,
  `GLOBAL_BORDER_LIMIT`, `PLACE_BLOCK_LOCK_RADIUS`, `PVP_TICK_BASE`, `PVP_DELAY`,
  `TEAMS` (9 ทีม), `SPAWN_CONFIG`, `TICKING_AREAS`

## Commands (10 ตัว)

ลงทะเบียนใน `scripts/commands/CustomCommands.js` ผ่าน `CommandMap` ใน
`system.beforeEvents.startup` — เพิ่ม command = เพิ่ม entry ใน `CommandMap`
ทุกตัวเป็น GameDirectors ยกเว้น `addon:tpa` (Any)

| Command | ทำอะไร |
|---|---|
| `addon:uhcsetup` | โหลด structure `uhc1`, ticking areas, gamerules, spawn NPC |
| `addon:uhcstart` | กระจายผู้เล่น, เริ่มเวลาแข่ง, เปิด PVP |
| `addon:uhcend` | จบแมตช์, ล้าง effect, คืน gamerules |
| `addon:uhcreset` | รีเซ็ตข้อมูลแมตช์ + inventory, spawn NPC |
| `addon:tpa` | เมนูขอวาร์ปไปหาผู้เล่น |
| `addon:gui` | เปิดเมนู admin หลัก |
| `addon:check` | พิมพ์ขนาด cache ตอนรัน |
| `addon:db` | พิมพ์ขนาด DP, จำนวน entry, จำนวนผู้เล่นบน scoreboard |
| `addon:clear` | ล้าง cache ของแมตช์ (เก็บ stats สะสม) |
| `addon:clearall` | ล้างทุก cache รวม stats ผู้เล่น/ทีม |

## Workflow

- ไม่มี build, lint หรือ format step — แก้ `.js` โดยตรง
- unit test (ไม่ต้องเปิดเกม): `node test/unit.js` — ปัจจุบัน 419 เทสต์
  (`test/unit/mainload.test.js` วัดเวลาโหลด `main.js` แบบ cold แล้วเทียบเพดาน
  1200 ms เพื่อจับการถดถอย; `test/unit/player54.test.js` มี sweep 1–54 ผู้เล่น
  ตรวจการส่งข้อความแบบ deterministic และเพดานเวลาต่อ tick 100 ms
  (กันการถดถอย ไม่ใช่ MSPT จริง); `test/unit/events-wiring.test.js`
  เปลี่ยนฟีเจอร์เป็น spy ผ่าน `event-stubs.js` แล้วตรวจว่า `events/*` เรียก
  ฟีเจอร์ถูกตัวพร้อม event object; `test/unit/events-null.test.js` ยิง event
  เป็น `null` ทุกตัว)`
  (`test/unit/plugin-model-service.test.js` ตรวจ Model/Service ของ `plugin/*`
  ตรง ๆ: ค่าคงที่, cache, cooldown, effect และข้อความ)
  (`test/unit/features-leaderboard-team-death.test.js` ตรวจ leaderboard data
  และ NPC, TeamActions/TeamManager และ DeathManager ด้วย scoreboard/cache จริง)
  (`test/unit/player54.test.js` จำลองผู้เล่น 54 คน + วัดเวลาที่ผ่านใน mock,
  `test/unit/borderparticle.test.js` ตรวจหน้าต่าง 32 + 22 และเพดาน `spawnParticle`)
- ตรวจชื่อ API ด้วย `node test/apicheck.js` (เร็ว ไม่ต้องรันเกม)
- BDS cache ES module ใน memory: แก้สคริปต์แล้วต้องรีสตาร์ทเซิร์ฟเวอร์
  (`/reload` ไม่น่าเชื่อถือ)
- deploy: วาง `behavior_packs/uhcrun-b/` + `resource_packs/uhcrun-r/` ลง world
  แล้วเปิดด้วย `addon:uhcsetup`

## การอัปเดตเวอร์ชัน

หน้าที่หลักของโปรเจกต์: ทำให้ `scripts/` ทำงานกับ Bedrock เวอร์ชันล่าสุด

1. ดูเวอร์ชันปัจจุบันใน `behavior_packs/uhcrun-b/manifest.json`
2. อ่าน changelog **Bedrock เท่านั้น** (ห้ามใช้ Java):
   <https://feedback.minecraft.net/hc/en-us/sections/360001186971-Release-Changelogs>
3. อ่าน doc ของ module ที่ใช้ใน [`index.md`](index.md) หมวด 1–2
4. แก้ `scripts/` จุดที่ API เปลี่ยน
5. อัปเวอร์ชันให้ตรงกัน 4 ไฟล์: manifest 2 pack + `world_behavior_packs.json`
   + `world_resource_packs.json`
6. อัปเดตเอกสารนี้และ `MEMORY.md` เมื่อข้อเท็จจริงเปลี่ยน

## เครื่องมือ: `test/changelog.js`

อ่าน changelog Bedrock แล้วแยกหัวข้อให้อ่านง่าย

```
node test/changelog.js 26.70              # รายการหัวข้อหลัก
node test/changelog.js 26.70 --section=API  # เนื้อหาส่วน API
node test/changelog.js 26.70 --grep=Script API
node test/changelog.js --file=page.html  # ไฟล์ HTML ที่บันทึกเอง
node test/changelog.js --list           # ดูเวอร์ชันที่บันทึกไว้
node test/changelog.js 26.70 --refresh  # ดาวน์โหลดใหม่ทับ cache
  --sections  --section=NAME  --grep=TEXT  --json  --no-mirror  --help
```

ข้อมูลที่อ่านแล้วเก็บเป็น JSON ใน `test/changelog-data/bedrock_<ver>.json`
รันครั้งต่อไปจึงอ่านไฟล์เล็กในเครื่อง (~0.1 วินาที) ไม่ต้องโหลดหน้าเว็บ

`feedback.minecraft.net` บล็อกบอท (HTTP 403) สคริปต์จะอ่านจาก `mcbe.news`
เวอร์ชันเดียวกันแทนและบอกให้ทราบ ถ้าต้องการหัวข้อตรงตามเว็บทางการ
ให้บันทึกหน้าเว็บแล้วใช้ `--file=PATH`

## เครื่องมือ: `test/scriptapi.js`

อ่าน Script API docs ของ Jayly (ตรงกับ `index.md` หมวด 2) มี signature, คำอธิบาย,
parameter, ค่าที่คืน และโค้ดตัวอย่าง

```
node test/scriptapi.js                      # รายชื่อ module
node test/scriptapi.js --search=teleport    # ค้นทุก symbol
node test/scriptapi.js Player               # สมาชิกของคลาส
node test/scriptapi.js Player.teleport      # signature + doc + code
node test/scriptapi.js --module=server-ui   # หน้า module
node test/scriptapi.js --module=server --beta # หน้า beta (v2.13.0-beta)
node test/scriptapi.js Player --beta        # class หน้า beta (property 44 แทน 37)
node test/scriptapi.js classes/_minecraft_server.Player-1.html#teleport  # เปิดหน้าตรง ๆ
node test/scriptapi.js --all                # ดาวน์โหลดทุก module เก็บลงโฟลเดอร์
node test/scriptapi.js --deep=server-ui     # หน้าคลาสเต็มทุกหน้า (พร้อม code)
node test/scriptapi.js --deep=server        # 1,452 หน้า (stable + beta)
node test/scriptapi.js ActionFormData --code # เฉพาะตัวอย่างโค้ด
  --member=NAME  --beta  --json  --refresh  --list  --help
  --limit=N    (จำนวนผลค้นหาสูงสุด ค่าเริ่มต้น 40)
```

รับได้ทั้งชื่อ symbol, path ของหน้า (`classes/...html`) และ URL เต็ม
แต่ละ symbol มี 2 หน้า: stable (`X.html`) และ beta (`X-1.html`) — `--beta`เลือกหน้า beta

```
test/scriptapi-data/
  index.json                 ดัชนีทั้งเว็บ (symbol, kind, url)
  modules.html.json          หน้ารวม module
  modules/<module>/          แยกโฟลเดอร์ตาม module
    module.json              หน้า stable
    module-beta.json         หน้า beta
    E/  C/  I/  V/  F/  T/   แยกตามชนิด: enum, class, interface,
                             variable, function, type alias
      Player.json            หน้าคลาสเต็ม (signature, doc, code)
      Player-beta.json       หน้า beta
```

`--all` ดาวน์โหลดทุก module (16 หน้า) แล้วเขียนไฟล์รายชื่อ symbol
`--deep=MODULE` โหลดหน้าคลาสเต็มทุกหน้าของ module นั้น
ครั้งแรกที่เปิดหน้าคลาส ระบบจะโหลดหน้านั้นแล้วเก็บไฟล์เต็มไว้เอง
รันซ้ำจึงเร็วและไม่ต้องต่อเน็ต

หน้าคลาสที่โหลดเต็มมี: `doc` (คำอธิบายคลาส), `examples` (ชื่อ + โค้ดเต็ม
เช่น demo.ts, Source), `groups` (Constructors / Properties / Methods)
method แต่ละตัวมี `signatures`, `params`, `returns`, `examples` ของตัวเอง

ข้อมูลที่โหลดครบแล้ว: `server` 1,452 หน้า (9 MB), `server-ui` 98 หน้า
สคริปต์และข้อความที่พิมพ์ออกมาทั้งหมดเป็นภาษาอังกฤษ

## เครื่องมือ: `test/structure.js`

อ่านโครงสร้างโฟลเดอร์ใดก็ได้ ใช้ Node.js (`node`) ไม่เกี่ยวกับตัว addon

```
node test/structure.js [path] [options]

  path          โฟลเดอร์ที่จะอ่าน (ไม่ใส่ = ภาพรวมโปรเจกต์)
  --depth=N     ลึกเท่าไร (ค่าเริ่มต้น 3)
  --size        แสดงขนาดไฟล์
  --dirs        ดูแค่โฟลเดอร์
  --files       ดูแค่ไฟล์
  --all         ดูทั้งคู่ (ค่าเริ่มต้น)
  --path        แสดง path เต็มของแต่ละรายการ
  --help        วิธีใช้
```

ตัวอย่าง: `node test/structure.js resource_packs --dirs --path`
ข้าม `.agents/`, `db/`, `.cloud-attachments/`, `node_modules/`, `.git/`
และไฟล์/โฟลเดอร์ที่ขึ้นต้นด้วย `.`

## เครื่องมือ: `test/apicheck.js`

ตรวจชื่อ API ที่สคริปต์เรียก เทียบกับ `index.d.ts` ของ `@minecraft/server`
ตัวเลือกเวอร์ชันมาจาก npm registry (ตัวเดียวกับ
<https://solightzz.github.io/bedrocknpm/>)

**กติกาเวอร์ชัน: ใช้ Stable Beta ก่อน ถ้าไม่มีจึงใช้ Stable**
แหล่งข้อมูลอันดับแรก: `node_modules/@minecraft/server/index.d.ts`
ที่ `npm install` ไว้ (ไม่ต้องต่อเน็ต) ถ้ายังไม่ได้ติดตั้ง จึงดาวน์โหลด
แล้วเก็บแคชเป็น `.d.ts` ใน `test/bedrocknpm-data/`
`--refresh` จะข้าม `node_modules` ไปดาวน์โหลดใหม่

```
node test/apicheck.js              # Stable Beta, ไม่มีจึง Stable
node test/apicheck.js --stable     # บังคับ Stable (ดาวน์โหลด)
node test/apicheck.js --refresh    # ข้าม node_modules แล้วดาวน์โหลดใหม่
node test/apicheck.js --path=DIR   # ตรวจโฟลเดอร์อื่น
node test/apicheck.js --json       # ผลแบบ JSON
node test/apicheck.js --help
```

ตรวจ 2 อย่าง: `gameRules.<name>` ต้องเป็น property ของ `GameRules`
และ `<Enum>.<Member>` ต้องเป็นสมาชิกของ enum นั้น (75 enum)
เจอชื่อแปลก → exit 1 และพิมพ์ `ไฟล์:บรรทัด`
ปัจจุบัน: 130 ไฟล์ `.js`, 38 GameRules properties + 75 enum
(Stable Beta `2.13.0-beta.1.26.70-stable`)

## เครื่องมือ: `test/flowchart.js`

อ่าน import ของ `scripts/` แล้วพิมพ์ Mermaid `flowchart TD`
ใช้ Node.js (`node`) ไม่ต่อเน็ต ไม่แตะตัว addon

```
node test/flowchart.js                     # จัดกลุ่มตามโฟลเดอร์
node test/flowchart.js --external          # เพิ่ม @minecraft/* เป็น node
node test/flowchart.js --no-groups         # กราฟแบนกราฟเดียว
node test/flowchart.js --json              # ข้อมูลกราฟแบบ JSON
node test/flowchart.js --md                # Markdown mermaid block
node test/flowchart.js --no-save           # ไม่เขียน test/flowchart-data/
node test/flowchart.js --out=FILE          # เขียนผลลัพธ์ลงไฟล์ (หรือ --out FILE)
  --help
```

ตัวแยกวิเคราะห์เป็น lexer เล็ก ๆ ที่ข้าม comment, string และ template literal
จึงไม่นับ import ที่อยู่ในข้อความ รองรับ static import, dynamic `import()`
และ `export … from` แล้วตัด edge ที่ซ้ำออก (เทียบจากไฟล์ปลายทาง)

ทุกครั้งที่รันจะเขียน `test/flowchart-data/graph.json` + `flowchart.md`
(โฟลเดอร์นี้อยู่ใน `.gitignore`) ไฟล์ที่เขียนใช้กราฟเต็มเสมอ
ไม่ขึ้นกับ `--external`, `--no-groups` หรือ `--json`
path ของ `--out` อ้างจาก project root · option ที่ไม่รู้จักหรือ
`--json` คู่กับ `--md` → exit 2

ปัจจุบัน: 130 ไฟล์, 572 edge, 0 edge ซ้ำ, 0 relative import ที่หาไม่เจอ

## เครื่องมือ: `test/unit.js`

รัน unit test ด้วย Node.js ไม่ต้องเปิดเกม

```
node test/unit.js              # รันทุก *.test.js ใน test/unit/
node test/unit.js events       # รันเฉพาะชื่อไฟล์ที่มีคำว่า events
node test/unit.js --help
```

`package.json` เป็น CommonJS แต่ไฟล์เทสต์เป็น ES module — ตัวรันใส่
`--import test/unit/register.js` ให้เอง (`hooks.mjs` map `@minecraft/server`
ไปที่ mock ใน `test/unit/mock/`) ไฟล์เทสต์และ loader อยู่ใน `test/unit/`
ชื่อที่ไม่ตรงกับไฟล์ใด → exit 1

## เครื่องมือ: `test/api.js`

ค้นชื่อ API ในไฟล์ `.d.ts` ที่ติดตั้งใน `node_modules/@minecraft/`
ตรงกับเวอร์ชันใน `package.json` ทุกตัว ไม่ต้องต่อเน็ต

```
node test/api.js --list                 # module, version, จำนวนชื่อ
node test/api.js Player                 # สมาชิกทั้งหมด (รวมที่สืบทอดมา)
node test/api.js Player.teleport        # signature + คำอธิบาย
node test/api.js --search=teleport      # ค้นชื่อและสมาชิก
node test/api.js ActionFormData --module=server-ui
  --module=NAME  --limit=N  --json  --help
```

`Player` แสดง 120 สมาชิก (รวมของ `Entity`) · ไม่เจอ → exit 1
ถ้า `node_modules` ว่าง ต้องรัน `npm install` ก่อน

## ข้อควรระวัง

- locator bar ใช้ `world.gameRules.playerWaypoints = PlayerWaypointsMode.Off`
  (`GameRules` ไม่มี `locatorBar` แล้ว — ถูกแทนด้วย `playerWaypoints`)
  ส่วน gamerule ที่ยังไม่มี property ใน `world.gameRules` (เช่น invisible armor
  = `invisiblearmor`) ให้ตั้งด้วย `cmd('gamerule <name> <value>')` ใน
  `commands/uhcCommands.js` ห้ามสร้าง property เอง เพราะจะไม่มีผล

- Dynamic Properties จำกัด `DP_SIZE_LIMIT = 900000` (~900KB ต่อ key)
  key ที่ใช้: world `uhc_teamStats`, `uhc_playerStats`, `uhc_ranks`;
  player `uhcrun:team` — วัดด้วย `utf8ByteLength()` (`shared/Util.js`)
  เพราะ Bedrock ไม่มี `TextEncoder` ฝั่งเขียนใช้ `fitsUtf8ByteLimit()`
  `uhc_playerStats` ห่อเป็น `{ v: 1, players }` (สร้างด้วย `serializeStatsPayload()`
  ตัวเดียวเท่านั้น) `uhc_teamStats` เป็น flat map — ถ้าใหญ่เกิน limit
  `StatsManager` จะ prune entry ออฟไลน์ที่ไม่มีความคืบหน้าแล้วลองบันทึกซ้ำ 1 ครั้ง
- cache ของผู้เล่นให้ key ด้วย `player.id` (string) ไม่ใช่ตัว object
  เพราะ object ไม่คงอยู่ข้าม event — ล้างตอนออกด้วย `purgePlayerCacheOnLeave()`
  ยกเว้น `playerStats` ที่ต้องเก็บข้อมูลผู้เล่นออฟไลน์ไว้
- watchdog ฆ่าสคริปต์ที่ช้า: กระจายงานหลายผู้เล่นข้าม tick
  (`commands/playerUtil.js` `batch()`) และทำงานต่อ tick ให้น้อย
- ขอบเขต world: `GLOBAL_BORDER_LIMIT = 500` (±500) และล็อกการวางบล็อกเมื่อ
  รัศมี ≤ `PLACE_BLOCK_LOCK_RADIUS = 16` — แก้ใน `features/border/BorderGuard.js`
  ไม่ใช่ในไฟล์ event
- ทีมรับได้สูงสุด 54 คน (`CONFIG.maxTotalPlayers`) บังคับที่
  `features/team/TeamActions.js`; tag คือ `admin` / `uhc`
- command `uhcsetup|uhcstart|uhcend|uhcreset` มี mutex ใน `commands/lifecycle.js`
  (`beginLifecycle` / `endLifecycle`) — รันทีละตัว
- `events/system-runInterval.js` เป็นเจ้าของงานเป็นคาบ: `handlerHit` ทุก 200 tick,
  `cacheRegistry.cleanupAll` + ล้าง inventory ที่ไม่มีเจ้าของทุก 100 tick
  cache แบบ TTL ใหม่ให้ลงทะเบียนใน `shared/CacheRegistry.js`
- log ด้วย `logError(tag, msg, err)` / `logWarn(tag, msg)` และครอบ try/catch
  รอบ `world.getDimension()`, `player.teleport()`, `dimension.runCommand()`
- งานที่เลื่อนไปทำทีหลัง (`system.run`, `system.runInterval`, `system.runTimeout`,
  callback ของ `forms.show().then`) ต้องห่อด้วย `safeTask(tag, fn)` จาก
  `shared/ErrorHandler.js` (`Util.js` re-export ไว้) — `runEventHandlers()` ดัก sync error และ promise rejection
  ให้แล้ว แต่ไม่ครอบงานที่ถูกเลื่อนออกไป ใช้ `assert(cond, msg, code)` +
  `UhcError` เมื่อต้องโยน error พร้อม code
- `Entity.teleport` โยน error เมื่อวาร์ปข้ามมิติขณะมีผู้โดยสาร — ให้ลงจากพาหนะก่อน

## อ้างอิง

- [Jayly Script API Docs](https://jaylydev.github.io/scriptapi-docs/latest/modules.html)
- [Microsoft Script API Reference](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/?view=minecraft-bedrock-stable)
- [Script Module Versioning](https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/versioning?view=minecraft-bedrock-stable)
- [Bedrock Release Changelogs](https://feedback.minecraft.net/hc/en-us/sections/360001186971-Release-Changelogs) — เฉพาะ Bedrock
- [Minecraft Creator Documentation](https://learn.microsoft.com/en-us/minecraft/creator/?view=minecraft-bedrock-stable)
- ลิงก์อื่น ๆ ทั้งหมดอยู่ใน [`index.md`](index.md)
