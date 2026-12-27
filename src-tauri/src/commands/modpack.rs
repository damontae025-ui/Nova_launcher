use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;

/// Validates that an exported modpack filename is strictly a single safe segment
/// ending in `.mrpack` or `.zip` with no directory traversal.
fn validate_modpack_file_name(file_name: &str) -> Result<String, String> {
    let trimmed = file_name.trim();
    if trimmed.is_empty() || trimmed.len() > 160 {
        return Err("Invalid modpack filename length.".to_string());
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains('\0') || trimmed.contains("..") {
        return Err("Unsafe modpack filename blocked.".to_string());
    }
    let lower = trimmed.to_lowercase();
    if !lower.ends_with(".mrpack") && !lower.ends_with(".zip") {
        return Err("Modpack archive must end with .mrpack or .zip.".to_string());
    }
    Ok(trimmed.to_string())
}

fn resolve_exports_dir() -> Result<PathBuf, String> {
    let base = dirs::download_dir()
        .or_else(dirs::document_dir)
        .ok_or_else(|| "Could not locate a user Downloads or Documents directory.".to_string())?;
    let dir = base.join("NOVA-Modpacks");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed creating export directory: {e}"))?;
    Ok(dir)
}

#[tauri::command]
pub fn export_modpack_archive(file_name: String, archive_bytes: Vec<u8>) -> Result<String, String> {
    let safe_name = validate_modpack_file_name(&file_name)?;
    if archive_bytes.len() < 22 || archive_bytes[0] != 0x50 || archive_bytes[1] != 0x4b {
        return Err("Archive payload is not a valid ZIP/MRPACK file.".to_string());
    }
    if archive_bytes.len() > 50 * 1024 * 1024 {
        return Err("Modpack archive exceeds the 50 MB limit.".to_string());
    }

    let exports_dir = resolve_exports_dir()?;
    let target_path = exports_dir.join(&safe_name);

    // Ensure the target stays directly inside exports_dir.
    if target_path.parent() != Some(exports_dir.as_path()) {
        return Err("Resolved export path escaped target directory.".to_string());
    }

    let mut hasher = Sha256::new();
    hasher.update(&archive_bytes);
    let _digest = format!("{:x}", hasher.finalize());

    fs::write(&target_path, &archive_bytes)
        .map_err(|e| format!("Failed writing modpack archive: {e}"))?;

    Ok(target_path.to_string_lossy().to_string())
}
