# 河谷:第三人稱網頁場景

啟動:`npm.cmd install`(第一次),再執行 `npm.cmd start`。

| 操作 | 按鍵 |
| --- | --- |
| 移動 | W A S D |
| 視角 | 點一下畫面後移動滑鼠(Esc 釋放;不支援鎖定滑鼠時,按住拖曳) |
| 揮刀 | 滑鼠左鍵(第一下點擊是鎖定滑鼠);依序為右上→左下、左上→右下、由左到右橫揮,循環;停手超過 1 秒從第一刀重算 |
| 武器庫 | P 開關(開著時遊戲暫停);方向鍵、W A S D、數字鍵或滑鼠選擇,Enter 或「裝備」換上,Esc 關閉不更換;拖曳可轉動武器 |
| 開傘 / 收傘 | F(拿傘槍時;武器庫裡也能按 F 試看)。撐開是整個傘面打開,收傘時傘面自然垂下,比照片再窄一點 |
| 技能:雷電斬 | Z,往人物面對的方向放出;角色先收刀,左腳跨出的同時開始揮,身體往前探,手把刀由左往右揮過身前(身體不轉),雷電順勢繞過身後成一整圈;只有拿太刀時才會放出(哪些武器能放,看 `src/weapons.js` 的 `skill`);特效播完(約 1.5 秒)才能再放 |
| 技能:雷電衝刺 | X,拿傘槍而且完全收傘時,往人物面對的方向先跑 3 公尺,再放出雷電衝刺約 3.5 公尺,雷電從傘尖往左後、右後兩側延伸;碰到牆會停 |
| 大劍三連斬 | R,只有拿太刀時;往人物面對的方向連斬三刀,每刀帶出一道水浪(slashfx 的 Water Sweep,第三刀是 Water Rising),同時往前踏約 3 公尺(約 2.8 秒,途中不能轉向或跳躍);碰到牆會停 |
| 收刀 / 拔刀 | V,只有拿太刀時;收到右腰會一直掛著,再按一次 V 或直接攻擊就會拔出來 |
| 手機 / 平板 | 左下搖桿移動(推到底是跑步),右下大按鈕是一般攻擊(按住會連續揮),旁邊的 R 是大劍三連斬,手指在其他地方滑動可轉視角;直式、橫式都能玩 |
| 破壞車子 | 用任何武器或技能砍汽車,畫面上方會顯示損壞百分比:先凹陷、掉零件,25% 冒白煙,50% 冒黑煙,到 80% 就爆炸炸毀;爆炸會把人震開、炸到旁邊的車。速克達和腳踏車會被砍倒(按 E 會扶起來騎),堆高機只會晃動和掉漆。重新整理網頁就會復原 |
| 騎車 | 靠近速克達或腳踏車按 E 上車,再按 E 停車並下車;W 前進、S 煞車與倒退、A D 轉彎、空白鍵煞車、Shift 腳踏車加速;騎車時不能揮刀 |
| 開關大地圖 | M |
| 走路 / 跑步 | 直接移動是走路(每秒 1.8 公尺),按住 Shift 是跑步(每秒 7.6 公尺,四個方向都可以);拿太刀時會先把刀收到右腰再跑,停止跑步後再拔出來,跑步中揮砍會直接從腰間拔刀 |
| 跳躍 / 蹲下 | 空白鍵 / C |

- `tools/blender/layout.py`:地形高度、河流、道路、樹木位置。換成真實高程資料時改 `raw_height()`。
- `tools/blender/textures.py`、`assets.py`、`bake.py`:貼圖、模型、光影烘焙,輸出到 `public/assets/`。
- `tools/build-map.ps1`:重建整張地圖(`-Quality low` 可快速預覽)。
- `tools/blender/cars.py`(舊車款,遊戲已改用 `car.glb`,現在只用來決定停車位置和地面陰影):車款外形,尺寸依真實車輛側面照片量出。只改車子時,執行 `assets.py`,再跑 `bake.py -- cars high` 和 `bake.py -- carshadows high`,不用重烤整張地圖。
- `tools/blender/tachi.py`:太刀模型,可單獨執行,輸出 `public/assets/tachi.glb`(加 `-- preview` 會另外算出預覽圖)。
- `tools/blender/umbrella.py`:傘槍的 Blender 版,輸出 `public/assets/umbrella.glb` 和可用 Blender 打開的 `umbrella.blend`。完整執行約 4 分鐘;加 `-- draft` 約 20 秒,貼圖較粗,而且會蓋掉正式的 glb,看完要再完整執行一次。雕花取自同資料夾的 `umbrella-photo.webp`。單獨觀看:`http://localhost:5173/umbrella.html#blender`。
- `src/weapons.js`:武器清單。新增武器就在 `WEAPONS` 加一筆,武器庫會自動列出。
- `src/arsenal.js`、`src/arsenal.css`:P 鍵的武器庫畫面。主色在兩個檔案各有一處(`ACCENT`、`--accent`)。
- `src/hero.js`:第三人稱主角的動作。站、走、跑、跳和大劍三連斬用動作檔的數值(`src/moves.js` 讀取 `public/assets/moves.json`);蹲、揮砍、技能、騎車由程式即時計算。走路和跑步切換的速度改 `PACE`,坐姿改 `SEAT`。
- `tools/moves.py`:把 `peoplemodel` 資料夾裡的 Mixamo 動作 FBX 轉成 `public/assets/moves.json`(只有動作數值,不含人物模型)。換動作檔後執行 `blender -b -P tools/moves.py`,檔名對應改 `CLIPS`。
- `src/body.js`:把這些動作套到 Mixamo 骨架上,包含手指握武器。
- `tools/hero.py`:把 Mixamo 下載的 FBX(要選 With Skin)轉成 `public/assets/hero.glb` 和 `hero-*.webp`。換別的 Mixamo 角色時執行 `blender -b -P tools/hero.py -- "檔名.fbx"`,再依印出的骨頭高度調 `src/hero.js` 開頭的 `HIP`、`ANKLE`、`SHOULDER`。目前是 Mixamo 的 Maria(`Start Walking.fbx`),使用條件依 Adobe Mixamo 的規定。
- `src/follow.js`:第三人稱鏡頭。距離、左右偏移、高度改第一行常數;放技能時的鏡頭改 `SKILL_VIEW`(`side` 是往右後方偏多少,可自由改;其他要和 `tools/slashfx/make.mjs` 的 `SEEN` 配合)。遇到牆和地面會自動靠近,太近時不畫人物。
- `src/weapon.js`:持刀與揮砍動作,所有武器共用。雙手握的武器(太刀)在 `src/weapons.js` 用 `hand`、`second` 設定右手和左手在刀柄上的位置;平常拿刀的姿勢改 `CARRY`(太刀平常是左手拿著垂在身旁、刀尖朝地,揮砍時右手才握上來;垂下的姿勢改 `src/hero.js` 的 `HANG`,收到右腰的位置和動作改 `STOW`,收刀和拔刀的秒數改 `src/weapon.js` 的 `STOW`、`UNSTOW`),撐傘改 `SHADE`,大劍三連斬的速度改 `RATE`,砍中的時段改 `HITS`,水浪出現的時間和大小改 `WAVES`,技能的手臂動作改 `SWEEP`,身體前傾的時間和手的位置改 `LUNGE`。刀光顏色、寬度、時間改 `TRAIL`,動作時間改第一行常數,揮砍順序與方向改 `CUTS`。
- `src/cars.js`:汽車與破壞。各零件能承受幾刀改 `HOLD`,整台車能承受多少改 `FULL`,冒煙和爆炸的百分比改 `STAGES`(`blast` 是爆炸),凹陷深度上限改 `DEEP`,車身顏色明暗改 `TONE`。爆炸的火、碎片和震波在 `src/wrecks.js` 的 `blast()`,震波範圍改 `BLAST`,燃燒秒數改 `FLAMES`。
- `tools/car.py`:把 `othermodel/concept_car.glb` 減面、分成可拆的零件,輸出 `public/assets/car.glb`(執行 `blender -b -P tools/car.py`)。換別的車時要改檔案開頭的比例、輪軸位置和 `part_of()` 的分法。模型是 [Concept Car](https://sketchfab.com/3d-models/concept-car-fdc80c7005cd42cd935048a148fabfdc),作者 [Giimann](https://sketchfab.com/giimann),[CC BY 4.0](http://creativecommons.org/licenses/by/4.0/),已修改;公開作品時要保留標示(遊戲的大地圖 M 上也有)。
- `tools/strip-cars.mjs`:重建整張地圖後執行一次,把 `structures.glb` 裡舊的汽車拿掉。
- `src/debris.js`:掉落零件和碎片的物理(翻滾、摩擦、撞牆、被踢開)與數量上限 `LIMIT`。`src/smoke.js`:煙和灰塵,濃淡、大小、時間改 `PUFFS`,同時最多幾團改 `MOST`。`src/wrecks.js`:把以上串起來,同時冒煙的車數改 `SMOKING`。
- 武器對車子的力道改 `src/weapons.js` 的 `force`,技能的倍率改 `src/weapon.js` 的 `BLOW`、`GREAT`。
- `src/touch.js`、`src/touch.css`:手機和平板的搖桿、R 鍵與版面。轉視角的靈敏度改 `LOOK`,推多遠開始跑改 `RUN`。按鈕大小和位置改 `touch.css`。
- `src/loading.js`:載入進度畫面(樣子在 `index.html`)。`tools/small.py`:產生手機用的小圖 `public/assets/small/`,換了貼圖後要再執行一次(`python tools/small.py`,需要 Pillow)。手機的水浪圖在進入遊戲後才在背景下載。
- `src/device.js`:手機和電腦各自的畫質設定(解析度、倒影、樹、草、車輛模型等)都在 `LOOKS`。手機不畫光束、速克達和腳踏車用減面版、只載入太刀,也不下載 Z、X 的特效圖。水浪的小圖 `water*-small.webp` 由 `tools/slashfx/small.py` 產生,重做水浪圖後要再執行一次。直式畫面的左右視野改 `src/follow.js` 的 `SIDES`。
- `src/hits.js`、`src/sparks.js`:砍中判定(建築、車輛、樹幹、岩石、地面)與各材質的火花。
- `src/vfx/`:刀光與粒子模組,取自 [img2threejs](https://github.com/img2threejs/img2threejs) 2.6.0(1f038f8),未修改,Apache-2.0,授權見 `src/vfx/LICENSE`。
- `src/models/cleaver.js`:照圖片做的大刀,純程式碼建模,可在武器庫選用。開發時也能開 `http://localhost:5173/cleaver.html` 單獨觀看。形狀改檔案開頭的描點,單位是原圖像素。
- `src/models/fold.js`:傘槍的開合,兩把共用,模型檔本身不變。撐開的弧度改 `SPREAD`,收傘的寬窄改 `SHUT`(越小越窄);撐開時拿的姿勢改 `src/weapon.js` 裡的 `SHADE`,速度改 `src/weapon.js` 裡的 `FOLD`。
- `src/models/umbrella.js`:照圖片做的傘槍,純程式碼建模,可在武器庫選用。開發時也能開 `http://localhost:5173/umbrella.html` 單獨觀看。形狀改檔案開頭的數字,單位是原圖像素;拿的姿勢改 `src/weapon.js` 裡的 `CARRY`。
- `src/skill.js`:太刀技能的特效播放,圖是 `public/assets/skill0`～`skill3.png` 和 `skill.json`。衝刺(X)的是 `dash0`～`dash3.png`、`dash.json`;0～3 是從人物背後、右、前、左看的四組圖,依鏡頭位置選用。由 `node tools/slashfx/make.mjs skill` 或 `dash` 產生(約半分鐘),不用安裝 Rust;顏色和材質改 `tools/slashfx/lightning.toml`,揮砍路線和時間改 `tools/slashfx/spin.toml`,衝刺改 `dash.toml`(速度和秒數在 `src/weapon.js` 的 `RUSH`,前面的助跑是 `RUNUP`)(這兩個檔和網頁版顯示的設定同格式,可直接貼上;遊戲裡左右鏡像播放,所以由右往左的路線會變成由左往右),灰煙濃淡改 `src/skill.js` 的 `SMOKE`,大小改 `src/skill.js` 的 `EFFECTS`,拍攝角度和畫面範圍改 `make.mjs` 的 `SEEN`、`VIEW`,刀的動作改 `src/weapon.js` 的 `SWEEP`,揮擊秒數改 `SPIN`(越大越慢,特效會自動配合),`SWING` 要和 `spin.toml` 的 `swing` 一致。產生器 `slashfx.wasm` 取自 [slashfx](https://github.com/KanghyuckMoon/slashfx) 的網頁版,MIT,授權見 `tools/slashfx/LICENSE`。
- 大劍三連斬的水浪:圖是 `public/assets/water1*.png`(第一刀)、`water2*.png`(第二刀)、`water3*.png`(第三刀,slashfx 的 Water Rising),由 `node tools/slashfx/make.mjs water1`、`water2`、`water3` 產生(各約 1 分半)。材質改 `tools/slashfx/water.toml`,路線改 `water1.toml`、`water2.toml`、`water3.toml`;播放大小改 `src/weapon.js` 的 `WAVES`,鏡頭改 `src/follow.js` 的 `SLASH_VIEW`(要和 `make.mjs` 的 `SEEN` 配合)。
- `src/vehicles.js`:速克達、腳踏車、堆高機的擺放、顯示、影子和上下車。位置和方向改 `PARKED`,碰撞範圍改 `SOLID`,原廠模型的顯示距離改 `FULL`。
- `src/people.js`、`src/walker.js`:過橋後紅色車子旁的路人。`people.js` 負責模型、動作和影子,`walker.js` 負責走路、停留、讓路。路線和停留秒數改 `PEOPLE` 裡的 `round`(x、z、秒、停留時看向的位置)。
- `public/assets/people/`:路人模型與動作,來自 [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)(MIT,授權見 `LICENSE.txt`,公開作品時請一起保留)。由 `tools/people.py` 轉檔,保留每一個面;貼圖用 `tools/vehicles-ktx2.mjs` 壓縮。要再加人物:下載該人物的 fbx 和 tga,轉檔後在 `PEOPLE` 加一筆;女性人物要另外轉女性動作。
- `src/ride.js`:騎乘的速度、轉彎、傾斜、碰撞。最高速度、加速、煞車改 `SPECS`。
- `public/assets/vehicles/`:車輛模型,來自 [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets)(CC BY 4.0)。出處顯示在大地圖(M)左下角,公開作品時請保留。
  - `vehicle_*.glb`、`*.ktx2`:原廠模型,保留每一個面和原廠貼圖解析度,走近才載入。由 `tools/vehicles.py` 轉出,模型再用 `gltfpack -c -kn -km -kv -vp 16 -vtf -vn 10` 壓縮,貼圖用 `tools/vehicles-ktx2.mjs` 壓縮。
  - `kit.*`:減面版,只用在遠處、載入前、騎乘時的影子和砍中判定。用 [nvidia-simready-3d](https://github.com/typeu910722-gife/nvidia-simready-3d) 的 `sr.py kit vehicles 2048 tools/vehicles.txt` 產生。
- `public/assets/basis/`:three.js 附的貼圖解壓程式。
- `src/mirror.js`:河面倒影,每一幀從水面下的對稱位置再畫一次場景;畫面裡沒有河時不畫。清晰度改 `SCALE`,最遠距離改 `FAR`。水波高低改 `src/shaders.js` 的 `CALM`;往下看的反光改 `SHINE`,越平視越像鏡子的程度改 `RISE`,水的混濁度改 `MURK`(越小越看得到水底)。
- `src/ripples.js`:水面漣漪和尾流。玩家、車輪、刀碰到水時,用一張 256×256 的高度圖即時計算波紋,碰到岸邊會反彈;沒人碰水約 9 秒後停止計算。波速改 `SPEED`,範圍改 `SPAN`。
- `src/rays.js`:光束。先畫一張「太陽看到的深度圖」,再沿視線找出「照得到光、旁邊又是陰影」的空氣;走 6 公尺重畫一次。亮度改 `BRIGHT`,室內改 `INDOORS`,多遠變淡改 `THIN`,要關掉就把建構式裡的 `on: true` 改成 `on: false`(每幀約省 2 毫秒)。
- `src/minimap.js`:右下角小地圖(顯示範圍改 `RANGE`)。
- `src/`:Three.js 場景、著色器、移動與碰撞。`npm.cmd test` 檢查移動、碰撞、砍中判定、騎乘與路人路線。
