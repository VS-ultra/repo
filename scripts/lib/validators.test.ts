import { describe, it, expect } from "vitest";
import {
  normalizeCity,
  normalizeCategory,
  parseRating,
  parseReviewsCount,
  normalizeSite,
  normalizePhone,
} from "./validators";

const KNOWN_CITIES = new Set([
  "Москва",
  "Санкт-Петербург",
  "Казань",
  "Екатеринбург",
  "Пермь",
]);

const KNOWN_CATEGORIES = new Set(["IT-интегратор", "Кофейня", "Стоматология"]);

describe("normalizeCity", () => {
  it("пропускает город как есть, если он уже в справочнике", () => {
    expect(normalizeCity("Москва", KNOWN_CITIES)).toEqual({ value: "Москва" });
  });

  it("обрезает пробелы по краям без пометки об аномалии", () => {
    expect(normalizeCity("Москва ", KNOWN_CITIES)).toEqual({ value: "Москва" });
  });

  it("нормализует регистр (москва -> Москва)", () => {
    const result = normalizeCity("москва", KNOWN_CITIES);
    expect(result.value).toBe("Москва");
    expect(result.note).toMatch(/регистр/);
  });

  it("заменяет английское Moscow на Москва", () => {
    const result = normalizeCity("Moscow", KNOWN_CITIES);
    expect(result.value).toBe("Москва");
    expect(result.note).toMatch(/англ/);
  });

  it("исправляет опечатку с расстоянием 1 (Санкат-Петербург)", () => {
    const result = normalizeCity("Санкат-Петербург", KNOWN_CITIES);
    expect(result.value).toBe("Санкт-Петербург");
    expect(result.note).toMatch(/опечатка/);
  });

  it("не пытается угадать город при большом расстоянии", () => {
    const result = normalizeCity("Владивосток", KNOWN_CITIES);
    expect(result.value).toBeNull();
  });
});

describe("normalizeCategory", () => {
  it("пропускает категорию как есть, если она уже в справочнике", () => {
    expect(normalizeCategory("Кофейня", KNOWN_CATEGORIES)).toEqual({ value: "Кофейня" });
  });

  it("нормализует регистр/пробелы при точном совпадении без учёта регистра", () => {
    const result = normalizeCategory(" кофейня ", KNOWN_CATEGORIES);
    expect(result.value).toBe("Кофейня");
    expect(result.note).toMatch(/регистр/);
  });

  it("не отклоняет незнакомую категорию, а оставляет как есть с пометкой", () => {
    const result = normalizeCategory("Барбершоп", KNOWN_CATEGORIES);
    expect(result.value).toBe("Барбершоп");
    expect(result.note).toMatch(/не найдена/);
  });
});

describe("parseRating", () => {
  it("пустую строку превращает в null без пометки", () => {
    expect(parseRating("")).toEqual({ value: null });
  });

  it('текст "N/A" превращает в null с пометкой', () => {
    const result = parseRating("N/A");
    expect(result.value).toBeNull();
    expect(result.note).toMatch(/N\/A/);
  });

  it("заменяет запятую на точку и сохраняет значение", () => {
    const result = parseRating("4,5");
    expect(result.value).toBe(4.5);
    expect(result.note).toMatch(/запятая/);
  });

  it("отклоняет отрицательный рейтинг (заменяет на null)", () => {
    const result = parseRating("-3");
    expect(result.value).toBeNull();
    expect(result.note).toMatch(/диапазона/);
  });

  it("отклоняет рейтинг выше 5", () => {
    const result = parseRating("7.2");
    expect(result.value).toBeNull();
    expect(result.note).toMatch(/диапазона/);
  });

  it("пропускает валидный рейтинг без пометки", () => {
    expect(parseRating("4.1")).toEqual({ value: 4.1 });
  });
});

describe("parseReviewsCount", () => {
  it("отклоняет пустое значение", () => {
    const result = parseReviewsCount("");
    expect(result.value).toBeNull();
    expect(result.error).toBeDefined();
  });

  it("отклоняет нечисловой текст (много)", () => {
    const result = parseReviewsCount("много");
    expect(result.value).toBeNull();
    expect(result.error).toMatch(/нечисловой/);
  });

  it("отклоняет дробное значение", () => {
    const result = parseReviewsCount("45.5");
    expect(result.value).toBeNull();
    expect(result.error).toMatch(/дробный/);
  });

  it("отклоняет отрицательное значение", () => {
    const result = parseReviewsCount("-10");
    expect(result.value).toBeNull();
    expect(result.error).toMatch(/отрицательный/);
  });

  it("принимает 0 как валидное значение", () => {
    expect(parseReviewsCount("0")).toEqual({ value: 0 });
  });

  it("принимает обычное целое число", () => {
    expect(parseReviewsCount("42")).toEqual({ value: 42 });
  });

  it("отклоняет значение, переполняющее Postgres INTEGER", () => {
    const result = parseReviewsCount("99999999999");
    expect(result.value).toBeNull();
    expect(result.error).toMatch(/большой/);
  });

  it("принимает значение прямо на границе INTEGER", () => {
    expect(parseReviewsCount("2147483647")).toEqual({ value: 2147483647 });
  });
});

describe("normalizeSite", () => {
  it("пустую строку превращает в null", () => {
    expect(normalizeSite("")).toEqual({ value: null });
  });

  it('текст "нет сайта" превращает в null', () => {
    const result = normalizeSite("нет сайта");
    expect(result.value).toBeNull();
  });

  it("пустой URL без домена превращает в null", () => {
    const result = normalizeSite("https://");
    expect(result.value).toBeNull();
  });

  it("исправляет опечатку в протоколе htp://", () => {
    const result = normalizeSite("htp://example.ru");
    expect(result.value).toBe("http://example.ru");
    expect(result.note).toMatch(/протокол/);
  });

  it("пропускает валидный URL без изменений", () => {
    expect(normalizeSite("https://example.ru")).toEqual({ value: "https://example.ru" });
  });

  it("отклоняет произвольный текст, не похожий на URL, вместо того чтобы сохранить как есть", () => {
    const result = normalizeSite("смотри вконтакте");
    expect(result.value).toBeNull();
    expect(result.note).toMatch(/не похож/);
  });

  it("отклоняет URL с не-http(s) протоколом", () => {
    const result = normalizeSite("ftp://example.ru");
    expect(result.value).toBeNull();
  });

  it('отклоняет короткие заглушки вроде "-" или "n/a"', () => {
    expect(normalizeSite("-").value).toBeNull();
    expect(normalizeSite("n/a").value).toBeNull();
  });
});

describe("normalizePhone", () => {
  it("пустую строку превращает в null", () => {
    expect(normalizePhone("")).toEqual({ value: null });
  });

  it("телефон с буквами превращает в null", () => {
    const result = normalizePhone("8 (925) abc-12-34");
    expect(result.value).toBeNull();
    expect(result.note).toMatch(/буквы/);
  });

  it("слишком короткий/обрезанный телефон превращает в null", () => {
    const result = normalizePhone("+7");
    expect(result.value).toBeNull();
    expect(result.note).toMatch(/обрезан/);
  });

  it("пропускает валидный телефон без изменений", () => {
    expect(normalizePhone("+7 (495) 248-44-40")).toEqual({ value: "+7 (495) 248-44-40" });
  });

  it("ловит букву ё в номере телефона, а не только а-я", () => {
    const result = normalizePhone("+7 (925) ё23-45-67");
    expect(result.value).toBeNull();
    expect(result.note).toMatch(/буквы/);
  });
});
