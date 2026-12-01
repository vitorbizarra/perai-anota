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
/// Searches one workspace. Title matches weigh more than body matches.
/// Archived and trashed pages are skipped.
pub fn search_pages(
    conn: &Connection,
    workspace_id: i64,
    query: &str,
) -> Result<Vec<SearchResult>> {
    let Some(fts_query) = to_fts_query(query) else {
        return Ok(Vec::new());
    };
    let mut stmt = conn.prepare(
        "SELECT pages.id, pages.title, pages.icon,
                snippet(pages_fts, -1, ?2, ?3, '…', ?4)
         FROM pages_fts
         JOIN pages ON pages.id = pages_fts.rowid
         WHERE pages_fts MATCH ?1 AND pages.workspace_id = ?6 AND pages.archived = 0 AND pages.deleted_at IS NULL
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
                MAX_RESULTS,
                workspace_id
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
}
