import { describe, it, expect } from "vitest";
import { repairMojibake } from "./mojibake";

describe("repairMojibake", () => {
  it("чинит реальный битый пример из review.csv (строка 113)", () => {
    const result = repairMojibake("РћРћРћ В«Р—Р°СЂСЏ РўРµС…В»");
    expect(result.repaired).toBe(true);
    expect(result.value).toBe('ООО «Заря Тех»');
  });

  it("чинит битый город (строка 155)", () => {
    const result = repairMojibake("РњРѕСЃРєРІР°");
    expect(result.repaired).toBe(true);
    expect(result.value).toBe("Москва");
  });

  it("не трогает нормальный русский текст", () => {
    const result = repairMojibake("ООО «Прайм Медиа»");
    expect(result.repaired).toBe(false);
    expect(result.value).toBe("ООО «Прайм Медиа»");
  });

  it("не трогает обычные категории и города", () => {
    expect(repairMojibake("IT-интегратор").repaired).toBe(false);
    expect(repairMojibake("Санкт-Петербург").repaired).toBe(false);
    expect(repairMojibake("Строительная компания").repaired).toBe(false);
  });

  it("не трогает пустую строку", () => {
    expect(repairMojibake("").value).toBe("");
    expect(repairMojibake("").repaired).toBe(false);
  });

  it("не трогает короткие/латинские строки без кириллицы", () => {
    expect(repairMojibake("https://example.ru").repaired).toBe(false);
    expect(repairMojibake("+7 (900) 000-00-00").repaired).toBe(false);
  });
});
