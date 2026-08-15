import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

interface Company {
  id: string;
  name: string;
  category: string;
  city: string;
  address: string | null;
  rating: string | null;
  reviews_count: number;
  site: string | null;
  phone: string | null;
}

const RESULTS_LIMIT = 300;

async function getCities(): Promise<string[]> {
  const { rows } = await pool.query<{ city: string }>(
    "SELECT DISTINCT city FROM companies ORDER BY city"
  );
  return rows.map((r) => r.city);
}

async function getCompanies(q: string, city: string) {
  // count(*) OVER() считается по всем строкам, прошедшим WHERE, ДО применения
  // LIMIT — так на весь запрос уходит один round-trip к БД вместо двух
  // с продублированным условием фильтрации.
  const { rows } = await pool.query<Company & { total_count: string }>(
    `SELECT id, name, category, city, address, rating, reviews_count, site, phone,
            count(*) OVER() AS total_count
     FROM companies
     WHERE ($1 = '' OR name ILIKE '%' || $1 || '%')
       AND ($2 = '' OR city = $2)
     ORDER BY name
     LIMIT ${RESULTS_LIMIT}`,
    [q, city]
  );

  const totalCount = rows.length > 0 ? Number(rows[0].total_count) : 0;
  return { rows, shownCount: rows.length, totalCount };
}

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: { q?: string; city?: string };
}) {
  const q = searchParams.q?.trim() ?? "";
  const city = searchParams.city?.trim() ?? "";

  const [cities, { rows, shownCount, totalCount }] = await Promise.all([
    getCities(),
    getCompanies(q, city),
  ]);

  return (
    <main style={{ padding: 32, maxWidth: 1200, margin: "0 auto" }}>
      <h1>Компании</h1>

      <form method="GET" style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <input
          type="text"
          name="q"
          defaultValue={q}
          placeholder="Поиск по названию…"
          style={{ padding: "8px 12px", flex: "1 1 260px", fontSize: 14 }}
        />
        <select name="city" defaultValue={city} style={{ padding: "8px 12px", fontSize: 14 }}>
          <option value="">Все города</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <button type="submit" style={{ padding: "8px 16px", fontSize: 14 }}>
          Найти
        </button>
        {(q || city) && (
          <a href="/companies" style={{ alignSelf: "center", fontSize: 14 }}>
            Сбросить
          </a>
        )}
      </form>

      <p style={{ color: "#555", fontSize: 14 }}>
        Найдено: {totalCount}
        {totalCount > shownCount ? ` (показаны первые ${shownCount})` : ""}
      </p>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "2px solid #ddd" }}>
              <th style={{ padding: 8 }}>Название</th>
              <th style={{ padding: 8 }}>Категория</th>
              <th style={{ padding: 8 }}>Город</th>
              <th style={{ padding: 8 }}>Адрес</th>
              <th style={{ padding: 8 }}>Рейтинг</th>
              <th style={{ padding: 8 }}>Отзывы</th>
              <th style={{ padding: 8 }}>Сайт</th>
              <th style={{ padding: 8 }}>Телефон</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} style={{ borderBottom: "1px solid #eee" }}>
                <td style={{ padding: 8 }}>{c.name}</td>
                <td style={{ padding: 8 }}>{c.category}</td>
                <td style={{ padding: 8 }}>{c.city}</td>
                <td style={{ padding: 8 }}>{c.address ?? "—"}</td>
                <td style={{ padding: 8 }}>{c.rating ?? "—"}</td>
                <td style={{ padding: 8 }}>{c.reviews_count}</td>
                <td style={{ padding: 8 }}>
                  {c.site ? (
                    <a href={c.site} target="_blank" rel="noreferrer">
                      сайт
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
                <td style={{ padding: 8 }}>{c.phone ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p style={{ padding: 16, color: "#777" }}>Ничего не найдено.</p>}
      </div>
    </main>
  );
}
