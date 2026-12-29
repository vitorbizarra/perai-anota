use super::events::MAX_REMINDER_MINUTES;
use std::fmt;

/// Errors returned by the database layer. The `Display` text is stable and
/// is matched by the frontend to show a translated message.
#[derive(Debug)]
pub enum Error {
    PageNotFound,
    VersionNotFound,
    ParentNotFound,
    WorkspaceNotFound,
    LastWorkspace,
    NotInTrash,
    /// The page is in a workspace that is in the trash.
    WorkspaceInTrash,
    InvalidMove,
    InvalidContent,
    InvalidIcon,
    InvalidCover,
    InvalidColor,
    InvalidTheme,
    InvalidRecurrence,
    InvalidLabel,
    LabelExists,
    LabelNotFound,
    TemplateNotFound,
    /// Templates are not encrypted, so a private page cannot become one.
    PrivateTemplate,
    EventNotFound,
    InvalidEventDate,
    InvalidReminder,
    UnsupportedSchemaVersion(i64),
    MigrationIntegrity(i64),
    BackupTargetIsDatabase,
    InvalidPath,
    /// The vault is locked: private text cannot be read or written.
    Locked,
    NoVault,
    VaultExists,
    WrongPassword,
    WeakPassword,
    /// The page is private because of a page above it or its workspace.
    PrivatePlace,
    /// Windows Hello is off for the vault, or did not open it.
    HelloUnavailable,
    /// Encrypted text that was changed, moved or cut.
    Undecryptable,
    Io(std::io::Error),
    Sqlite(rusqlite::Error),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::PageNotFound => write!(f, "page not found"),
            Error::VersionNotFound => write!(f, "version not found"),
            Error::ParentNotFound => write!(f, "parent page not found"),
            Error::WorkspaceNotFound => write!(f, "workspace not found"),
            Error::LastWorkspace => write!(f, "cannot delete the last workspace"),
            Error::NotInTrash => write!(f, "page is not in the trash"),
            Error::WorkspaceInTrash => write!(f, "workspace is in the trash"),
            Error::InvalidMove => {
                write!(
                    f,
                    "invalid move: a page cannot be moved into itself or a descendant"
                )
            }
            Error::InvalidContent => write!(f, "invalid content: expected a JSON document"),
            Error::InvalidIcon => {
                write!(f, "invalid icon: expected a single emoji or a stored image")
            }
            Error::InvalidCover => write!(f, "invalid cover: expected a stored image or a preset"),
            Error::InvalidColor => write!(f, "invalid color"),
            Error::InvalidTheme => write!(f, "invalid theme"),
            Error::InvalidRecurrence => write!(f, "invalid recurrence"),
            Error::InvalidLabel => {
                write!(f, "invalid label: expected a name of 1 to 40 characters")
            }
            Error::LabelExists => write!(f, "label already exists"),
            Error::LabelNotFound => write!(f, "label not found"),
            Error::TemplateNotFound => write!(f, "template not found"),
            Error::PrivateTemplate => write!(f, "private page: cannot become a template"),
            Error::EventNotFound => write!(f, "event not found"),
            Error::InvalidEventDate => write!(f, "invalid event date or time"),
            Error::InvalidReminder => write!(
                f,
                "invalid reminder: expected 0 to {MAX_REMINDER_MINUTES} minutes before the start"
            ),
            Error::UnsupportedSchemaVersion(v) => {
                write!(
                    f,
                    "unsupported database version {v}: created by a newer app version"
                )
            }
            Error::MigrationIntegrity(v) => {
                write!(f, "database error: migration {v} left broken references")
            }
            Error::BackupTargetIsDatabase => {
                write!(
                    f,
                    "invalid backup target: cannot overwrite the open database"
                )
            }
            Error::InvalidPath => write!(f, "invalid path: not valid Unicode"),
            Error::Locked => write!(f, "vault locked"),
            Error::NoVault => write!(f, "vault not set up"),
            Error::VaultExists => write!(f, "vault already set up"),
            Error::WrongPassword => write!(f, "wrong password"),
            Error::WeakPassword => write!(f, "password too short"),
            Error::PrivatePlace => {
                write!(
                    f,
                    "private place: the page is inside a private page or workspace"
                )
            }
            Error::HelloUnavailable => write!(f, "windows hello unavailable"),
            Error::Undecryptable => write!(f, "cannot decrypt: the private text is damaged"),
            Error::Io(e) => write!(f, "file error: {e}"),
            Error::Sqlite(e) => write!(f, "database error: {e}"),
        }
    }
}

impl std::error::Error for Error {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Error::Sqlite(e) => Some(e),
            Error::Io(e) => Some(e),
            _ => None,
        }
    }
}

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        // What `protect` fails with (see `db::vault`) comes back as text.
        if let rusqlite::Error::SqliteFailure(_, Some(message)) = &e
            && message.contains(super::vault::LOCKED_MESSAGE)
        {
            return Error::Locked;
        }
        if let rusqlite::Error::SqliteFailure(_, Some(message)) = &e
            && message.contains("cannot decrypt")
        {
            return Error::Undecryptable;
        }
        Error::Sqlite(e)
    }
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::Io(e)
    }
}

pub type Result<T> = std::result::Result<T, Error>;
