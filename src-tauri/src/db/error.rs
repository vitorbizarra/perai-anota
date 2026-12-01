use std::fmt;

/// Errors returned by the database layer. The `Display` text is stable and
/// is matched by the frontend to show a translated message.
#[derive(Debug)]
pub enum Error {
    PageNotFound,
    ParentNotFound,
    InvalidMove,
    InvalidContent,
    UnsupportedSchemaVersion(i64),
    Sqlite(rusqlite::Error),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::PageNotFound => write!(f, "page not found"),
            Error::ParentNotFound => write!(f, "parent page not found"),
            Error::InvalidMove => {
                write!(
                    f,
                    "invalid move: a page cannot be moved into itself or a descendant"
                )
            }
            Error::InvalidContent => write!(f, "invalid content: expected a JSON document"),
            Error::UnsupportedSchemaVersion(v) => {
                write!(
                    f,
                    "unsupported database version {v}: created by a newer app version"
                )
            }
            Error::Sqlite(e) => write!(f, "database error: {e}"),
        }
    }
}

impl std::error::Error for Error {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Error::Sqlite(e) => Some(e),
            _ => None,
        }
    }
}

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        Error::Sqlite(e)
    }
}

pub type Result<T> = std::result::Result<T, Error>;
