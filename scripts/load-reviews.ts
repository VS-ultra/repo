// Задача 3: "review.csv - якобы свежая выгрузка для той же базы". Файл выглядит
// как обновление companies по id, но содержит целый набор проблем (см. ANOMALIES.md).
// Политика: чиним то, что чинится однозначно и без риска исказить данные
// (перекодировку, опечатки в городе, мелкий мусор в site/phone), а строки с
// повреждённой структурой или в принципе не поддающимися интерпретации числами
// не грузим в БД — только фиксируем в отчёте. Тихо угадывать значения не пытаемся.
import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { pool } from "../lib/db";
import { repairMojibake } from "./lib/mojibake";
import {
  normalizeCity,
  normalizeCategory,
  parseRating,
  parseReviewsCount,
  normalizeSite,
  normalizePhone,
} from "./lib/validators";

const CSV_PATH = path.join(__dirname, "..", "data_pack", "review.csv");

interface RawRow {
  id: string;
  name: string;
  category: string;
  city: string;
  address: string;
  rating: string;
  reviews_count: string;
  site: string;
  phone: string;
}

interface LoadableRecord {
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

interface Note {
  row: number;
  id: string;
  issue: string;
}

const notes: Note[] = [];
const duplicateNotes: Note[] = [];
const rejected: { row: number; id: string; reason: string }[] = [];

function note(row: number, id: string, issue: string) {
  notes.push({ row, id, issue });
}

async function main() {
  const [{ rows: categoryRows }, { rows: cityRows }, { rows: existingIdRows }] = await Promise.all([
    pool.query<{ category: string }>("SELECT DISTINCT category FROM companies"),
    pool.query<{ city: string }>("SELECT DISTINCT city FROM companies"),
    pool.query<{ id: string }>("SELECT id FROM companies"),
  ]);
  const knownCategories = new Set(categoryRows.map((r) => r.category));
  const knownCities = new Set(cityRows.map((r) => r.city));
  const existingIds = new Set(existingIdRows.map((r) => r.id));

  const csvContent = await readFile(CSV_PATH, "utf-8");
  const rawRows: RawRow[] = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
    bom: true,
  });

  console.log(`Строк данных в review.csv: ${rawRows.length}`);

  // Точные дубли (тот же id и все поля совпадают) — оставляем первое вхождение
  const seenExact = new Set<string>();
  let exactDuplicates = 0;
  const deduped: { row: number; data: RawRow }[] = [];
  rawRows.forEach((r, i) => {
    const rowNum = i + 2; // +1 заголовок, +1 -> 1-based
    const key = JSON.stringify(r);
    if (seenExact.has(key)) {
      exactDuplicates++;
      duplicateNotes.push({ row: rowNum, id: r.id, issue: "точный дубль другой строки в файле, пропущен" });
      return;
    }
    seenExact.add(key);
    deduped.push({ row: rowNum, data: r });
  });

  // Дубли id с ОТЛИЧАЮЩИМИСЯ данными (не пойманы точным дублем выше) - тоже
  // нужно схлопнуть до одной строки на id. Иначе bulk UPSERT ниже получит
  // два элемента массива с одним и тем же id и Postgres уронит весь insert
  // ошибкой "ON CONFLICT DO UPDATE command cannot affect row a second time".
  // Оставляем последнее вхождение (файл - "свежая выгрузка").
  let idDuplicates = 0;
  const byId = new Map<string, { row: number; data: RawRow }>();
  for (const entry of deduped) {
    const id = entry.data.id?.trim() ?? "";
    const prev = byId.get(id);
    if (prev) {
      idDuplicates++;
      duplicateNotes.push({
        row: prev.row,
        id,
        issue: `дубль id с отличающимися данными (строка ${entry.row}), оставлено последнее вхождение`,
      });
    }
    byId.set(id, entry);
  }
  const dedupedById = Array.from(byId.values());

  const loadable: LoadableRecord[] = [];
  let inserted = 0;
  let updated = 0;
  let structuralShifts = 0;

  for (const { row, data } of dedupedById) {
    const id = data.id?.trim() ?? "";
    if (!/^c_\d{6}$/.test(id)) {
      rejected.push({ row, id, reason: `некорректный формат id "${data.id}"` });
      continue;
    }

    // Аномалия "сдвинутых колонок": category на самом деле город, а city - адрес.
    const categoryRaw = data.category?.trim() ?? "";
    const cityRaw = data.city?.trim() ?? "";
    if (knownCities.has(categoryRaw) || /^(ул\.|просп\.|пр-т|пер\.)/i.test(cityRaw)) {
      structuralShifts++;
      rejected.push({
        row,
        id,
        reason: `похоже на сдвиг колонок (category="${categoryRaw}", city="${cityRaw}") - строка не загружена`,
      });
      continue;
    }

    const name = repairMojibake(data.name ?? "");
    const category = repairMojibake(categoryRaw);
    const city = repairMojibake(cityRaw);
    const address = repairMojibake(data.address ?? "");
    if (name.repaired || category.repaired || city.repaired || address.repaired) {
      note(row, id, "перекодировка кириллицы исправлена (win1251 -> utf8)");
    }

    if (!name.value) {
      rejected.push({ row, id, reason: "пустое название компании" });
      continue;
    }
    if (!category.value) {
      rejected.push({ row, id, reason: "пустая категория" });
      continue;
    }

    const categoryResult = normalizeCategory(category.value, knownCategories);
    if (categoryResult.note) note(row, id, categoryResult.note);

    const cityResult = normalizeCity(city.value, knownCities);
    if (!cityResult.value) {
      rejected.push({ row, id, reason: `город "${city.value}" не удалось сопоставить со справочником` });
      continue;
    }
    if (cityResult.note) note(row, id, cityResult.note);

    const ratingResult = parseRating(data.rating ?? "");
    if (ratingResult.note) note(row, id, ratingResult.note);

    const reviewsResult = parseReviewsCount(data.reviews_count ?? "");
    if (reviewsResult.error) {
      rejected.push({ row, id, reason: reviewsResult.error });
      continue;
    }

    const siteResult = normalizeSite(data.site ?? "");
    if (siteResult.note) note(row, id, siteResult.note);

    const phoneResult = normalizePhone(data.phone ?? "");
    if (phoneResult.note) note(row, id, phoneResult.note);

    loadable.push({
      id,
      name: name.value,
      category: categoryResult.value,
      city: cityResult.value,
      address: address.value || null,
      rating: ratingResult.value,
      reviews_count: reviewsResult.value!,
      site: siteResult.value,
      phone: phoneResult.value,
    });

    if (existingIds.has(id)) updated++;
    else inserted++;
  }

  // Компании с одинаковым сайтом у разных id - подозрительно, но не повод отклонять запись
  const siteToIds = new Map<string, Set<string>>();
  for (const r of loadable) {
    if (!r.site) continue;
    if (!siteToIds.has(r.site)) siteToIds.set(r.site, new Set());
    siteToIds.get(r.site)!.add(r.id);
  }
  const sharedSites = Array.from(siteToIds.entries()).filter(([, ids]) => ids.size > 1);

  if (loadable.length > 0) {
    await pool.query(
      `INSERT INTO companies (id, name, category, city, address, rating, reviews_count, site, phone, source, updated_at)
       SELECT * FROM unnest(
         $1::text[], $2::text[], $3::text[], $4::text[], $5::text[],
         $6::numeric[], $7::int[], $8::text[], $9::text[], $10::text[]
       ), now()
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         category = EXCLUDED.category,
         city = EXCLUDED.city,
         address = EXCLUDED.address,
         rating = EXCLUDED.rating,
         reviews_count = EXCLUDED.reviews_count,
         site = EXCLUDED.site,
         phone = EXCLUDED.phone,
         source = EXCLUDED.source,
         updated_at = now()`,
      [
        loadable.map((r) => r.id),
        loadable.map((r) => r.name),
        loadable.map((r) => r.category),
        loadable.map((r) => r.city),
        loadable.map((r) => r.address),
        loadable.map((r) => r.rating),
        loadable.map((r) => r.reviews_count),
        loadable.map((r) => r.site),
        loadable.map((r) => r.phone),
        loadable.map(() => "review_csv"),
      ]
    );
  }

  console.log(`Загружено (вставлено новых): ${inserted}`);
  console.log(`Загружено (обновило существующие): ${updated}`);
  console.log(`Отклонено строк: ${rejected.length}`);
  console.log(`Точных дублей внутри файла: ${exactDuplicates}`);
  console.log(`Дублей id с отличающимися данными: ${idDuplicates}`);
  console.log(`Строк со сдвигом колонок: ${structuralShifts}`);
  console.log(`Мягких аномалий (авто-исправлено, строка загружена): ${notes.length}`);
  console.log(`Сайтов, повторяющихся у разных компаний: ${sharedSites.length}`);

  await writeReport({
    totalRows: rawRows.length,
    exactDuplicates,
    idDuplicates,
    inserted,
    updated,
    rejected,
    notes,
    duplicateNotes,
    sharedSites,
  });

  await pool.end();
}

async function writeReport(data: {
  totalRows: number;
  exactDuplicates: number;
  idDuplicates: number;
  inserted: number;
  updated: number;
  rejected: { row: number; id: string; reason: string }[];
  notes: Note[];
  duplicateNotes: Note[];
  sharedSites: [string, Set<string>][];
}) {
  const { writeFile } = await import("node:fs/promises");
  const outPath = path.join(__dirname, "..", "REVIEW_REPORT.md");

  const rejectedByReason = new Map<string, number>();
  for (const r of data.rejected) {
    const key = r.reason.replace(/"[^"]*"/g, '"…"');
    rejectedByReason.set(key, (rejectedByReason.get(key) ?? 0) + 1);
  }

  const lines: string[] = [];
  lines.push("# Отчёт по загрузке review.csv");
  lines.push("");
  lines.push(`Сформирован автоматически скриптом \`scripts/load-reviews.ts\`.`);
  lines.push("");
  lines.push("## Итоги");
  lines.push("");
  lines.push(`- Строк данных в файле: ${data.totalRows}`);
  lines.push(`- Точных дублей строк внутри файла (пропущены): ${data.exactDuplicates}`);
  lines.push(`- Дублей id с отличающимися данными (оставлено последнее вхождение): ${data.idDuplicates}`);
  lines.push(`- Загружено как новые компании: ${data.inserted}`);
  lines.push(`- Загружено как обновление существующих компаний: ${data.updated}`);
  lines.push(`- Отклонено и не загружено: ${data.rejected.length}`);
  lines.push(`- Строк с мелкими проблемами, которые исправлены автоматически: ${data.notes.length}`);
  lines.push(`- Сайтов, встречающихся у 2+ разных компаний: ${data.sharedSites.length}`);
  lines.push("");
  lines.push("## Причины отклонения строк (сгруппировано)");
  lines.push("");
  for (const [reason, count] of rejectedByReason) {
    lines.push(`- ${count} шт. — ${reason}`);
  }
  lines.push("");
  lines.push("## Все отклонённые строки");
  lines.push("");
  for (const r of data.rejected) {
    lines.push(`- строка ${r.row}, id=${r.id}: ${r.reason}`);
  }
  lines.push("");
  lines.push("## Повторяющиеся сайты у разных компаний");
  lines.push("");
  for (const [site, ids] of data.sharedSites) {
    lines.push(`- ${site}: ${Array.from(ids).join(", ")}`);
  }
  lines.push("");
  lines.push("## Точные дубли строк внутри файла (оставлено первое вхождение)");
  lines.push("");
  for (const n of data.duplicateNotes) {
    lines.push(`- строка ${n.row}, id=${n.id}: ${n.issue}`);
  }
  lines.push("");
  lines.push("## Автоматически исправленные мелкие проблемы (строка всё равно загружена)");
  lines.push("");
  for (const n of data.notes) {
    lines.push(`- строка ${n.row}, id=${n.id}: ${n.issue}`);
  }
  lines.push("");

  await writeFile(outPath, lines.join("\n"), "utf-8");
  console.log(`Отчёт записан в ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
