use futures_util::StreamExt;
use sha2::{Digest, Sha512};
use std::path::PathBuf;
use tokio::io::AsyncWriteExt;

/// Downloads a file from an HTTPS allowlisted URL and verifies its SHA-512 checksum.
#[tauri::command]
pub async fn download_verified_file(
    url: String,
    target_path: String,
    expected_sha512: Option<String>,
) -> Result<String, String> {
    let parsed = reqwest::Url::parse(&url).map_err(|e| format!("Invalid URL: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("Only HTTPS downloads are permitted.".to_string());
    }

    let host = parsed.host_str().unwrap_or_default();
    let allowed = host == "cdn.modrinth.com"
        || host == "piston-data.mojang.com"
        || host == "libraries.minecraft.net"
        || host == "resources.download.minecraft.net"
        || host == "maven.fabricmc.net"
        || host == "maven.quiltmc.org"
        || host == "maven.neoforged.net";
    if !allowed {
        return Err(format!("Download host '{host}' is not on the NOVA allowlist."));
    }

    let dest = PathBuf::from(&target_path);
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed to create destination directory: {e}"))?;
    }

    let resp = reqwest::get(&url)
        .await
        .map_err(|e| format!("Download request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Download failed with HTTP {}", resp.status()));
    }

    let mut file = tokio::fs::File::create(&dest)
        .await
        .map_err(|e| format!("Failed to create file: {e}"))?;
    let mut hasher = Sha512::new();
    let mut stream = resp.bytes_stream();

    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| format!("Stream error during download: {e}"))?;
        hasher.update(&bytes);
        file.write_all(&bytes)
            .await
            .map_err(|e| format!("Write error: {e}"))?;
    }
    file.flush().await.map_err(|e| format!("Flush error: {e}"))?;

    let computed = hex::encode(hasher.finalize());
    if let Some(expected) = expected_sha512 {
        if !computed.eq_ignore_ascii_case(expected.trim()) {
            let _ = tokio::fs::remove_file(&dest).await;
            return Err("SHA-512 checksum mismatch; file removed for safety.".to_string());
        }
    }

    Ok(computed)
}
