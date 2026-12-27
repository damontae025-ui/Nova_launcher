use crate::models::ResourcePackVerificationReport;
use sha2::{Digest, Sha512};
use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io::{BufReader, Read};
use std::path::{Component, Path, PathBuf};
use zip::ZipArchive;

const MAX_ARCHIVE_BYTES: u64 = 512 * 1024 * 1024; // 512 MB cap
const MAX_ENTRY_COUNT: usize = 50_000;
const MAX_TOTAL_UNCOMPRESSED_BYTES: u64 = 2 * 1024 * 1024 * 1024; // 2 GB zip-bomb guard
const MAX_MCMETA_BYTES: u64 = 256 * 1024; // 256 KB cap for pack.mcmeta

fn expected_pack_format_for_version(mc_version: &str) -> Option<i64> {
    let trimmed = mc_version.trim();
    let rest = trimmed.strip_prefix("1.")?;
    let mut parts = rest.split('.');
    let minor: u32 = parts.next()?.parse().ok()?;
    let patch: u32 = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);

    match minor {
        21 if patch >= 5 => Some(55),
        21 if patch == 4 => Some(46),
        21 if patch >= 2 => Some(42),
        21 => Some(34),
        20 if patch >= 5 => Some(32),
        20 if patch >= 3 => Some(22),
        20 if patch == 2 => Some(18),
        20 => Some(15),
        19 if patch >= 4 => Some(13),
        19 if patch == 3 => Some(12),
        19 => Some(9),
        18 => Some(8),
        17 => Some(7),
        16 if patch >= 2 => Some(6),
        16 | 15 => Some(5),
        14 | 13 => Some(4),
        12 | 11 => Some(3),
        10 | 9 => Some(2),
        8 | 7 | 6 => Some(1),
        _ => None,
    }
}

fn is_safe_archive_path(raw: &str) -> bool {
    if raw.is_empty() || raw.contains('\0') {
        return false;
    }
    if raw.starts_with('/') || raw.starts_with('\\') {
        return false;
    }
    let normalized = raw.replace('\\', "/");
    if normalized.len() >= 2 && normalized.as_bytes()[1] == b':' {
        return false;
    }
    for comp in Path::new(&normalized).components() {
        if matches!(
            comp,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        ) {
            return false;
        }
    }
    true
}

fn compute_sha512_hex(path: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open archive: {e}"))?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha512::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Failed while hashing archive: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn extract_description(value: Option<&serde_json::Value>) -> Option<String> {
    match value {
        Some(serde_json::Value::String(s)) => Some(s.chars().take(240).collect()),
        Some(serde_json::Value::Object(map)) => map
            .get("text")
            .and_then(|v| v.as_str())
            .map(|s| s.chars().take(240).collect()),
        _ => None,
    }
}

fn verify_pack_internal(
    archive_path: &Path,
    expected_mc_version: &str,
    expected_sha512: Option<&str>,
) -> Result<ResourcePackVerificationReport, String> {
    if !archive_path.is_file() {
        return Err("Resource pack path does not point to a regular file.".to_string());
    }

    let file_name = archive_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown.zip")
        .to_string();

    let metadata =
        fs::metadata(archive_path).map_err(|e| format!("Cannot read file metadata: {e}"))?;
    let file_size_bytes = metadata.len();

    if file_size_bytes > MAX_ARCHIVE_BYTES {
        return Err(format!(
            "Archive exceeds maximum allowed size ({} MB).",
            MAX_ARCHIVE_BYTES / (1024 * 1024)
        ));
    }

    let sha512 = compute_sha512_hex(archive_path)?;
    let sha512_matches_expected = expected_sha512
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|expected| sha512.eq_ignore_ascii_case(expected));

    let mut issues: Vec<String> = Vec::new();
    let mut unsafe_paths: Vec<String> = Vec::new();
    let mut namespaces: BTreeSet<String> = BTreeSet::new();

    if sha512_matches_expected == Some(false) {
        issues.push("SHA-512 checksum does not match expected hash.".to_string());
    }

    let mut header = [0u8; 4];
    let valid_zip_header = File::open(archive_path)
        .and_then(|mut f| f.read_exact(&mut header))
        .map(|_| header[0] == 0x50 && header[1] == 0x4B && (header[2] == 0x03 || header[2] == 0x05))
        .unwrap_or(false);

    if !valid_zip_header {
        issues.push("File does not have a valid ZIP magic header.".to_string());
        return Ok(ResourcePackVerificationReport {
            file_name,
            file_size_bytes,
            sha512,
            sha512_matches_expected,
            valid_zip_header: false,
            has_pack_mcmeta: false,
            has_pack_icon: false,
            has_assets_folder: false,
            pack_format: None,
            expected_pack_format: expected_pack_format_for_version(expected_mc_version),
            pack_description: None,
            compatibility: "unknown".to_string(),
            compatibility_note: "Invalid archive header.".to_string(),
            entry_count: 0,
            namespaces: Vec::new(),
            unsafe_paths,
            issues,
            verified: false,
        });
    }

    let zip_file = File::open(archive_path).map_err(|e| format!("Unable to open ZIP: {e}"))?;
    let mut archive =
        ZipArchive::new(BufReader::new(zip_file)).map_err(|e| format!("Corrupt ZIP archive: {e}"))?;

    let entry_count = archive.len();
    if entry_count > MAX_ENTRY_COUNT {
        issues.push(format!(
            "Archive contains {entry_count} entries (limit is {MAX_ENTRY_COUNT})."
        ));
    }

    let mut has_pack_mcmeta = false;
    let mut has_pack_icon = false;
    let mut has_assets_folder = false;
    let mut total_uncompressed: u64 = 0;
    let mut pack_format: Option<i64> = None;
    let mut pack_description: Option<String> = None;

    for idx in 0..entry_count.min(MAX_ENTRY_COUNT) {
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("Failed reading ZIP entry {idx}: {e}"))?;
        let name = entry.name().to_string();

        if !is_safe_archive_path(&name) {
            if unsafe_paths.len() < 10 {
                unsafe_paths.push(name.clone());
            }
        }

        total_uncompressed = total_uncompressed.saturating_add(entry.size());
        if total_uncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES {
            issues.push("Archive exceeds safe uncompressed size cap (zip-bomb protection).".to_string());
            break;
        }

        let normalized = name.replace('\\', "/");
        if normalized == "pack.mcmeta" {
            has_pack_mcmeta = true;
            if entry.size() > MAX_MCMETA_BYTES {
                issues.push("pack.mcmeta exceeds safe 256 KB limit.".to_string());
            } else {
                let mut raw_text = String::new();
                if entry
                    .take(MAX_MCMETA_BYTES)
                    .read_to_string(&mut raw_text)
                    .is_ok()
                {
                    let cleaned = raw_text.trim_start_matches('\u{feff}');
                    match serde_json::from_str::<serde_json::Value>(cleaned) {
                        Ok(json) => {
                            pack_format = json["pack"]["pack_format"].as_i64();
                            pack_description = extract_description(json["pack"].get("description"));
                            if pack_format.is_none() {
                                issues.push("pack.mcmeta is missing numeric pack.pack_format.".to_string());
                            }
                        }
                        Err(_) => {
                            issues.push("pack.mcmeta is not valid JSON.".to_string());
                        }
                    }
                }
            }
        } else if normalized == "pack.png" {
            has_pack_icon = true;
        } else if normalized.starts_with("assets/") {
            has_assets_folder = true;
            let parts: Vec<&str> = normalized.split('/').collect();
            if parts.len() >= 2 && !parts[1].is_empty() && namespaces.len() < 12 {
                namespaces.insert(parts[1].to_string());
            }
        }
    }

    if !unsafe_paths.is_empty() {
        issues.push(format!(
            "Detected {} unsafe archive path(s) attempting directory traversal.",
            unsafe_paths.len()
        ));
    }
    if !has_pack_mcmeta {
        issues.push("Missing root pack.mcmeta manifest.".to_string());
    }
    if !has_assets_folder {
        issues.push("Missing root assets/ directory.".to_string());
    }

    let expected_pack_format = expected_pack_format_for_version(expected_mc_version);
    let (compatibility, compatibility_note) = match (pack_format, expected_pack_format) {
        (Some(actual), Some(expected)) if actual == expected => (
            "compatible".to_string(),
            format!("Exact match for Minecraft {expected_mc_version} (pack_format {expected})."),
        ),
        (Some(actual), Some(expected)) if actual < expected => (
            "older".to_string(),
            format!("Built for older format {actual} (expected {expected} for {expected_mc_version})."),
        ),
        (Some(actual), Some(expected)) => (
            "newer".to_string(),
            format!("Built for newer format {actual} (expected {expected} for {expected_mc_version})."),
        ),
        _ => (
            "unknown".to_string(),
            "Unable to determine exact pack_format compatibility.".to_string(),
        ),
    };

    let verified = valid_zip_header
        && has_pack_mcmeta
        && has_assets_folder
        && unsafe_paths.is_empty()
        && sha512_matches_expected != Some(false)
        && issues.is_empty();

    Ok(ResourcePackVerificationReport {
        file_name,
        file_size_bytes,
        sha512,
        sha512_matches_expected,
        valid_zip_header,
        has_pack_mcmeta,
        has_pack_icon,
        has_assets_folder,
        pack_format,
        expected_pack_format,
        pack_description,
        compatibility,
        compatibility_note,
        entry_count,
        namespaces: namespaces.into_iter().collect(),
        unsafe_paths,
        issues,
        verified,
    })
}

/// Verifies a Minecraft texture pack archive before installation.
#[tauri::command]
pub async fn verify_resource_pack_archive(
    archive_path: String,
    expected_mc_version: String,
    expected_sha512: Option<String>,
) -> Result<ResourcePackVerificationReport, String> {
    tokio::task::spawn_blocking(move || {
        verify_pack_internal(
            Path::new(&archive_path),
            &expected_mc_version,
            expected_sha512.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Verification worker failed: {e}"))?
}

/// Verifies an archive and atomically copies it into `<profile_dir>/resourcepacks/`
/// strictly rejecting traversal paths, invalid manifests, or hash mismatches.
#[tauri::command]
pub async fn install_verified_resource_pack(
    source_path: String,
    profile_dir: String,
    expected_mc_version: String,
    expected_sha512: Option<String>,
) -> Result<ResourcePackVerificationReport, String> {
    tokio::task::spawn_blocking(move || {
        let src = Path::new(&source_path);
        let report = verify_pack_internal(src, &expected_mc_version, expected_sha512.as_deref())?;
        if !report.verified {
            return Err(format!(
                "Refusing to install unverified pack: {}",
                report.issues.join(" ")
            ));
        }

        let safe_name = Path::new(&report.file_name)
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|n| n.to_lowercase().ends_with(".zip") && is_safe_archive_path(n))
            .ok_or_else(|| "Resource pack filename is invalid.".to_string())?;

        let packs_dir: PathBuf = Path::new(&profile_dir).join("resourcepacks");
        fs::create_dir_all(&packs_dir)
            .map_err(|e| format!("Failed creating resourcepacks directory: {e}"))?;

        let canonical_dir = fs::canonicalize(&packs_dir)
            .map_err(|e| format!("Failed resolving resourcepacks directory: {e}"))?;
        let dest = canonical_dir.join(safe_name);
        if !dest.starts_with(&canonical_dir) {
            return Err("Destination path escapes profile resourcepacks directory.".to_string());
        }

        fs::copy(src, &dest).map_err(|e| format!("Failed installing verified pack: {e}"))?;
        Ok(report)
    })
    .await
    .map_err(|e| format!("Install worker failed: {e}"))?
}

/// Scans `<profile_dir>/resourcepacks/` and returns verification reports for all `.zip` packs.
#[tauri::command]
pub async fn list_profile_resource_packs(
    profile_dir: String,
    expected_mc_version: String,
) -> Result<Vec<ResourcePackVerificationReport>, String> {
    tokio::task::spawn_blocking(move || {
        let packs_dir = Path::new(&profile_dir).join("resourcepacks");
        if !packs_dir.is_dir() {
            return Ok(Vec::new());
        }

        let mut reports = Vec::new();
        let entries =
            fs::read_dir(&packs_dir).map_err(|e| format!("Failed reading resourcepacks dir: {e}"))?;

        for entry in entries.flatten() {
            let path = entry.path();
            if path
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| ext.eq_ignore_ascii_case("zip"))
                .unwrap_or(false)
            {
                if let Ok(report) = verify_pack_internal(&path, &expected_mc_version, None) {
                    reports.push(report);
                }
            }
        }

        Ok(reports)
    })
    .await
    .map_err(|e| format!("Scan worker failed: {e}"))?
}
