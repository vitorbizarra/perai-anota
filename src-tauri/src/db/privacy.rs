//! Private pages and workspaces. The user marks a page or a workspace private,
//! and everything inside is encrypted ("sealed") with the vault's key: titles,
//! text and earlier versions of pages, and a workspace's events and start
//! screen. A page is sealed exactly when it, a page above it or its workspace
//! is marked. What stays readable is the structure: names of workspaces,
//! labels, icons, covers, dates and which page is inside which.
//!
//! Moving a private page never opens it: taken out of a private place, it gets
//! a mark of its own. Only removing the mark decrypts.

use std::collections::BTreeSet;

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::Value;

use super::workspaces::workspace_exists;
use super::{Error, Result, links, search, vault};
use crate::markdown::plain_text;
use crate::media;

/// Whether a page at this place is private because of where it is.
pub(crate) fn place_is_private(
    conn: &Connection,
    workspace_id: i64,
    parent_id: Option<i64>,
) -> Result<bool> {
    // A page is sealed when anything above it is private, so its parent says it all.
    Ok(conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM workspaces WHERE id = ?1 AND private)
             OR EXISTS (SELECT 1 FROM pages WHERE id = ?2 AND sealed)",
        params![workspace_id, parent_id],
        |row| row.get(0),
    )?)
}

pub(crate) fn is_sealed(conn: &Connection, page_id: i64) -> Result<bool> {
    conn.query_row("SELECT sealed FROM pages WHERE id = ?1", [page_id], |row| {
        row.get(0)
    })
    .optional()?
    .ok_or(Error::PageNotFound)
}

pub fn workspace_is_private(conn: &Connection, id: i64) -> Result<bool> {
    conn.query_row(
        "SELECT private FROM workspaces WHERE id = ?1",
        [id],
        |row| row.get(0),
    )
    .optional()?
    .ok_or(Error::WorkspaceNotFound)
}

/// Marks a page private, with its subpages, or removes the mark. A page inside
/// a private one or a private workspace cannot be opened on its own.
pub fn set_page_private(conn: &mut Connection, id: i64, private: bool) -> Result<()> {
    vault::require_open(conn)?;
    let tx = conn.transaction()?;
    let (workspace_id, parent_id): (i64, Option<i64>) = tx
        .query_row(
            "SELECT workspace_id, parent_id FROM pages WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?
        .ok_or(Error::PageNotFound)?;
    if !private && place_is_private(&tx, workspace_id, parent_id)? {
        return Err(Error::PrivatePlace);
    }
    tx.execute(
        "UPDATE pages SET private = ?2 WHERE id = ?1",
        params![id, private],
    )?;
    if private {
        seal_subtree(&tx, id)?;
    } else {
        unseal(&tx, &openable(&tx, "id = ?1", id)?)?;
    }
    tx.commit()?;
    Ok(())
}

/// Makes a workspace private, with its pages, events and start screen, or
/// removes that. Pages marked private themselves stay so.
pub fn set_workspace_private(conn: &mut Connection, id: i64, private: bool) -> Result<()> {
    vault::require_open(conn)?;
    let tx = conn.transaction()?;
    if !workspace_exists(&tx, id)? {
        return Err(Error::WorkspaceNotFound);
    }
    if workspace_is_private(&tx, id)? == private {
        return Ok(());
    }
    tx.execute(
        "UPDATE workspaces
         SET private = ?2,
             home_layout = protect(?2, reveal(private, home_layout, 'workspace:' || id || ':home'),
                                   'workspace:' || id || ':home')
         WHERE id = ?1",
        params![id, private],
    )?;
    tx.execute(
        "UPDATE events
         SET title = protect(?2, reveal(sealed, title, 'event:' || id || ':title'),
                             'event:' || id || ':title'),
             notes = protect(?2, reveal(sealed, notes, 'event:' || id || ':notes'),
                             'event:' || id || ':notes'),
             sealed = ?2
         WHERE workspace_id = ?1",
        params![id, private],
    )?;
    if private {
        let ids = ids(
            &tx,
            "SELECT id FROM pages WHERE workspace_id = ?1 AND NOT sealed",
            id,
        )?;
        seal(&tx, &ids)?;
        // Events may have had text even when there are no pages.
        vault::mark_for_scrub(&tx)?;
    } else {
        let open = openable(&tx, "workspace_id = ?1 AND parent_id IS NULL", id)?;
        unseal(&tx, &open)?;
    }
    tx.commit()?;
    Ok(())
}

/// Called inside a move, once page `id` is at its new place: seals what moved
/// into a private place, and keeps private what left one.
pub(crate) fn after_move(conn: &Connection, id: i64) -> Result<()> {
    let (workspace_id, parent_id, sealed): (i64, Option<i64>, bool) = conn.query_row(
        "SELECT workspace_id, parent_id, sealed FROM pages WHERE id = ?1",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )?;
    match (sealed, place_is_private(conn, workspace_id, parent_id)?) {
        (true, false) => {
            conn.execute("UPDATE pages SET private = 1 WHERE id = ?1", [id])?;
        }
        (false, true) => seal_subtree(conn, id)?,
        _ => {}
    }
    Ok(())
}

fn ids(conn: &Connection, sql: &str, id: i64) -> Result<Vec<i64>> {
    Ok(conn
        .prepare(sql)?
        .query_map([id], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?)
}

/// The pages from the ones `roots` selects (by `id`, as ?1) down that nothing
/// makes private any more: it stops at pages with a mark of their own.
fn openable(conn: &Connection, roots: &str, id: i64) -> Result<Vec<i64>> {
    ids(
        conn,
        &format!(
            "WITH RECURSIVE open (id) AS (
                 SELECT id FROM pages WHERE {roots} AND NOT private
                 UNION
                 SELECT pages.id FROM pages JOIN open ON pages.parent_id = open.id
                 WHERE NOT pages.private
             )
             SELECT id FROM open"
        ),
        id,
    )
}

fn seal_subtree(conn: &Connection, id: i64) -> Result<()> {
    let ids = ids(
        conn,
        "WITH RECURSIVE subtree (id) AS (
             SELECT ?1
             UNION
             SELECT pages.id FROM pages JOIN subtree ON pages.parent_id = subtree.id
         )
         SELECT id FROM pages WHERE id IN (SELECT id FROM subtree) AND NOT sealed",
        id,
    )?;
    seal(conn, &ids)
}

fn seal(conn: &Connection, ids: &[i64]) -> Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    vault::require_open(conn)?;
    for &id in ids {
        set_sealed(conn, id, true)?;
    }
    links::hide_sealed_titles_everywhere(conn)?;
    vault::mark_for_scrub(conn)
}

fn unseal(conn: &Connection, ids: &[i64]) -> Result<()> {
    vault::require_open(conn)?;
    for &id in ids {
        set_sealed(conn, id, false)?;
    }
    // Links between pages that were private together must not keep the titles
    // of those that still are.
    links::hide_sealed_titles_everywhere(conn)
}

/// Encrypts or decrypts one page and its versions, and moves it between the
/// search index on disk and the one in memory.
fn set_sealed(conn: &Connection, id: i64, sealed: bool) -> Result<()> {
    conn.execute(
        "UPDATE pages
         SET title = protect(?2, reveal(sealed, title, 'page:' || id || ':title'),
                             'page:' || id || ':title'),
             content = protect(?2, reveal(sealed, content, 'page:' || id || ':content'),
                               'page:' || id || ':content'),
             sealed = ?2
         WHERE id = ?1",
        params![id, sealed],
    )?;
    conn.execute(
        "UPDATE page_versions
         SET title = protect(?2, reveal(sealed, title, 'page:' || page_id || ':version-title'),
                             'page:' || page_id || ':version-title'),
             content = protect(?2, reveal(sealed, content, 'page:' || page_id || ':version-content'),
                               'page:' || page_id || ':version-content'),
             sealed = ?2
         WHERE page_id = ?1",
        params![id, sealed],
    )?;
    index_from_content(conn, id)?;
    refresh_media(conn, id)
}

/// Puts a page's stored title and text in the search index it belongs to.
fn index_from_content(conn: &Connection, id: i64) -> Result<()> {
    let (title, content, sealed): (Option<String>, Option<String>, bool) = conn.query_row(
        "SELECT reveal(sealed, title, 'page:' || id || ':title'),
                reveal(sealed, content, 'page:' || id || ':content'), sealed
         FROM pages WHERE id = ?1",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )?;
    let blocks = match serde_json::from_str(&content.unwrap_or_default()) {
        Ok(Value::Array(blocks)) => blocks,
        _ => Vec::new(),
    };
    search::index_page(
        conn,
        id,
        sealed,
        &title.unwrap_or_default(),
        &plain_text(&blocks),
    )
}

/// Fills the in-memory search index with the private pages, on unlocking.
pub(crate) fn fill_private_index(conn: &Connection) -> Result<()> {
    let sealed: Vec<i64> = conn
        .prepare("SELECT id FROM pages WHERE sealed")?
        .query_map([], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    for id in sealed {
        index_from_content(conn, id)?;
    }
    Ok(())
}

/// Lists again the media files a sealed page and its versions use (see
/// `page_media`); an open page needs no list.
pub(crate) fn refresh_media(conn: &Connection, id: i64) -> Result<()> {
    let texts: Vec<Option<String>> = conn
        .prepare_cached(
            "SELECT reveal(sealed, content, 'page:' || id || ':content')
             FROM pages WHERE id = ?1 AND sealed
             UNION ALL
             SELECT reveal(sealed, content, 'page:' || page_id || ':version-content')
             FROM page_versions WHERE page_id = ?1 AND sealed",
        )?
        .query_map([id], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    let names: BTreeSet<String> = texts
        .iter()
        .flatten()
        .flat_map(|text| media::names_in(text))
        .collect();
    conn.execute("DELETE FROM page_media WHERE page_id = ?1", [id])?;
    let mut insert =
        conn.prepare_cached("INSERT INTO page_media (page_id, name) VALUES (?1, ?2)")?;
    for name in names {
        insert.execute(params![id, name])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::events::{self, EventFields};
    use crate::db::pages::{self, create_page, get_page, list_pages, save_page};
    use crate::db::vault::Vault;
    use crate::db::versions::{self, Keep};
    use crate::db::{home, open_in_memory, trash, workspaces};

    fn doc(text: &str) -> String {
        format!(
            r#"[{{"type":"paragraph","content":[{{"type":"text","text":"{text}","styles":{{}}}}]}}]"#
        )
    }

    fn open_vault() -> (Connection, Vault) {
        let conn = open_in_memory().unwrap();
        let vault = vault::attach(&conn).unwrap();
        vault::setup(&conn, &vault, "correct horse").unwrap();
        (conn, vault)
    }

    fn page_with(conn: &mut Connection, parent: Option<i64>, title: &str, text: &str) -> i64 {
        let id = create_page(conn, 1, parent, title).unwrap().id;
        save_page(conn, id, title, &doc(text), text).unwrap();
        id
    }

    fn sealed(conn: &Connection, id: i64) -> bool {
        is_sealed(conn, id).unwrap()
    }

    /// Everything stored about pages and events, as text.
    fn dump(conn: &Connection) -> String {
        let mut out = String::new();
        for sql in [
            "SELECT title || content FROM pages",
            "SELECT title || content FROM page_versions",
            "SELECT title || body FROM main.pages_fts",
            "SELECT title || notes FROM events",
            "SELECT COALESCE(home_layout, '') FROM workspaces",
        ] {
            let mut stmt = conn.prepare(sql).unwrap();
            for text in stmt.query_map([], |row| row.get::<_, String>(0)).unwrap() {
                out.push_str(&text.unwrap());
            }
        }
        out
    }

    #[test]
    fn a_private_page_and_its_subpages_are_encrypted_and_come_back() {
        let (mut conn, vault) = open_vault();
        let page = page_with(&mut conn, None, "Diario", "primeira versao");
        pages::save_page_as(
            &mut conn,
            page,
            "Diario",
            &doc("segredo"),
            "segredo",
            Keep::Always,
        )
        .unwrap();
        let child = page_with(&mut conn, Some(page), "Terapia", "sessao");
        let before = get_page(&conn, page).unwrap();

        set_page_private(&mut conn, page, true).unwrap();
        let stored = dump(&conn);
        for word in ["Diario", "primeira", "segredo", "Terapia", "sessao"] {
            assert!(!stored.contains(word), "{word} is still readable");
        }
        // Unlocked, everything works as before.
        let open = get_page(&conn, page).unwrap();
        assert!(open.private && !open.locked);
        assert_eq!(
            (&open.title, &open.content),
            (&before.title, &before.content)
        );
        assert_eq!(
            search::search_pages(&conn, 1, "segredo").unwrap()[0].id,
            page
        );
        assert_eq!(
            versions::list_versions(&conn, page).unwrap()[0].title,
            "Diario"
        );

        vault::lock(&conn, &vault).unwrap();
        let locked = get_page(&conn, page).unwrap();
        assert!(locked.locked);
        assert_eq!((locked.title.as_str(), locked.content.as_str()), ("", "[]"));
        assert!(
            search::search_pages(&conn, 1, "segredo")
                .unwrap()
                .is_empty()
        );
        assert!(matches!(
            save_page(&mut conn, page, "x", "[]", ""),
            Err(Error::Locked)
        ));
        assert!(matches!(
            pages::rename_page(&mut conn, page, "x"),
            Err(Error::Locked)
        ));
        assert!(matches!(
            create_page(&mut conn, 1, Some(page), "x"),
            Err(Error::Locked)
        ));
        assert!(matches!(
            set_page_private(&mut conn, page, false),
            Err(Error::Locked)
        ));

        vault::unlock(&conn, &vault, "correct horse").unwrap();
        assert_eq!(
            search::search_pages(&conn, 1, "sessao").unwrap()[0].id,
            child
        );
        // A subpage cannot be opened alone.
        assert!(matches!(
            set_page_private(&mut conn, child, false),
            Err(Error::PrivatePlace)
        ));
        set_page_private(&mut conn, page, false).unwrap();
        assert!(!sealed(&conn, page) && !sealed(&conn, child));
        assert_eq!(get_page(&conn, page).unwrap().content, before.content);
        vault::lock(&conn, &vault).unwrap();
        assert_eq!(
            search::search_pages(&conn, 1, "segredo").unwrap()[0].id,
            page
        );
    }

    #[test]
    fn edits_of_a_private_page_stay_encrypted() {
        let (mut conn, _vault) = open_vault();
        let page = page_with(&mut conn, None, "A", "um");
        set_page_private(&mut conn, page, true).unwrap();
        pages::save_page_as(&mut conn, page, "Novo", &doc("dois"), "dois", Keep::Always).unwrap();
        pages::rename_page(&mut conn, page, "Renomeada").unwrap();
        let child = page_with(&mut conn, Some(page), "Filha", "tres");
        let stored = dump(&conn);
        for word in ["Novo", "dois", "Renomeada", "Filha", "tres"] {
            assert!(!stored.contains(word), "{word} is readable");
        }
        assert!(sealed(&conn, child));
        assert_eq!(get_page(&conn, page).unwrap().title, "Renomeada");
        assert_eq!(
            search::search_pages(&conn, 1, "Renomeada").unwrap().len(),
            1
        );

        let version = versions::list_versions(&conn, page).unwrap()[0].id;
        assert_eq!(
            versions::get_version(&conn, version).unwrap().content,
            doc("um")
        );
        versions::restore_version(&mut conn, version).unwrap();
        assert_eq!(get_page(&conn, page).unwrap().content, doc("um"));
        assert!(sealed(&conn, page));
    }

    #[test]
    fn moving_seals_on_the_way_in_and_never_opens_on_the_way_out() {
        let (mut conn, vault) = open_vault();
        let private = page_with(&mut conn, None, "Privada", "x");
        let page = page_with(&mut conn, None, "Pagina", "y");
        let child = page_with(&mut conn, Some(page), "Filha", "z");
        set_page_private(&mut conn, private, true).unwrap();

        pages::move_page(&mut conn, page, Some(private), 1.0).unwrap();
        assert!(sealed(&conn, page) && sealed(&conn, child));
        assert!(!dump(&conn).contains("Filha"));

        // Out again, even while locked: it stays private, on its own.
        vault::lock(&conn, &vault).unwrap();
        pages::move_page(&mut conn, page, None, 1.0).unwrap();
        assert!(sealed(&conn, page) && sealed(&conn, child));
        vault::unlock(&conn, &vault, "correct horse").unwrap();
        set_page_private(&mut conn, page, false).unwrap();
        assert!(!sealed(&conn, page) && !sealed(&conn, child));

        // Into a private place while locked: refused, nothing moves.
        vault::lock(&conn, &vault).unwrap();
        assert!(matches!(
            pages::move_page_to(&mut conn, page, 1, Some(private)),
            Err(Error::Locked)
        ));
        assert_eq!(get_page(&conn, page).unwrap().parent_id, None);
    }

    #[test]
    fn a_page_restored_out_of_a_private_one_stays_private() {
        let (mut conn, _vault) = open_vault();
        let parent = page_with(&mut conn, None, "Mae", "x");
        let child = page_with(&mut conn, Some(parent), "Filha", "y");
        set_page_private(&mut conn, parent, true).unwrap();
        trash::trash_page(&mut conn, child).unwrap();
        trash::trash_page(&mut conn, parent).unwrap();
        let entries = trash::list_trash(&conn, 1).unwrap();
        assert!(entries.iter().any(|e| e.title == "Filha" && e.private));

        trash::restore_page(&mut conn, child).unwrap();
        assert_eq!(get_page(&conn, child).unwrap().parent_id, None);
        trash::empty_trash(&mut conn, 1).unwrap();
        assert!(sealed(&conn, child));
        set_page_private(&mut conn, child, false).unwrap();
        assert_eq!(get_page(&conn, child).unwrap().title, "Filha");
    }

    #[test]
    fn a_private_workspace_hides_pages_events_and_start_screen() {
        let (mut conn, vault) = open_vault();
        let marked = page_with(&mut conn, None, "Marcada", "a");
        let plain = page_with(&mut conn, None, "Comum", "b");
        set_page_private(&mut conn, marked, true).unwrap();
        let fields = |title: &str| EventFields {
            title: title.into(),
            start_date: "2026-12-28".into(),
            notes: "exames".into(),
            ..Default::default()
        };
        let event = events::create_event(&conn, 1, &fields("Consulta")).unwrap();
        home::set_home_layout(&conn, 1, Some(r#"{"note":"lembrete"}"#)).unwrap();

        set_workspace_private(&mut conn, 1, true).unwrap();
        let later = events::create_event(&conn, 1, &fields("Retorno")).unwrap();
        let stored = dump(&conn);
        for word in ["Comum", "Consulta", "Retorno", "exames", "lembrete"] {
            assert!(!stored.contains(word), "{word} is readable");
        }
        assert_eq!(events::get_event(&conn, later.id).unwrap().title, "Retorno");
        assert!(workspaces::list_workspaces(&conn).unwrap()[0].private);

        vault::lock(&conn, &vault).unwrap();
        let events = events::list_events(&conn, 1, "2026-12-28", "2026-12-28").unwrap();
        assert!(
            events
                .iter()
                .all(|e| e.locked && e.title.is_empty() && e.notes.is_empty())
        );
        assert_eq!(home::get_home_layout(&conn, 1).unwrap(), None);
        assert!(matches!(
            home::set_home_layout(&conn, 1, Some("{}")),
            Err(Error::Locked)
        ));
        assert!(matches!(
            events::update_event(&mut conn, event.id, &fields("x"), None),
            Err(Error::Locked)
        ));
        assert!(list_pages(&conn, 1).unwrap().iter().all(|p| p.locked));

        vault::unlock(&conn, &vault, "correct horse").unwrap();
        set_workspace_private(&mut conn, 1, false).unwrap();
        assert!(sealed(&conn, marked), "marked on its own");
        assert!(!sealed(&conn, plain));
        assert_eq!(events::get_event(&conn, event.id).unwrap().notes, "exames");
        assert_eq!(
            home::get_home_layout(&conn, 1).unwrap().as_deref(),
            Some(r#"{"note":"lembrete"}"#)
        );
    }

    #[test]
    fn links_from_open_pages_do_not_keep_a_private_title() {
        let (mut conn, _vault) = open_vault();
        let target = page_with(&mut conn, None, "Demissao", "x");
        let source = page_with(&mut conn, None, "Notas", "y");
        let link = format!(
            r#"[{{"type":"paragraph","content":[{{"type":"pageLink","props":{{"pageId":{target},"title":"Demissao"}}}}]}}]"#
        );
        for _ in 0..2 {
            pages::save_page_as(&mut conn, source, "Notas", &link, "Demissao", Keep::Always)
                .unwrap();
            pages::save_page_as(&mut conn, source, "Notas", "[]", "", Keep::Always).unwrap();
        }
        pages::save_page_as(&mut conn, source, "Notas", &link, "Demissao", Keep::Always).unwrap();

        set_page_private(&mut conn, target, true).unwrap();
        assert!(!dump(&conn).contains("Demissao"));
        // Nor does a later save bring it back.
        save_page(&mut conn, source, "Notas", &link, "Demissao").unwrap();
        assert!(!dump(&conn).contains("Demissao"));
        let backlinks = links::backlinks(&conn, target).unwrap();
        assert_eq!(backlinks[0].id, source);
    }

    #[test]
    fn the_file_keeps_no_readable_trace() {
        let dir = std::env::temp_dir().join(format!("perai-anota-scrub-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("notes.db");
        let mut conn = crate::db::open(&path).unwrap();
        let vault = vault::attach(&conn).unwrap();
        let page = page_with(&mut conn, None, "Senhas", "xilofonecarmesim");
        // Erased by the user before the page became private: also gone after.
        page_with(&mut conn, None, "Outra", "berinjelaturquesa");
        save_page(&mut conn, page + 1, "Outra", "[]", "").unwrap();
        vault::setup(&conn, &vault, "correct horse").unwrap();
        set_page_private(&mut conn, page, true).unwrap();
        vault::scrub(&conn).unwrap();

        for file in ["notes.db", "notes.db-wal"] {
            let bytes = std::fs::read(dir.join(file)).unwrap_or_default();
            for word in ["xilofonecarmesim", "berinjelaturquesa", "Senhas", "senhas"] {
                assert!(
                    !bytes.windows(word.len()).any(|w| w == word.as_bytes()),
                    "{word} is in {file}"
                );
            }
        }
        assert_eq!(
            search::search_pages(&conn, 1, "xilofone").unwrap()[0].id,
            page
        );
        drop(conn);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
