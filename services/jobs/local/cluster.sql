CREATE TABLE news_articles (
    id uuid PRIMARY KEY,
    stock_code text,
    headline text NOT NULL,
    published_at timestamptz NOT NULL,
    cluster_id uuid,
    cluster_is_primary boolean
);

-- Two versions of each story share unique word triples. All stories compete
-- in one market bucket. Distinct times also pin the expected primary and root.
INSERT INTO news_articles (id, stock_code, headline, published_at)
SELECT md5(story || '/' || edition)::uuid, NULL,
       CASE WHEN story % 10 = 0 THEN 'global markets morning report ' ELSE '' END ||
       format('miner%s reports%s copper%s production%s outlook%s', story, story, story, story, story),
       now() - (edition || ' minutes')::interval
FROM generate_series(1, :groups) AS story CROSS JOIN generate_series(1, 2) AS edition;

INSERT INTO news_articles (id, stock_code, headline, published_at)
VALUES (md5('single')::uuid, NULL, 'inflation cools while global yields hold steady', now());
