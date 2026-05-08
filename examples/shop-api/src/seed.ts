import bcrypt from 'bcrypt';
import { db } from './db.js';

interface CategoryDef {
  id: string;
  slug: string;
  name: string;
  icon: string;
  description: string;
  brands: string[];
  templates: { name: string; specs: Record<string, string[]>; }[];
  priceRange: [number, number];
}

const CATEGORIES: CategoryDef[] = [
  {
    id: 'cat-audio', slug: 'audio', name: 'Аудио', icon: '🎧',
    description: 'Наушники, колонки, микрофоны',
    brands: ['Nova', 'EchoSound', 'PulseAudio', 'BassWave', 'Studio Pro', 'AirBeats', 'Resonance'],
    templates: [
      { name: 'Bluetooth наушники {brand} {model}', specs: { 'Тип': ['Накладные', 'Внутриканальные', 'Полноразмерные'], 'Шумоподавление': ['Активное', 'Пассивное', 'Гибридное'], 'Bluetooth': ['5.0', '5.2', '5.3'], 'Время работы': ['20 часов', '30 часов', '40 часов'] } },
      { name: 'Колонка {brand} {model}', specs: { 'Мощность': ['10 Вт', '20 Вт', '40 Вт'], 'Защита': ['IPX5', 'IPX7', 'IP67'], 'Время работы': ['12 часов', '20 часов', '24 часа'] } },
      { name: 'Микрофон {brand} {model}', specs: { 'Тип': ['Конденсаторный', 'Динамический'], 'Подключение': ['USB', 'XLR', 'USB+XLR'], 'Частотный диапазон': ['20 Гц – 20 кГц'] } },
      { name: 'Саундбар {brand} {model}', specs: { 'Каналы': ['2.1', '5.1', '7.1.4 Dolby Atmos'], 'Мощность': ['200 Вт', '400 Вт', '800 Вт'] } },
    ],
    priceRange: [199900, 14999900],
  },
  {
    id: 'cat-wearables', slug: 'wearables', name: 'Гаджеты', icon: '⌚',
    description: 'Часы, браслеты, AR-очки',
    brands: ['Pulse', 'TimeWise', 'FitBeat', 'AuraGlass', 'SmartLife', 'NovaWear'],
    templates: [
      { name: 'Смарт-часы {brand} {model}', specs: { 'Дисплей': ['AMOLED', 'Retina', 'OLED'], 'GPS': ['Двухчастотный', 'Стандартный'], 'Защита': ['10 ATM', '5 ATM'], 'Время работы': ['7 дней', '14 дней', '30 дней'] } },
      { name: 'Фитнес-браслет {brand} {model}', specs: { 'Датчики': ['ЧСС, SpO2', 'ЧСС, SpO2, ЭКГ'], 'Защита': ['5 ATM', 'IP68'], 'Время работы': ['14 дней', '21 день'] } },
      { name: 'AR-очки {brand} {model}', specs: { 'Дисплей': ['Micro-OLED 4K', 'Holographic'], 'Поле зрения': ['46°', '52°', '60°'] } },
    ],
    priceRange: [299900, 29999900],
  },
  {
    id: 'cat-photo', slug: 'photo', name: 'Фото и видео', icon: '📷',
    description: 'Камеры, объективы, штативы',
    brands: ['Lumen', 'PixelCraft', 'OptiLens', 'Aperture', 'FrameMaster'],
    templates: [
      { name: 'Камера {brand} {model}', specs: { 'Сенсор': ['Full Frame', 'APS-C', 'Micro 4/3'], 'Разрешение': ['24 МП', '45 МП', '61 МП'], 'Видео': ['4K@60fps', '6K', '8K'] } },
      { name: 'Объектив {brand} {model}', specs: { 'Фокусное': ['24mm', '35mm', '50mm', '85mm', '70-200mm'], 'Светосила': ['f/1.2', 'f/1.4', 'f/1.8', 'f/2.8'] } },
      { name: 'Штатив {brand} {model}', specs: { 'Высота': ['1.5 м', '1.8 м', '2.0 м'], 'Материал': ['Карбон', 'Алюминий'], 'Нагрузка': ['8 кг', '12 кг', '20 кг'] } },
      { name: 'Стабилизатор {brand} {model}', specs: { 'Оси': ['3', '4'], 'Нагрузка': ['1.5 кг', '3 кг', '5 кг'] } },
    ],
    priceRange: [799900, 59999900],
  },
  {
    id: 'cat-home', slug: 'home', name: 'Для дома', icon: '🏠',
    description: 'Бытовая техника',
    brands: ['Lumière', 'CleanBot', 'BrewMaster', 'AromaCraft', 'HomePro', 'EcoLine'],
    templates: [
      { name: 'Робот-пылесос {brand} {model}', specs: { 'Навигация': ['LiDAR', 'AI Vision', 'Гироскоп'], 'Влажная уборка': ['Да', 'Нет'], 'Время работы': ['90 мин', '180 мин', '240 мин'] } },
      { name: 'Кофемашина {brand} {model}', specs: { 'Тип': ['Зерновая', 'Капсульная', 'Рожковая'], 'Давление': ['15 бар', '19 бар'], 'Молочник': ['Автокапучинатор', 'Ручной'] } },
      { name: 'Очиститель воздуха {brand} {model}', specs: { 'Площадь': ['30 м²', '60 м²', '100 м²'], 'Фильтры': ['HEPA H13', 'HEPA H14'] } },
      { name: 'Увлажнитель {brand} {model}', specs: { 'Объём': ['3 л', '5 л', '8 л'], 'Тип': ['Ультразвуковой', 'Паровой'] } },
      { name: 'Телевизор {brand} {model}', specs: { 'Диагональ': ['43"', '55"', '65"', '75"'], 'Разрешение': ['4K', '8K'], 'Тип матрицы': ['OLED', 'QLED', 'LED'] } },
    ],
    priceRange: [499900, 39999900],
  },
  {
    id: 'cat-gaming', slug: 'gaming', name: 'Игры', icon: '🎮',
    description: 'Консоли, периферия, кресла',
    brands: ['Voxa', 'Strike', 'Throne', 'GamePad Pro', 'KeyForge', 'Apex'],
    templates: [
      { name: 'Игровая консоль {brand} {model}', specs: { 'Разрешение': ['4K@60fps', '4K@120fps'], 'Хранилище': ['512 ГБ SSD', '1 ТБ NVMe SSD', '2 ТБ NVMe SSD'], 'RAM': ['16 ГБ GDDR6'] } },
      { name: 'Геймерская мышь {brand} {model}', specs: { 'Сенсор': ['25K DPI', '30K DPI', 'PMW3950'], 'Опрос': ['1000 Hz', '4000 Hz', '8000 Hz'], 'Вес': ['58 г', '69 г', '82 г'] } },
      { name: 'Механическая клавиатура {brand} {model}', specs: { 'Свитчи': ['Cherry MX Red', 'Cherry MX Blue', 'Optical'], 'Размер': ['100%', 'TKL', '60%'], 'Подсветка': ['RGB per-key'] } },
      { name: 'Геймерское кресло {brand} {model}', specs: { 'Материал': ['Эко-кожа', 'Ткань', 'Кожа PU'], 'Нагрузка': ['120 кг', '150 кг'], 'Подголовник': ['Memory Foam'] } },
      { name: 'Игровой руль {brand} {model}', specs: { 'Привод': ['Прямой', 'Ремень'], 'Угол поворота': ['900°', '1080°'] } },
    ],
    priceRange: [299900, 19999900],
  },
  {
    id: 'cat-accessories', slug: 'accessories', name: 'Аксессуары', icon: '🔌',
    description: 'Зарядки, кабели, сумки',
    brands: ['ChargeFast', 'PowerLink', 'CableCraft', 'BagWise', 'TechGear'],
    templates: [
      { name: 'Беспроводная зарядка {brand} {model}', specs: { 'Мощность': ['15 Вт', '30 Вт', '50 Вт'], 'Стандарт': ['Qi', 'Qi2', 'MagSafe'] } },
      { name: 'Power Bank {brand} {model}', specs: { 'Ёмкость': ['10000 мАч', '20000 мАч', '30000 мАч'], 'Зарядка': ['PD 65W', 'PD 100W'] } },
      { name: 'Кабель USB-C {brand} {model}', specs: { 'Длина': ['1 м', '2 м', '3 м'], 'Скорость': ['USB 2.0', 'USB 3.2 Gen 2', 'Thunderbolt 4'] } },
      { name: 'Чехол для ноутбука {brand} {model}', specs: { 'Размер': ['13"', '14"', '15"', '16"'], 'Материал': ['Войлок', 'Кожа', 'Нейлон'] } },
      { name: 'Адаптер {brand} {model}', specs: { 'Порты': ['HDMI + USB-C', '4 USB-C', 'Ethernet'] } },
    ],
    priceRange: [99900, 1499900],
  },
  {
    id: 'cat-computers', slug: 'computers', name: 'Компьютеры', icon: '💻',
    description: 'Ноутбуки, ПК, комплектующие',
    brands: ['Volta', 'Apex', 'Quantum', 'CoreForge', 'Nimbus', 'Helix'],
    templates: [
      { name: 'Ноутбук {brand} {model}', specs: { 'Процессор': ['Intel Core Ultra 9', 'AMD Ryzen 9 8945HS', 'Apple M3 Pro', 'Apple M3 Max'], 'RAM': ['16 ГБ', '32 ГБ', '64 ГБ'], 'SSD': ['512 ГБ', '1 ТБ', '2 ТБ'], 'Дисплей': ['14" OLED', '16" Mini-LED', '15" Retina'] } },
      { name: 'Игровой ПК {brand} {model}', specs: { 'CPU': ['Intel Core i7', 'Intel Core i9', 'AMD Ryzen 9'], 'GPU': ['RTX 4070', 'RTX 4080', 'RTX 4090'], 'RAM': ['32 ГБ DDR5', '64 ГБ DDR5'] } },
      { name: 'Видеокарта {brand} {model}', specs: { 'Память': ['12 ГБ', '16 ГБ', '24 ГБ'], 'Шина': ['192-bit', '256-bit', '384-bit'] } },
      { name: 'Мини-ПК {brand} {model}', specs: { 'Процессор': ['Intel N100', 'Apple M2', 'AMD Ryzen 7'], 'RAM': ['8 ГБ', '16 ГБ'], 'SSD': ['256 ГБ', '512 ГБ'] } },
    ],
    priceRange: [2999900, 49999900],
  },
  {
    id: 'cat-tablets', slug: 'tablets', name: 'Планшеты', icon: '📱',
    description: 'Планшеты и e-ink ридеры',
    brands: ['Slate', 'Inkwell', 'TabPro', 'Canvas', 'PadBeam'],
    templates: [
      { name: 'Планшет {brand} {model}', specs: { 'Дисплей': ['10.9" LCD', '11" OLED', '12.9" Mini-LED'], 'Чип': ['Apple M2', 'Snapdragon 8 Gen 3', 'MediaTek Dimensity 9300'], 'Хранилище': ['128 ГБ', '256 ГБ', '512 ГБ'] } },
      { name: 'E-ink ридер {brand} {model}', specs: { 'Экран': ['7"', '10.3"', '13.3"'], 'Подсветка': ['Adjustable warm light'], 'Хранилище': ['16 ГБ', '32 ГБ'] } },
      { name: 'Стилус {brand} {model}', specs: { 'Чувствительность': ['8192 уровня', '16384 уровня'], 'Заряд': ['12 часов', '40 часов'] } },
    ],
    priceRange: [799900, 19999900],
  },
  {
    id: 'cat-smart-home', slug: 'smart-home', name: 'Умный дом', icon: '💡',
    description: 'Лампы, датчики, хабы',
    brands: ['Lumio', 'NestPro', 'SmartHub', 'Beacon', 'Sentinel'],
    templates: [
      { name: 'Умная лампа {brand} {model}', specs: { 'Мощность': ['9 Вт', '12 Вт'], 'Цокольная': ['E14', 'E27', 'GU10'], 'Цвет': ['RGBW', 'CCT'] } },
      { name: 'Датчик движения {brand} {model}', specs: { 'Связь': ['Zigbee', 'Matter'], 'Питание': ['CR2032', 'AAA × 2'] } },
      { name: 'Умный хаб {brand} {model}', specs: { 'Протоколы': ['Zigbee + Thread + Matter', 'Z-Wave + Zigbee + Matter'], 'Подключение': ['Wi-Fi 6', 'Ethernet'] } },
      { name: 'Дверной звонок {brand} {model}', specs: { 'Камера': ['2K', '4K'], 'Поле обзора': ['180°', '160°'] } },
      { name: 'Робот-собака {brand} {model}', specs: { 'Время работы': ['1.5 часа'], 'AI': ['Object recognition', 'Voice control'] } },
    ],
    priceRange: [199900, 7999900],
  },
  {
    id: 'cat-office', slug: 'office', name: 'Офис', icon: '🖨️',
    description: 'Принтеры, сканеры, дисплеи',
    brands: ['Prism', 'PaperFlow', 'ScanPro', 'DeskMate', 'OfficeKit'],
    templates: [
      { name: 'Монитор {brand} {model}', specs: { 'Диагональ': ['27"', '32"', '34" UltraWide', '49" Super UltraWide'], 'Разрешение': ['QHD', '4K', '5K2K'], 'Частота': ['60 Hz', '144 Hz', '240 Hz'], 'Калибровка': ['Factory-calibrated', 'Delta E < 1'] } },
      { name: 'Принтер {brand} {model}', specs: { 'Тип': ['Лазерный', 'Струйный', 'МФУ'], 'Скорость': ['20 стр/мин', '30 стр/мин'] } },
      { name: 'Сканер {brand} {model}', specs: { 'Разрешение': ['600 dpi', '1200 dpi', '2400 dpi'], 'Тип': ['Планшетный', 'Протяжной'] } },
      { name: 'Эргономическое кресло {brand} {model}', specs: { 'Каркас': ['Алюминий', 'Сталь'], 'Сетка': ['Дышащая mesh'] } },
      { name: 'Стол с подъёмом {brand} {model}', specs: { 'Высота': ['65–125 см', '70–130 см'], 'Нагрузка': ['80 кг', '120 кг'] } },
    ],
    priceRange: [499900, 39999900],
  },
];

const STORE_DEFS = [
  { slug: 'techmart', name: 'TechMart', description: 'Один из крупнейших магазинов техники.', city: 'Москва', yearFounded: 2014, shippingMin: 1, shippingMax: 3 },
  { slug: 'aurora-electronics', name: 'Aurora Electronics', description: 'Премиум-аудио и видео техника.', city: 'Санкт-Петербург', yearFounded: 2010, shippingMin: 2, shippingMax: 4 },
  { slug: 'pixelcraft', name: 'PixelCraft', description: 'Магазин для фотографов и видеографов.', city: 'Москва', yearFounded: 2018, shippingMin: 1, shippingMax: 5 },
  { slug: 'lumiere-home', name: 'Lumière Home', description: 'Бытовая техника и умный дом.', city: 'Казань', yearFounded: 2016, shippingMin: 2, shippingMax: 6 },
  { slug: 'arena-gaming', name: 'Arena Gaming', description: 'Всё для геймеров: консоли, периферия, кресла.', city: 'Москва', yearFounded: 2016, shippingMin: 1, shippingMax: 3 },
  { slug: 'circuit-shop', name: 'Circuit Shop', description: 'Аксессуары, кабели, зарядки от проверенных брендов.', city: 'Екатеринбург', yearFounded: 2019, shippingMin: 2, shippingMax: 5 },
  { slug: 'orbit-tech', name: 'Orbit Tech', description: 'Ноутбуки и комплектующие для геймеров и профи.', city: 'Москва', yearFounded: 2012, shippingMin: 1, shippingMax: 4 },
  { slug: 'prism-displays', name: 'Prism Displays', description: 'Профессиональные мониторы и калиброванные экраны.', city: 'Москва', yearFounded: 2015, shippingMin: 2, shippingMax: 5 },
  { slug: 'nimbus-office', name: 'Nimbus Office', description: 'Эргономичная мебель и офисная техника.', city: 'Новосибирск', yearFounded: 2017, shippingMin: 3, shippingMax: 7 },
  { slug: 'helix-tablets', name: 'Helix Tablets', description: 'Планшеты, стилусы и аксессуары.', city: 'Краснодар', yearFounded: 2020, shippingMin: 2, shippingMax: 5 },
];

const REVIEW_TEXTS = [
  'Отличный товар, всё работает как обещано. Рекомендую.',
  'Качество на высоте. Доволен покупкой.',
  'Хорошая вещь за свои деньги.',
  'Брал на подарок — получатель в восторге.',
  'Соответствует описанию полностью.',
  'Долго выбирал между вариантами, не пожалел.',
  'Доставка быстрая, упаковка надёжная.',
  'Использую месяц — никаких нареканий.',
  'Превзошло ожидания. Буду заказывать ещё.',
  'Отличная сборка, продуманные мелочи.',
];

const PROS = ['Цена', 'Качество', 'Дизайн', 'Производительность', 'Время работы', 'Удобство', 'Скорость работы'];
const CONS = ['Цена выше средней', 'Маркий корпус', 'Шумный вентилятор', 'Небольшие огрехи отделки'];
const RU_NAMES = ['Алексей М.', 'Мария К.', 'Дмитрий П.', 'Ольга В.', 'Иван С.', 'Антон Б.', 'Светлана Ф.', 'Кирилл Н.', 'Елена З.', 'Павел Г.', 'Татьяна Р.', 'Артём К.', 'Виктория Л.', 'Михаил Д.', 'Денис М.', 'Ринат Я.', 'Григорий Ш.', 'Юлия А.', 'Сергей К.', 'Наталья И.'];

function rand<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]!; }
function randInt(min: number, max: number): number { return min + Math.floor(Math.random() * (max - min + 1)); }
function randPrice(min: number, max: number): number {
  const raw = randInt(min, max);
  return Math.round(raw / 10000) * 10000 - 100;
}
function picsumImg(seed: string, w = 800, h = 800): string {
  return `https://picsum.photos/seed/${encodeURIComponent(seed)}/${w}/${h}`;
}

function pickSpecs(template: { specs: Record<string, string[]> }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, vs] of Object.entries(template.specs)) {
    out[k] = rand(vs);
  }
  return out;
}

async function seed(): Promise<void> {
  console.log('Seeding database...');

  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (userCount > 0) {
    console.log('DB already seeded. Use `pnpm reset` to wipe.');
    return;
  }

  const passwordHash = await bcrypt.hash('demo1234', 10);

  const insertUser = db.prepare(`
    INSERT INTO users (id, email, name, password_hash, role)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertCategory = db.prepare(`
    INSERT INTO categories (id, slug, name, icon, description) VALUES (?, ?, ?, ?, ?)
  `);
  const insertStore = db.prepare(`
    INSERT INTO stores (id, owner_id, slug, name, logo, banner, rating, review_count, description, city, year_founded, shipping_min, shipping_max, favorite_count, order_count, subtitle)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertProduct = db.prepare(`
    INSERT INTO products (id, category_id, store_id, name, brand, sku, short_description, description, price, old_price, images, specs, popularity, rating, review_count, in_stock)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertReview = db.prepare(`
    INSERT INTO reviews (id, product_id, author, rating, text, pros, cons, verified)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const txn = db.transaction(() => {
    const adminId = 'u-admin';
    insertUser.run(adminId, 'admin@flint.shop', 'Flint Demo Seller', passwordHash, 'seller');

    insertUser.run('u-buyer', 'buyer@flint.shop', 'Demo Buyer', passwordHash, 'buyer');

    for (const c of CATEGORIES) {
      insertCategory.run(c.id, c.slug, c.name, c.icon, c.description);
    }

    const storeIds: string[] = [];
    for (const s of STORE_DEFS) {
      const id = `store-${s.slug}`;
      insertStore.run(
        id, adminId, s.slug, s.name,
        picsumImg(`${s.slug}-logo`, 200, 200),
        picsumImg(`${s.slug}-banner`, 1600, 400),
        4 + Math.random(), randInt(120, 12000),
        s.description, s.city, s.yearFounded,
        s.shippingMin, s.shippingMax,
        randInt(500, 8000),
        randInt(5_000, 200_000),
        'Официальная витрина бренда',
      );
      storeIds.push(id);
    }

    let pcount = 0;
    let rcount = 0;
    for (const cat of CATEGORIES) {
      const productsPerCat = randInt(45, 60);
      for (let i = 0; i < productsPerCat; i++) {
        const tpl = rand(cat.templates);
        const brand = rand(cat.brands);
        const modelLetter = String.fromCharCode(65 + (i % 26));
        const modelNum = randInt(1, 999);
        const model = `${modelLetter}${modelNum}`;
        const productName = tpl.name.replaceAll('{brand}', brand).replaceAll('{model}', model);
        const id = `p-${cat.slug}-${String(i + 1).padStart(3, '0')}`;
        const sku = `${brand.slice(0, 3).toUpperCase()}-${model}-${randInt(100, 999)}`;
        const price = randPrice(cat.priceRange[0], cat.priceRange[1]);
        const hasDiscount = Math.random() < 0.3;
        const oldPrice = hasDiscount ? Math.round(price * (1.1 + Math.random() * 0.3) / 10000) * 10000 - 100 : null;
        const images = [
          picsumImg(`${id}-1`),
          picsumImg(`${id}-2`),
          picsumImg(`${id}-3`),
        ];
        const specs = pickSpecs(tpl);
        const storeId = rand(storeIds);
        const rating = Math.round((3.5 + Math.random() * 1.5) * 10) / 10;
        const reviewCountReal = randInt(0, 4);
        const popularity = randInt(20, 100);
        const inStock = Math.random() > 0.1 ? 1 : 0;
        insertProduct.run(
          id, cat.id, storeId, productName, brand, sku,
          `${productName} — современная модель с расширенным функционалом.`,
          `${productName}. Современный дизайн, высокое качество сборки. Идеально подходит для повседневного использования. Производитель ${brand} известен своими надёжными продуктами.`,
          price, oldPrice, JSON.stringify(images), JSON.stringify(specs),
          popularity, rating, reviewCountReal, inStock
        );
        pcount++;

        for (let r = 0; r < reviewCountReal; r++) {
          const reviewId = `r-${id}-${r + 1}`;
          const reviewRating = Math.max(3, Math.min(5, Math.round(rating + (Math.random() - 0.5))));
          const hasPros = Math.random() < 0.5;
          const hasCons = Math.random() < 0.3;
          insertReview.run(
            reviewId, id, rand(RU_NAMES), reviewRating,
            rand(REVIEW_TEXTS),
            hasPros ? rand(PROS) : null,
            hasCons ? rand(CONS) : null,
            Math.random() < 0.85 ? 1 : 0,
          );
          rcount++;
        }
      }
    }

    console.log(`Created ${pcount} products, ${rcount} reviews.`);
  });

  txn();
  console.log('Seed complete.');
  console.log('Demo accounts: admin@flint.shop / buyer@flint.shop  (password: demo1234)');
}

seed().catch((e) => { console.error(e); process.exit(1); });
