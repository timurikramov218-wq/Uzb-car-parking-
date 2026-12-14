# Шашки Мания

3D-гонка в браузере: на высокой скорости проходи плотный поток машин («шашки»). Чем ближе обгон — тем больше очков.

## Режимы
- **Шашки** — бесконечная трасса через биомы: ночной город, пустыня, каньон, горы с тоннелями, горный перевал (серпантин, подъём ~200 м и спуск, обрыв в долину), лес и поля, заснеженный перевал, побережье на закате с мостами. Очки за скорость, близкие обгоны (×2 на встречке), езду по встречной; множитель растёт с комбо.
- **Открытый мир** — в разработке.

## Управление
| Клавиша | Действие |
|---|---|
| ← → / A D | руль |
| ↑ / W | газ |
| ↓ / S | тормоз (стоя — задний ход) |
| Пробел | ручник |
| Shift / N | нитро |
| C | камера: сзади, сзади далеко, капот, бампер, дрон, кино (камера у обочины) |
| H | фары: авто, ближний, дальний, выкл |
| мышь / палец по экрану | обзор вокруг машины |
| P / Esc | пауза |

На телефоне и планшете — сенсорные кнопки (газ, тормоз, руль, нитро, ручник), кнопки «Камера» и «Фары» вверху; обзор — провести пальцем по экрану. В меню машину можно покрутить пальцем.

## Физика
`js/physics.js`: модель с двумя осями и шинами по формуле Пасейки, перенос веса при разгоне и торможении, круг трения (газ в повороте срывает зад), задний привод, 7-ступенчатый автомат с кривой момента V8 (700 Н·м), ABS, трекшн-контроль, стабилизация (отключается ручником), аэродинамика и уклоны. Сцепление зависит от биома: мокрый асфальт в городе, снег. Следы шин, дым и визг при заносе.

## Графика
three.js: небо с физическим рассеянием света в атмосфере (Рэлей и Ми), объёмными облаками с самозатенением, перистыми облаками, звёздами, Млечным Путём, луной и засветкой города; воздушная перспектива (дымка светлее в сторону солнца); фары с видимыми лучами и светом на дороге; размытие дисков колёс на скорости; отражения окружения, мягкие тени, свечение (bloom), ACES-тонмаппинг, MSAA, туман.

## Запуск и сборка
```bash
python3 -m http.server 8000        # открыть http://localhost:8000
npm i && npm run build              # один HTML-файл в dist/
```

## Структура
- `js/main.js` — рендер, камера, очки, интерфейс, звук
- `js/physics.js` — физика машины игрока
- `js/fx.js` — следы шин и дым
- `js/road.js` — бесконечная трасса: дорога, рельеф, отбойники, фонари, тоннели, мосты, декор
- `js/biomes.js` — биомы: свет, небо, облачность, туман, рельеф
- `js/sky.js` — атмосфера, облака, звёзды, луна, дымка

Деревья: вблизи — полные 3D-модели с колышущейся листвой, дальше — плоские «импосторы» (две скрещённые картинки); граница зависит от настройки графики. Загородные дома (4 вида: с крыльцом, двухэтажный с балконом, с гаражом, узкий двухэтажный) строятся из деталей: фундамент, оштукатуренные стены, окна с рамами, переплётами, подоконниками и ставнями, дверь с козырьком, черепичная крыша со свесами и водостоками, кирпичная труба, штакетник. В городе у башен уступы, карнизы, витрины с козырьками, техника и антенны с огнями на крышах.
- `js/traffic.js` — поток машин
- `js/cars.js` — машины потока (процедурные: седан, хэтчбек, купе, кроссовер, пикап, фургон, фура) и загрузка GLB-моделей
- `js/textures.js` — процедурные текстуры
- `tools/build.mjs` — сборка в один файл

## Модели
| Файл | Модель | Автор | Лицензия |
|---|---|---|---|
| `models/merc.glb` | Cliff's Mercedes V8 Biturbo (сжата meshopt + WebP) | Libau Media — https://sketchfab.com/3d-models/cliffs-mercedes-v8-biturbo-f8c2e4a26fad4b139aa7b69d44b9b8b1 | CC BY 4.0 |
| `models/npc.glb` | Traffic Rider NPC Vehicles — машины трафика (сжата meshopt + WebP) | Mason (Sketchfab) | CC BY-NC 4.0 — только некоммерческое использование |
| `models/trees.glb` | Деревья (дуб, ясень, берёза, ели, куст) с импосторами для дальних планов; сгенерированы EZ-Tree | генератор EZ-Tree — Daniel Greenheck (MIT); текстуры коры — Poly Haven и TextureCan (CC0) | MIT / CC0 |
| `models/nature.glb` | Фотосканы скал, утёсов, валунов, колчанного дерева и бревна (упрощены, две детализации) | Poly Haven — https://polyhaven.com/models | CC0 |
| `textures/*.webp` | Фототекстуры земли: трава, лесная подстилка, скалы, песок, красная земля, снег, пляж, гравий | Poly Haven — https://polyhaven.com/textures | CC0 |
| `textures/fac*.webp` | Фотофасады городских зданий (цвет, нормали, металличность стёкол, ночная подсветка окон): Facade017–025 | ambientCG — https://ambientcg.com | CC0 |
| `models/buildings.glb` | Современные здания города (сжаты ~27×: WebP-текстуры, квантование, meshopt; единые материалы стекла и ночные огни окон). Грузится отдельным файлом, в однофайловую сборку не встраивается | Sketchfab, авторы ниже | CC BY 4.0 |
| ↳ atlanta | «[FREE] Atlanta, Corperate Office Building» — 99.Miles — https://sketchfab.com/3d-models/free-atlanta-corperate-office-building-d96380fb001345cca9a9be121f3e43d5 | Sketchfab | CC BY 4.0 |
| ↳ singapore | «Singapore Office Skyscraper [FREE]» — 99.Miles — https://sketchfab.com/3d-models/singapore-office-skyscraper-free-2305f0fe03ba44229a1f768dcb48bd8f | Sketchfab | CC BY 4.0 |
| ↳ hirise | «Hi rise apartment building» — aitortilla01 — https://sketchfab.com/3d-models/hi-rise-apartment-building-f8c0a550cd1e441f85b46caeba6632f3 | Sketchfab | CC BY 4.0 |
| ↳ lowrise | «Low rise wall to wall office building» — aitortilla01 — https://sketchfab.com/3d-models/low-rise-wall-to-wall-office-building-1f341f8261af4fb6a0dc910c2aae37a6 | Sketchfab | CC BY 4.0 |
| ↳ wtc3 | «3 World Trade Center» — NanoRay — https://sketchfab.com/3d-models/3-world-trade-center-47d1943cfa97409e983a7acab4f109f1 | Sketchfab | CC BY 4.0 |
| ↳ boc | «Bank of China Tower» — Raise3D — https://sketchfab.com/3d-models/bank-of-china-tower-b99aa9bd3f574287bfb3e208705752de | Sketchfab | CC BY 4.0 |
| ↳ ztower | «modern tower office apartment house home» — saeedakbari — https://sketchfab.com/3d-models/modern-tower-office-apartment-house-home-4480869188b64658aa8c69ed31a730df | Sketchfab | CC BY 4.0 |
| ↳ zres | «tower residential modern apartment building» — saeedakbari — https://sketchfab.com/3d-models/tower-residential-modern-apartment-building-09dafab2164c4112aab37064166b9fc4 | Sketchfab | CC BY 4.0 |
| `models/npc2.glb` | Второй набор машин трафика: 10 легковых + такси, полиция, автобусы, скорая, пожарная, мусоровоз, эвакуатор, почта (развёрнуты, колёса отделены, WebP + meshopt). Грузится отдельным файлом | Comrade1280 — «Generic passenger car pack» https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5 и «Generic civil service vehicles pack» https://sketchfab.com/3d-models/generic-civil-service-vehicles-pack-8ff2a13f30914932a70c7950cfa58465 | CC BY 4.0 |
| `models/props.glb` | Реквизит города (сжат, грузится отдельным файлом) | Sketchfab, авторы ниже | |
| ↳ bridgeA/B | «Tilikum Crossing Portland, Oregon (Not to Scale)» — Swing Ninja — https://sketchfab.com/3d-models/tilikum-crossing-portland-oregon-not-to-scale-d729fdb334744ddfbdb369a288c82228 (без настила, пилоны разнесены за проезжую часть) | Sketchfab | CC BY 4.0 |
| ↳ jersey | «Concrete Jersey Barrier with Fence» — JeffK — https://sketchfab.com/3d-models/concrete-jersey-barrier-with-fence-85c3967de8c24357acc4371339e73c2e | Sketchfab | CC BY 4.0 |
| ↳ block0–4 | «Stylized Concrete Barriers / Game Ready» — Skipperino — https://sketchfab.com/3d-models/stylized-concrete-barriers-game-ready-f6086995b6e94790b1932d8aa4e51275 | Sketchfab | CC BY 4.0 |
| ↳ lamp | «Double Street Light – Low Poly/Game Ready - Free» — marcosnegrao — https://sketchfab.com/3d-models/double-street-light-low-polygame-ready-free-0d465ab50a164d388dace8448ea2c120 | Sketchfab | CC BY 4.0 |
| ↳ tlight, plight | «Australian Traffic Light & Pedestrain Light» — JoTrain — https://sketchfab.com/3d-models/australian-traffic-light-pedestrain-light-72b20af0bca44dfab473cbbd1f0af7a2 | Sketchfab | Sketchfab Standard |
| ↳ busstop | «Bus stop» — Mentalist — https://sketchfab.com/3d-models/bus-stop-f0e7ff79b95d461bb69f5e927b5db062 | Sketchfab | CC BY 4.0 |
| `js/dem.js` | Рельеф дальних гор: Западный Тянь-Шань (Чимган, Чаткальский хребет), уменьшен в 10 раз | AWS Terrain Tiles (Mapzen terrarium; SRTM, GMTED и др.) | открытые данные |
