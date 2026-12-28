use rusqlite::{Connection, params};
use serde::Serialize;

use super::Result;

/// Marks the start of a matched term inside `SearchResult::snippet`.
/// Private-use characters never appear in normal text, so the frontend can
/// split on them safely instead of rendering HTML.
pub const MATCH_START: &str = "\u{E000}";
/// Marks the end of a matched term inside `SearchResult::snippet`.
pub const MATCH_END: &str = "\u{E001}";

const MAX_RESULTS: i64 = 50;
const SNIPPET_TOKENS: i64 = 16;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub id: i64,
    pub title: String,
    pub icon: Option<String>,
    pub snippet: String,
}

/// Turns free user input into a safe FTS5 query: every word becomes a quoted
/// prefix term, and all terms must match. Punctuation and FTS5 operators in
/// the input are treated as plain separators. Returns `None` when nothing
/// searchable is left.
pub fn to_fts_query(input: &str) -> Option<String> {
    let terms = fts_terms(input);
    (!terms.is_empty()).then(|| terms.join(" "))
}

/// Like `to_fts_query`, but any one of the words is enough. Pages with more
/// of them rank first.
pub fn to_fts_query_any(input: &str) -> Option<String> {
    let terms = fts_terms(input);
    (!terms.is_empty()).then(|| terms.join(" OR "))
}

fn fts_terms(input: &str) -> Vec<String> {
    let cleaned: String = input
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    cleaned
        .split_whitespace()
        .map(|term| format!("\"{term}\"*"))
        .collect()
}

/// The index a page is searched with: the one on disk, or for private pages
/// the one kept in memory while the vault is unlocked (see `db::vault`).
pub(crate) fn index_table(sealed: bool) -> &'static str {
    if sealed {
        "temp.private_fts"
    } else {
        "main.pages_fts"
    }
}

/// Puts a page's title and text in the index it belongs to, and only there.
pub(crate) fn index_page(
    conn: &Connection,
    id: i64,
    sealed: bool,
    title: &str,
    plain_text: &str,
) -> Result<()> {
    for table in [index_table(false), index_table(true)] {
        conn.execute(&format!("DELETE FROM {table} WHERE rowid = ?1"), [id])?;
    }
    conn.execute(
        &format!(
            "INSERT INTO {} (rowid, title, body) VALUES (?1, ?2, ?3)",
            index_table(sealed)
        ),
        params![id, title, plain_text],
    )?;
    Ok(())
}

/// Full-text search over page titles and bodies, best matches first.
/// Searches one workspace. Title matches weigh more than body matches.
/// Archived and trashed pages are skipped, and private ones while locked.
pub fn search_pages(
    conn: &Connection,
    workspace_id: i64,
    query: &str,
) -> Result<Vec<SearchResult>> {
    search_labeled_pages(conn, workspace_id, query, &[])
}

/// Like `search_pages`, but only among pages carrying at least one of
/// `label_ids` (all pages when it is empty).
pub fn search_labeled_pages(
    conn: &Connection,
    workspace_id: i64,
    query: &str,
    label_ids: &[i64],
) -> Result<Vec<SearchResult>> {
    match to_fts_query(query) {
        Some(fts_query) => run_search(conn, workspace_id, &fts_query, label_ids),
        None => Ok(Vec::new()),
    }
}

/// Like `search_labeled_pages`, but pages with any one of the words match:
/// for when no page has them all.
pub fn search_labeled_pages_any(
    conn: &Connection,
    workspace_id: i64,
    query: &str,
    label_ids: &[i64],
) -> Result<Vec<SearchResult>> {
    match to_fts_query_any(query) {
        Some(fts_query) => run_search(conn, workspace_id, &fts_query, label_ids),
        None => Ok(Vec::new()),
    }
}

fn run_search(
    conn: &Connection,
    workspace_id: i64,
    fts_query: &str,
    label_ids: &[i64],
) -> Result<Vec<SearchResult>> {
    // A JSON array, read with json_each; empty means no label filter.
    let labels = if label_ids.is_empty() {
        String::new()
    } else {
        serde_json::to_string(label_ids).unwrap_or_default()
    };
    let mut found: Vec<(f64, SearchResult)> = Vec::new();
    for (table, sealed) in [("pages_fts", false), ("private_fts", true)] {
        let mut stmt = conn.prepare(&format!(
            "SELECT pages.id, {table}.title, pages.icon,
                    snippet({table}, -1, ?2, ?3, '…', ?4), bm25({table}, 5.0, 1.0) AS rank
             FROM {table}
             JOIN pages ON pages.id = {table}.rowid
             WHERE {table} MATCH ?1 AND pages.workspace_id = ?6 AND pages.sealed = ?8
               AND pages.archived = 0 AND pages.deleted_at IS NULL
               AND (?7 = '' OR pages.id IN (
                   SELECT page_id FROM page_labels WHERE label_id IN (SELECT value FROM json_each(?7))
               ))
             ORDER BY rank
             LIMIT ?5"
        ))?;
        let rows = stmt.query_map(
            params![
                fts_query,
                MATCH_START,
                MATCH_END,
                SNIPPET_TOKENS,
                MAX_RESULTS,
                workspace_id,
                labels,
                sealed
            ],
            |row| {
                Ok((
                    row.get(4)?,
                    SearchResult {
                        id: row.get(0)?,
                        title: row.get(1)?,
                        icon: row.get(2)?,
                        snippet: row.get(3)?,
                    },
                ))
            },
        )?;
        for row in rows {
            found.push(row?);
        }
    }
    // Lower is better; a stable sort keeps each index's own order.
    found.sort_by(|(a, _), (b, _)| a.total_cmp(b));
    found.truncate(MAX_RESULTS as usize);
    Ok(found.into_iter().map(|(_, result)| result).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::pages::{create_page, save_page};

    fn ids(results: &[SearchResult]) -> Vec<i64> {
        results.iter().map(|r| r.id).collect()
    }

    #[test]
    fn to_fts_query_quotes_terms_and_strips_syntax() {
        assert_eq!(
            to_fts_query("bolo de cenoura").as_deref(),
            Some("\"bolo\"* \"de\"* \"cenoura\"*")
        );
        assert_eq!(
            to_fts_query("\"foo AND (bar* NEAR:").as_deref(),
            Some("\"foo\"* \"AND\"* \"bar\"* \"NEAR\"*")
        );
        assert_eq!(to_fts_query("  \"()*: -  ").as_deref(), None);
        assert_eq!(to_fts_query("").as_deref(), None);
        assert_eq!(
            to_fts_query_any("bolo cenoura").as_deref(),
            Some("\"bolo\"* OR \"cenoura\"*")
        );
        assert_eq!(to_fts_query_any(" () ").as_deref(), None);
    }

    #[test]
    fn any_word_search_ranks_pages_with_more_words_first() {
        let mut conn = open_in_memory().unwrap();
        let one = create_page(&mut conn, 1, None, "Um").unwrap();
        save_page(&mut conn, one.id, "Um", "[]", "bolo de fubá").unwrap();
        let two = create_page(&mut conn, 1, None, "Dois").unwrap();
        save_page(&mut conn, two.id, "Dois", "[]", "bolo de cenoura").unwrap();
        create_page(&mut conn, 1, None, "Nada").unwrap();

        assert!(
            search_pages(&conn, 1, "bolo cenoura chocolate")
                .unwrap()
                .is_empty()
        );
        let found = search_labeled_pages_any(&conn, 1, "bolo cenoura chocolate", &[]).unwrap();
        assert_eq!(ids(&found), vec![two.id, one.id]);
    }

    #[test]
    fn search_finds_body_and_title_with_snippet() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Receitas").unwrap();
        save_page(
            &mut conn,
            page.id,
            "Receitas",
            "[]",
            "Bolo de cenoura com cobertura de chocolate",
        )
        .unwrap();

        let by_body = search_pages(&conn, 1, "cenoura").unwrap();
        assert_eq!(ids(&by_body), vec![page.id]);
        assert!(
            by_body[0]
                .snippet
                .contains(&format!("{MATCH_START}cenoura{MATCH_END}"))
        );

        let by_title = search_pages(&conn, 1, "receit").unwrap();
        assert_eq!(ids(&by_title), vec![page.id]);
    }

    #[test]
    fn search_ignores_accents_and_case() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Café da manhã").unwrap();
        assert_eq!(
            ids(&search_pages(&conn, 1, "CAFE MANHA").unwrap()),
            vec![page.id]
        );
        assert_eq!(
            ids(&search_pages(&conn, 1, "manhã").unwrap()),
            vec![page.id]
        );
    }

    #[test]
    fn search_requires_all_terms() {
        let mut conn = open_in_memory().unwrap();
        let both = create_page(&mut conn, 1, None, "alpha beta").unwrap();
        create_page(&mut conn, 1, None, "alpha only").unwrap();
        assert_eq!(
            ids(&search_pages(&conn, 1, "alpha beta").unwrap()),
            vec![both.id]
        );
    }

    #[test]
    fn search_ranks_title_matches_first() {
        let mut conn = open_in_memory().unwrap();
        let body_match = create_page(&mut conn, 1, None, "Notas").unwrap();
        save_page(
            &mut conn,
            body_match.id,
            "Notas",
            "[]",
            "lembrar do mercado",
        )
        .unwrap();
        let title_match = create_page(&mut conn, 1, None, "Mercado").unwrap();

        assert_eq!(
            ids(&search_pages(&conn, 1, "mercado").unwrap()),
            vec![title_match.id, body_match.id]
        );
    }

    #[test]
    fn search_is_scoped_to_the_workspace() {
        let mut conn = open_in_memory().unwrap();
        let other = crate::db::workspaces::create_workspace(&conn, "Outro").unwrap();
        create_page(&mut conn, other.id, None, "Segredo").unwrap();
        assert!(search_pages(&conn, 1, "segredo").unwrap().is_empty());
        assert_eq!(search_pages(&conn, other.id, "segredo").unwrap().len(), 1);
    }

    #[test]
    fn search_skips_archived_pages() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Segredo").unwrap();
        conn.execute("UPDATE pages SET archived = 1 WHERE id = ?1", [page.id])
            .unwrap();
        assert!(search_pages(&conn, 1, "segredo").unwrap().is_empty());
    }

    #[test]
    fn search_survives_hostile_queries() {
        let mut conn = open_in_memory().unwrap();
        create_page(&mut conn, 1, None, "Qualquer coisa").unwrap();
        for query in [
            "\"",
            "(",
            "a OR",
            "NOT",
            "*",
            "col:x",
            "a\"b",
            "^x",
            "NEAR(a b)",
            "   ",
        ] {
            assert!(
                search_pages(&conn, 1, query).is_ok(),
                "query failed: {query:?}"
            );
        }
    }

    #[test]
    fn search_reflects_renames_and_deletes() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Antigo").unwrap();
        save_page(&mut conn, page.id, "Novo", "[]", "").unwrap();
        assert!(search_pages(&conn, 1, "antigo").unwrap().is_empty());
        assert_eq!(ids(&search_pages(&conn, 1, "novo").unwrap()), vec![page.id]);

        crate::db::pages::delete_page(&mut conn, page.id).unwrap();
        assert!(search_pages(&conn, 1, "novo").unwrap().is_empty());
    }

    #[test]
    fn search_can_be_limited_to_labels() {
        let mut conn = open_in_memory().unwrap();
        let tech = crate::db::labels::create_label(&conn, 1, "Tech", "green").unwrap();
        let home = crate::db::labels::create_label(&conn, 1, "Casa", "blue").unwrap();
        let a = create_page(&mut conn, 1, None, "Notas de Rust").unwrap();
        let b = create_page(&mut conn, 1, None, "Notas da reforma").unwrap();
        let c = create_page(&mut conn, 1, None, "Notas soltas").unwrap();
        crate::db::labels::set_page_labels(&mut conn, a.id, &[tech.id]).unwrap();
        crate::db::labels::set_page_labels(&mut conn, b.id, &[home.id]).unwrap();

        assert_eq!(
            search_labeled_pages(&conn, 1, "notas", &[]).unwrap().len(),
            3
        );
        let only_tech = search_labeled_pages(&conn, 1, "notas", &[tech.id]).unwrap();
        assert_eq!(
            only_tech.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![a.id]
        );
        let either = search_labeled_pages(&conn, 1, "notas", &[tech.id, home.id]).unwrap();
        assert_eq!(either.len(), 2);
        assert!(either.iter().all(|r| r.id != c.id));
    }
}
