// review.csv содержит часть строк, где кириллица была один раз неправильно
// перекодирована: настоящие UTF-8-байты прочитали как Windows-1251, а результат
// заново сохранили в UTF-8 ("РћРћРћ" вместо "ООО"). Чиним обратным преобразованием
// win1251 -> utf8 и берём его только если он реально стал чище исходной строки.
import iconv from "iconv-lite";

// UTF-8 кодирует любую кириллическую букву двумя байтами, первый из которых —
// 0xD0 или 0xD1. В CP1251 эти же байты — это ровно буквы "Р" и "С". Поэтому
// у настоящего перекодированного мусора каждая вторая "кириллическая" буква
// оказывается Р или С — в естественном русском тексте такой частоты не бывает
// (обычная доля Р+С в тексте — единицы процентов, здесь же ~40-55%).
function cyrillicRSFraction(s: string): number {
  let total = 0;
  let rs = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    if (code >= 0x0400 && code <= 0x04ff) {
      total++;
      if (ch === "Р" || ch === "С") rs++;
    }
  }
  return total >= 4 ? rs / total : 0;
}

export function repairMojibake(raw: string): { value: string; repaired: boolean } {
  if (!raw || cyrillicRSFraction(raw) < 0.3) {
    return { value: raw, repaired: false };
  }

  let candidate: string;
  try {
    candidate = iconv.decode(iconv.encode(raw, "win1251"), "utf8");
  } catch {
    return { value: raw, repaired: false };
  }

  if (candidate.includes("�") || candidate === raw || cyrillicRSFraction(candidate) >= 0.3) {
    return { value: raw, repaired: false };
  }

  return { value: candidate, repaired: true };
}
