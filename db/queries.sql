-- 1) Топ-5 категорий по числу компаний
SELECT category, COUNT(*) AS companies_count
FROM companies
GROUP BY category
ORDER BY companies_count DESC
LIMIT 5;

-- 2) Средний рейтинг по городам среди компаний с 10+ отзывами
SELECT city, ROUND(AVG(rating), 2) AS avg_rating, COUNT(*) AS companies_count
FROM companies
WHERE reviews_count >= 10
  AND rating IS NOT NULL
GROUP BY city
ORDER BY avg_rating DESC;

-- 3) Доля компаний с сайтом по категориям
SELECT
    category,
    COUNT(*) FILTER (WHERE site IS NOT NULL AND site <> '') AS with_site,
    COUNT(*) AS total,
    ROUND(
        COUNT(*) FILTER (WHERE site IS NOT NULL AND site <> '')::NUMERIC
        / COUNT(*),
        3
    ) AS share_with_site
FROM companies
GROUP BY category
ORDER BY share_with_site DESC;
