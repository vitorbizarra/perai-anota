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
    let cleaned: String = input
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    let terms: Vec<String> = cleaned
        .split_whitespace()
        .map(|term| format!("\"{term}\"*"))
        .collect();
    if terms.is_empty() {
        None
    } else {
        Some(terms.join(" "))
    }
}

/// Full-text search over page titles and bodies, best matches first.
/// Title matches weigh more than body matches. Archived pages are skipped.
pub fn search_pages(conn: &Connection, query: &str) -> Result<Vec<SearchResult>> {
    let Some(fts_query) = to_fts_query(query) else {
        return Ok(Vec::new());
    };
    let mut stmt = conn.prepare(
        "SELECT pages.id, pages.title, pages.icon,
                snippet(pages_fts, -1, ?2, ?3, '…', ?4)
         FROM pages_fts
         JOIN pages ON pages.id = pages_fts.rowid
         WHERE pages_fts MATCH ?1 AND pages.archived = 0
         ORDER BY bm25(pages_fts, 5.0, 1.0)
         LIMIT ?5",
    )?;
    let results = stmt
        .query_map(
            params![
                fts_query,
                MATCH_START,
                MATCH_END,
                SNIPPET_TOKENS,
                MAX_RESULTS
            ],
            |row| {
                Ok(SearchResult {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    icon: row.get(2)?,
                    snippet: row.get(3)?,
                })
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(results)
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
    }

    #[test]
    fn search_finds_body_and_title_with_snippet() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, None, "Receitas").unwrap();
        save_page(
            &mut conn,
            page.id,
            "Receitas",
            "[]",
            "Bolo de cenoura com cobertura de chocolate",
        )
        .unwrap();

        let by_body = search_pages(&conn, "cenoura").unwrap();
        assert_eq!(ids(&by_body), vec![page.id]);
        assert!(
            by_body[0]
                .snippet
                .contains(&format!("{MATCH_START}cenoura{MATCH_END}"))
        );

        let by_title = search_pages(&conn, "receit").unwrap();
        assert_eq!(ids(&by_title), vec![page.id]);
    }

    #[test]
    fn search_ignores_accents_and_case() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, None, "Café da manhã").unwrap();
        assert_eq!(
            ids(&search_pages(&conn, "CAFE MANHA").unwrap()),
            vec![page.id]
        );
        assert_eq!(ids(&search_pages(&conn, "manhã").unwrap()), vec![page.id]);
    }

    #[test]
    fn search_requires_all_terms() {
        let mut conn = open_in_memory().unwrap();
        let both = create_page(&mut conn, None, "alpha beta").unwrap();
        create_page(&mut conn, None, "alpha only").unwrap();
        assert_eq!(
            ids(&search_pages(&conn, "alpha beta").unwrap()),
            vec![both.id]
        );
    }

    #[test]
    fn search_ranks_title_matches_first() {
        let mut conn = open_in_memory().unwrap();
        let body_match = create_page(&mut conn, None, "Notas").unwrap();
        save_page(
            &mut conn,
            body_match.id,
            "Notas",
            "[]",
            "lembrar do mercado",
        )
        .unwrap();
        let title_match = create_page(&mut conn, None, "Mercado").unwrap();

        assert_eq!(
            ids(&search_pages(&conn, "mercado").unwrap()),
            vec![title_match.id, body_match.id]
        );
    }

    #[test]
    fn search_skips_archived_pages() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, None, "Segredo").unwrap();
        conn.execute("UPDATE pages SET archived = 1 WHERE id = ?1", [page.id])
            .unwrap();
        assert!(search_pages(&conn, "segredo").unwrap().is_empty());
    }

    #[test]
    fn search_survives_hostile_queries() {
        let mut conn = open_in_memory().unwrap();
        create_page(&mut conn, None, "Qualquer coisa").unwrap();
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
                search_pages(&conn, query).is_ok(),
                "query failed: {query:?}"
            );
        }
    }

    #[test]
    fn search_reflects_renames_and_deletes() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, None, "Antigo").unwrap();
        save_page(&mut conn, page.id, "Novo", "[]", "").unwrap();
        assert!(search_pages(&conn, "antigo").unwrap().is_empty());
        assert_eq!(ids(&search_pages(&conn, "novo").unwrap()), vec![page.id]);

        crate::db::pages::delete_page(&mut conn, page.id).unwrap();
        assert!(search_pages(&conn, "novo").unwrap().is_empty());
    }
}
