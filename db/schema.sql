-- Схема хранит компании из выгрузки внутреннего API (задача 1) и из review.csv (задача 3)
-- в одной таблице. id — естественный ключ из исходных данных (c_XXXXXX), поэтому
-- дедупликация и апдейты делаются через ON CONFLICT (id) в загрузочных скриптах.

CREATE TABLE IF NOT EXISTS companies (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    category       TEXT NOT NULL,
    city           TEXT NOT NULL,
    address        TEXT,
    rating         NUMERIC(2, 1) CHECK (rating IS NULL OR (rating >= 0 AND rating <= 5)),
    reviews_count  INTEGER NOT NULL DEFAULT 0 CHECK (reviews_count >= 0),
    site           TEXT,
    phone          TEXT,
    -- откуда пришла запись и когда обновлена в последний раз — нужно для отчёта по review.csv
    source         TEXT NOT NULL DEFAULT 'page_dump',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Топ-5 категорий, средний рейтинг по городам — фильтрация/группировка по этим полям
CREATE INDEX IF NOT EXISTS idx_companies_category ON companies (category);
CREATE INDEX IF NOT EXISTS idx_companies_city ON companies (city);

-- Поиск по названию в /companies (ILIKE '%...%') — обычный btree тут не поможет для
-- подстрочного поиска, но для ~1000 строк last-resort seq scan укладывается в единицы мс.
-- При росте датасета стоит добавить pg_trgm + GIN индекс по name.
CREATE INDEX IF NOT EXISTS idx_companies_name_lower ON companies (lower(name));
