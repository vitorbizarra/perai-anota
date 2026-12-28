-- Private pages and workspaces, encrypted with one key: the vault's (see
-- `db::vault`). The key is random and never stored in the open: `wrapped_key`
-- is the key encrypted with one derived from the password, `hello_key` the
-- same for Windows Hello.
CREATE TABLE vault (
    id              INTEGER PRIMARY KEY CHECK (id = 1),
    salt            BLOB    NOT NULL,
    -- Argon2id's cost when the password was set.
    memory_kib      INTEGER NOT NULL,
    passes          INTEGER NOT NULL,
    wrapped_key     BLOB    NOT NULL,
    hello_salt      BLOB,
    hello_key       BLOB,
    -- Minutes without use before it locks; 0 to lock only when the app closes.
    lock_minutes    INTEGER NOT NULL DEFAULT 10,
    -- 1 while text that became private may still be in the file's free space.
    scrub_pending   INTEGER NOT NULL DEFAULT 0
);

-- `private` is the user's mark, on a page or a workspace; it covers every page
-- inside. `sealed` says the row's text is encrypted: a page is sealed when it,
-- a page above it or its workspace is private (see `db::privacy`).
ALTER TABLE workspaces ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pages ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pages ADD COLUMN sealed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE page_versions ADD COLUMN sealed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN sealed INTEGER NOT NULL DEFAULT 0;

-- The media files sealed pages and their versions use. Their encrypted content
-- does not tell, and files no page uses are deleted.
CREATE TABLE page_media (
    page_id INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
    name    TEXT    NOT NULL,
    PRIMARY KEY (page_id, name)
) WITHOUT ROWID;
