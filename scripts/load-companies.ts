// Загружает выгрузку из внутреннего API (задача 1): page_001.json ... page_020.json.
// Источник данных "как есть", без документации — формат страницы:
// { page, per_page, total, items: [{ id, name, category, city, address, rating, reviews_count, site, phone }] }
import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../lib/db";

interface CompanyRecord {
  id: string;
  name: string;
  category: string;
  city: string;
  address: string | null;
  rating: number | null;
  reviews_count: number;
  site: string | null;
  phone: string | null;
}

const DATA_DIR = path.join(__dirname, "..", "data_pack");

async function readAllPages(): Promise<CompanyRecord[]> {
  const files = (await readdir(DATA_DIR))
    .filter((f) => /^page_\d+\.json$/.test(f))
    .sort();

  const records: CompanyRecord[] = [];
  for (const file of files) {
    const raw = await readFile(path.join(DATA_DIR, file), "utf-8");
    const parsed = JSON.parse(raw) as { items: CompanyRecord[] };
    records.push(...parsed.items);
  }
  return records;
}

// Источник — "как есть, без документации" (см. комментарий вверху файла), а вставка
// ниже - один атомарный INSERT на все записи разом: одна запись с null в обязательном
// поле или рейтингом/reviews_count за пределами CHECK-constraint'ов схемы завалила бы
// его целиком и не загрузила бы вообще ничего. Поэтому валидируем и отсеиваем такие
// записи заранее, а не полагаемся на то, что БД сама остановит плохую строку.
function validateRecord(r: CompanyRecord): string | null {
  if (!r.id || !r.name || !r.category || !r.city) {
    return "пустое обязательное поле (id/name/category/city)";
  }
  if (r.rating !== null && (typeof r.rating !== "number" || Number.isNaN(r.rating) || r.rating < 0 || r.rating > 5)) {
    return `rating вне диапазона 0..5: ${r.rating}`;
  }
  if (typeof r.reviews_count !== "number" || !Number.isInteger(r.reviews_count) || r.reviews_count < 0) {
    return `некорректный reviews_count: ${r.reviews_count}`;
  }
  return null;
}

async function main() {
  const records = await readAllPages();

  const validRecords: CompanyRecord[] = [];
  let invalidCount = 0;
  for (const r of records) {
    const error = validateRecord(r);
    if (error) {
      invalidCount++;
      console.warn(`Пропущена запись ${r.id ?? "(без id)"}: ${error}`);
      continue;
    }
    validRecords.push(r);
  }

  const uniqueIds = new Set(validRecords.map((r) => r.id));
  console.log(
    `Прочитано записей: ${records.length}, отклонено как невалидные: ${invalidCount}, ` +
      `уникальных id среди валидных: ${uniqueIds.size}`
  );

  const result = await pool.query(
    `INSERT INTO companies (id, name, category, city, address, rating, reviews_count, site, phone, source)
     SELECT * FROM unnest(
       $1::text[], $2::text[], $3::text[], $4::text[], $5::text[],
       $6::numeric[], $7::int[], $8::text[], $9::text[], $10::text[]
     )
     ON CONFLICT (id) DO NOTHING`,
    [
      validRecords.map((r) => r.id),
      validRecords.map((r) => r.name),
      validRecords.map((r) => r.category),
      validRecords.map((r) => r.city),
      validRecords.map((r) => r.address),
      validRecords.map((r) => r.rating),
      validRecords.map((r) => r.reviews_count),
      validRecords.map((r) => r.site),
      validRecords.map((r) => r.phone),
      validRecords.map(() => "page_dump"),
    ]
  );

  console.log(`Вставлено новых строк: ${result.rowCount}`);
  console.log(`Пропущено как дубликаты (уже были в БД): ${validRecords.length - result.rowCount!}`);

  const { rows } = await pool.query<{ count: string }>("SELECT count(*) FROM companies");
  console.log(`Всего строк в companies сейчас: ${rows[0].count}`);

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
