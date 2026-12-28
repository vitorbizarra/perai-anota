//! Windows Hello (face, fingerprint or PIN) as another way to open the vault.
//! Windows keeps a key pair only Hello can use; signing the same bytes always
//! gives the same signature, from which the key that opens the vault is
//! derived (see `db::vault`). Nothing that opens it is stored.

/// What Windows calls the key, apart in development builds.
#[cfg(windows)]
const KEY_NAME: &str = if cfg!(debug_assertions) {
    "perai-anota-vault-dev"
} else {
    "perai-anota-vault"
};

const UNAVAILABLE: &str = "windows hello unavailable";

#[cfg(windows)]
mod imp {
    use std::time::Duration;

    use windows::Security::Credentials::{
        KeyCredential, KeyCredentialCreationOption, KeyCredentialManager, KeyCredentialStatus,
    };
    use windows::Security::Cryptography::CryptographicBuffer;
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, SetForegroundWindow};
    use windows::core::{Array, HSTRING, w};

    use super::{KEY_NAME, UNAVAILABLE};

    pub fn is_available() -> bool {
        KeyCredentialManager::IsSupportedAsync()
            .and_then(|asked| asked.join())
            .unwrap_or(false)
    }

    /// Windows shows the prompt behind the app when a desktop app asks for it.
    fn bring_prompt_forward() {
        std::thread::spawn(|| {
            for _ in 0..30 {
                std::thread::sleep(Duration::from_millis(100));
                // SAFETY: plain window calls; a window gone meanwhile is only an error.
                unsafe {
                    if let Ok(prompt) = FindWindowW(w!("Credential Dialog Xaml Host"), None) {
                        let _ = SetForegroundWindow(prompt);
                        return;
                    }
                }
            }
        });
    }

    fn check(status: KeyCredentialStatus) -> Result<(), String> {
        match status {
            KeyCredentialStatus::Success => Ok(()),
            KeyCredentialStatus::UserCanceled | KeyCredentialStatus::UserPrefersPassword => {
                Err("windows hello canceled".into())
            }
            _ => Err(UNAVAILABLE.into()),
        }
    }

    fn sign_with(
        key: &KeyCredential,
        challenge: &[u8],
    ) -> windows::core::Result<(KeyCredentialStatus, Vec<u8>)> {
        let challenge = CryptographicBuffer::CreateFromByteArray(challenge)?;
        bring_prompt_forward();
        let answer = key.RequestSignAsync(&challenge)?.join()?;
        let status = answer.Status()?;
        if status != KeyCredentialStatus::Success {
            return Ok((status, Vec::new()));
        }
        let mut signature = Array::new();
        CryptographicBuffer::CopyToByteArray(&answer.Result()?, &mut signature)?;
        Ok((status, signature.to_vec()))
    }

    /// Signs `challenge` with the vault's key, made anew when `create`.
    pub fn sign(challenge: &[u8], create: bool) -> Result<Vec<u8>, String> {
        let failed = |e: windows::core::Error| format!("{UNAVAILABLE}: {e}");
        let name = HSTRING::from(KEY_NAME);
        let found = if create {
            bring_prompt_forward();
            KeyCredentialManager::RequestCreateAsync(
                &name,
                KeyCredentialCreationOption::ReplaceExisting,
            )
        } else {
            KeyCredentialManager::OpenAsync(&name)
        }
        .and_then(|asked| asked.join())
        .map_err(failed)?;
        check(found.Status().map_err(failed)?)?;
        let key = found.Credential().map_err(failed)?;
        let (status, signature) = sign_with(&key, challenge).map_err(failed)?;
        check(status)?;
        Ok(signature)
    }

    pub fn forget() {
        let _ = KeyCredentialManager::DeleteAsync(&HSTRING::from(KEY_NAME))
            .and_then(|asked| asked.join());
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn is_available() -> bool {
        false
    }

    pub fn sign(_challenge: &[u8], _create: bool) -> Result<Vec<u8>, String> {
        Err(super::UNAVAILABLE.into())
    }

    pub fn forget() {}
}

pub use imp::{forget, is_available, sign};
