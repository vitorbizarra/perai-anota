-- Links between pages: one row for each page another page links to (a
-- `pageLink` in its content), rewritten whenever the page is saved. The base
-- for backlinks. Links to a page deleted for good go with it.
CREATE TABLE page_links (
    source_id INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
    target_id INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
    PRIMARY KEY (source_id, target_id)
) WITHOUT ROWID;

CREATE INDEX idx_page_links_target ON page_links (target_id);

-- Links written before this table, such as those made with "/page".
INSERT OR IGNORE INTO page_links (source_id, target_id)
SELECT DISTINCT p.id, CAST(json_extract(node.value, '$.props.pageId') AS INTEGER)
FROM pages AS p, json_tree(p.content) AS node
WHERE json_valid(p.content)
  AND node.type = 'object'
  AND json_extract(node.value, '$.type') = 'pageLink'
  AND CAST(json_extract(node.value, '$.props.pageId') AS INTEGER) IN (SELECT id FROM pages)
  AND CAST(json_extract(node.value, '$.props.pageId') AS INTEGER) <> p.id;
