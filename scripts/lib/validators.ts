// Чистые функции нормализации/валидации полей review.csv, вынесенные отдельно
// от scripts/load-reviews.ts, чтобы их можно было покрыть юнит-тестами без
// поднятия Postgres (load-reviews.ts на импорте тянет за собой lib/db.ts).
import { levenshtein } from "./levenshtein";

// load-reviews.ts вызывает normalizeCity() один раз на каждую строку CSV с одним
// и тем же объектом knownCities - кэшируем производную от него map по ссылке,
// чтобы не пересобирать её на каждый вызов.
const lowerToCanonicalCache = new WeakMap<Set<string>, Map<string, string>>();

function getLowerToCanonical(knownCities: Set<string>): Map<string, string> {
  let map = lowerToCanonicalCache.get(knownCities);
  if (!map) {
    map = new Map(Array.from(knownCities).map((c) => [c.toLowerCase(), c]));
    lowerToCanonicalCache.set(knownCities, map);
  }
  return map;
}

export function normalizeCity(
  raw: string,
  knownCities: Set<string>
): { value: string | null; note?: string } {
  const trimmed = raw.trim();
  if (knownCities.has(trimmed)) return { value: trimmed };

  const lowerToCanonical = getLowerToCanonical(knownCities);
  const lower = trimmed.toLowerCase();
  if (lowerToCanonical.has(lower)) {
    return { value: lowerToCanonical.get(lower)!, note: `регистр/пробелы нормализованы ("${raw}")` };
  }

  const knownEnglishAliases: Record<string, string> = { moscow: "Москва" };
  if (knownEnglishAliases[lower]) {
    return { value: knownEnglishAliases[lower], note: `англ. написание заменено на русское ("${raw}")` };
  }

  let best: string | null = null;
  let bestDist = Infinity;
  for (const city of knownCities) {
    const d = levenshtein(lower, city.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = city;
    }
  }
  if (best && bestDist <= 2) {
    return { value: best, note: `опечатка исправлена: "${raw}" -> "${best}" (расстояние ${bestDist})` };
  }
  return { value: null };
}

// В отличие от города, незнакомая категория не обязательно ошибка - у новых
// компаний (id вне исходного диапазона) вполне может быть категория, которой
// раньше не было. Поэтому только нормализуем регистр/пробелы при точном
// совпадении без учёта регистра, а не найденную - оставляем как есть и просто
// отмечаем в отчёте, не отклоняя строку.
export function normalizeCategory(
  raw: string,
  knownCategories: Set<string>
): { value: string; note?: string } {
  const trimmed = raw.trim();
  if (knownCategories.has(trimmed)) return { value: trimmed };

  const lower = trimmed.toLowerCase();
  for (const category of knownCategories) {
    if (category.toLowerCase() === lower) {
      return { value: category, note: `регистр/пробелы категории нормализованы ("${raw}")` };
    }
  }

  return { value: trimmed, note: `категория "${trimmed}" не найдена в справочнике, оставлена как есть` };
}

export function parseRating(raw: string): { value: number | null; note?: string } {
  const trimmed = raw.trim();
  if (trimmed === "") return { value: null };
  if (/^n\/a$/i.test(trimmed)) return { value: null, note: `текст "N/A" заменён на NULL` };

  const normalized = trimmed.replace(",", ".");
  const num = Number(normalized);
  if (Number.isNaN(num)) {
    return { value: null, note: `нечисловой rating "${raw}" заменён на NULL` };
  }
  if (num < 0 || num > 5) {
    return { value: null, note: `rating "${raw}" вне диапазона 0..5, заменён на NULL` };
  }
  const rounded = Math.round(num * 10) / 10;
  if (normalized !== trimmed) {
    return { value: rounded, note: `запятая в rating "${raw}" заменена на точку` };
  }
  return { value: rounded };
}

// Ограничение снизу совпадает с диапазоном INTEGER в Postgres (schema.sql,
// колонка reviews_count) - иначе одно огромное число валит вставку всего батча.
const POSTGRES_INT4_MAX = 2147483647;

export function parseReviewsCount(raw: string): { value: number | null; error?: string } {
  const trimmed = raw.trim();
  if (trimmed === "") return { value: null, error: "reviews_count пустой" };
  const num = Number(trimmed);
  if (Number.isNaN(num)) return { value: null, error: `нечисловой reviews_count "${raw}"` };
  if (!Number.isInteger(num)) return { value: null, error: `дробный reviews_count "${raw}"` };
  if (num < 0) return { value: null, error: `отрицательный reviews_count "${raw}"` };
  if (num > POSTGRES_INT4_MAX) return { value: null, error: `слишком большой reviews_count "${raw}"` };
  return { value: num };
}

export function normalizeSite(raw: string): { value: string | null; note?: string } {
  const trimmed = raw.trim();
  if (trimmed === "") return { value: null };
  if (/^нет сайта$/i.test(trimmed)) return { value: null, note: `текст "${raw}" заменён на NULL` };

  let candidate = trimmed;
  let protocolFixed = false;
  if (/^htp:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^htp:\/\//i, "http://");
    protocolFixed = true;
  }

  // Частные случаи (нет сайта, опечатка в протоколе) уже обработаны выше -
  // остальное просто обязано быть похоже на настоящий http(s)-URL, иначе
  // любой текст ("-", "n/a", "смотри вконтакте"...) молча лёг бы в site как есть.
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { value: null, note: `сайт "${raw}" не похож на URL, заменён на NULL` };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { value: null, note: `сайт "${raw}" не похож на http(s)-адрес, заменён на NULL` };
  }

  if (protocolFixed) {
    return { value: candidate, note: `опечатка в протоколе исправлена: "${raw}" -> "${candidate}"` };
  }
  return { value: candidate };
}

export function normalizePhone(raw: string): { value: string | null; note?: string } {
  const trimmed = raw.trim();
  if (trimmed === "") return { value: null };
  if (/[a-zA-Zа-яёА-ЯЁ]/.test(trimmed)) {
    return { value: null, note: `буквы в номере телефона "${raw}" -> NULL` };
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 10) {
    return { value: null, note: `телефон "${raw}" обрезан/неполный -> NULL` };
  }
  return { value: trimmed };
}
