import { describe, it, expect } from "vitest";
import { levenshtein } from "./levenshtein";

describe("levenshtein", () => {
  it("возвращает 0 для одинаковых строк", () => {
    expect(levenshtein("москва", "москва")).toBe(0);
  });

  it("считает одну замену буквы как расстояние 1", () => {
    expect(levenshtein("санкат-петербург", "санкт-петербург")).toBe(1);
  });

  it("считает вставку/удаление", () => {
    expect(levenshtein("кот", "кот_")).toBe(1);
    expect(levenshtein("кот_", "кот")).toBe(1);
  });

  it("работает с пустыми строками", () => {
    expect(levenshtein("", "")).toBe(0);
    expect(levenshtein("", "абв")).toBe(3);
    expect(levenshtein("абв", "")).toBe(3);
  });

  it("для совсем разных строк даёт большое расстояние", () => {
    expect(levenshtein("москва", "владивосток")).toBeGreaterThan(5);
  });
});
