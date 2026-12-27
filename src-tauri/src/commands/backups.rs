use crate::models::{LocalWorldSummary, WorldBackupRecord};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

fn is_safe_segment(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 120
        && !value.contains('/')
        && !value.contains('\\')
        && !value.contains('\0')
        && !value.contains("..")
}

fn is_safe_archive_path(entry_name: &str) -> bool {
    if entry_name.is_empty() || entry_name.contains('\0') {
        return false;
    }
    let path = Path::new(entry_name);
    if path.is_absolute() {
        return false;
    }
    path.components().all(|c| {
        matches!(c, Component::Normal(_) | Component::CurDir)
    })
}

fn unix_now_string() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string())
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| format!("Failed opening file for checksum: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf).map_err(|e| format!("Failed reading file: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn dir_stats(dir: &Path) -> (u64, usize) {
    let mut total_size = 0u64;
    let mut region_count = 0usize;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(curr) = stack.pop() {
        if let Ok(entries) = fs::read_dir(&curr) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    stack.push(p);
                } else if let Ok(meta) = entry.metadata() {
                    total_size = total_size.saturating_add(meta.len());
                    if p.extension().and_then(|e| e.to_str()) == Some("mca")
                        && p.parent().and_then(|par| par.file_name()).and_then(|n| n.to_str())
                            == Some("region")
                    {
                        region_count += 1;
                    }
                }
            }
        }
    }
    (total_size, region_count)
}

fn add_dir_to_zip(
    zip: &mut ZipWriter<File>,
    root: &Path,
    base_prefix: &str,
    options: SimpleFileOptions,
) -> Result<(usize, usize, bool, bool, bool), String> {
    let mut entry_count = 0usize;
    let mut region_count = 0usize;
    let mut has_nether = false;
    let mut has_end = false;
    let mut has_datapacks = false;
    let mut stack = vec![root.to_path_buf()];

    while let Some(curr) = stack.pop() {
        let entries = fs::read_dir(&curr).map_err(|e| format!("Failed reading world directory: {e}"))?;
        for entry in entries.flatten() {
            let p = entry.path();
            let rel = p
                .strip_prefix(root)
                .map_err(|_| "Failed computing relative archive path.".to_string())?;
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            if p.is_dir() {
                if rel_str.starts_with("DIM-1") {
                    has_nether = true;
                } else if rel_str.starts_with("DIM1") {
                    has_end = true;
                } else if rel_str.starts_with("datapacks") {
                    has_datapacks = true;
                }
                stack.push(p);
            } else {
                // Skip active session.lock so backups can be opened cleanly later
                if rel_str == "session.lock" {
                    continue;
                }
                if rel_str.starts_with("region/") && rel_str.ends_with(".mca") {
                    region_count += 1;
                }
                let archive_path = format!("{base_prefix}/{rel_str}");
                if !is_safe_archive_path(&archive_path) {
                    continue;
                }
                zip.start_file(&archive_path, options)
                    .map_err(|e| format!("Failed creating zip entry: {e}"))?;
                let mut f = File::open(&p).map_err(|e| format!("Failed reading save file: {e}"))?;
                std::io::copy(&mut f, zip).map_err(|e| format!("Failed compressing save file: {e}"))?;
                entry_count += 1;
            }
        }
    }

    Ok((entry_count, region_count, has_nether, has_end, has_datapacks))
}

fn sanitize_slug(name: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for c in name.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "world".to_string()
    } else {
        trimmed.chars().take(40).collect()
    }
}

fn backup_sidecar_path(backups_dir: &Path, zip_name: &str) -> PathBuf {
    backups_dir.join(format!("{zip_name}.nova.json"))
}

#[tauri::command]
pub fn list_profile_worlds(profile_dir: String) -> Result<Vec<LocalWorldSummary>, String> {
    let saves_dir = PathBuf::from(&profile_dir).join("saves");
    if !saves_dir.exists() {
        return Ok(Vec::new());
    }

    let mut worlds = Vec::new();
    let entries = fs::read_dir(&saves_dir).map_err(|e| format!("Failed reading saves folder: {e}"))?;
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let world_name = entry.file_name().to_string_lossy().to_string();
        if !is_safe_segment(&world_name) {
            continue;
        }
        let has_level_dat = p.join("level.dat").exists();
        if !has_level_dat {
            continue;
        }
        let (size_bytes, region_count) = dir_stats(&p);
        let last_modified = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs().to_string())
            .unwrap_or_else(|| "0".to_string());

        worlds.push(LocalWorldSummary {
            world_name,
            size_bytes,
            region_count,
            has_level_dat,
            last_modified,
        });
    }
    worlds.sort_by(|a, b| b.last_modified.cmp(&a.last_modified));
    Ok(worlds)
}

#[tauri::command]
pub fn list_world_backups(profile_dir: String, profile_id: String) -> Result<Vec<WorldBackupRecord>, String> {
    let backups_dir = PathBuf::from(&profile_dir).join("backups");
    if !backups_dir.exists() {
        return Ok(Vec::new());
    }

    let mut records = Vec::new();
    let entries = fs::read_dir(&backups_dir).map_err(|e| format!("Failed reading backups folder: {e}"))?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()) != Some("zip") {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().to_string();
        if !is_safe_segment(&file_name) {
            continue;
        }
        let sidecar = backup_sidecar_path(&backups_dir, &file_name);
        if sidecar.exists() {
            if let Ok(raw) = fs::read_to_string(&sidecar) {
                if let Ok(record) = serde_json::from_str::<WorldBackupRecord>(&raw) {
                    records.push(record);
                    continue;
                }
            }
        }
        let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        let sha256 = sha256_file(&p).unwrap_or_default();
        records.push(WorldBackupRecord {
            id: file_name.clone(),
            profile_id: profile_id.clone(),
            world_name: file_name.trim_end_matches(".zip").to_string(),
            label: String::new(),
            file_name,
            size_bytes,
            sha256,
            entry_count: 0,
            region_count: 0,
            has_level_dat: true,
            has_nether: false,
            has_end: false,
            has_datapacks: false,
            source: "desktop-disk".to_string(),
            created_at: unix_now_string(),
            last_restored_at: None,
        });
    }
    records.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(records)
}

#[tauri::command]
pub fn create_world_backup(
    profile_dir: String,
    profile_id: String,
    world_name: String,
    label: String,
) -> Result<WorldBackupRecord, String> {
    if !is_safe_segment(&world_name) {
        return Err("Invalid Minecraft world folder name.".to_string());
    }
    let root = PathBuf::from(&profile_dir);
    let world_dir = root.join("saves").join(&world_name);
    if !world_dir.is_dir() || !world_dir.join("level.dat").exists() {
        return Err("World directory does not exist or is missing level.dat.".to_string());
    }

    let backups_dir = root.join("backups");
    fs::create_dir_all(&backups_dir).map_err(|e| format!("Failed creating backups folder: {e}"))?;

    let stamp = unix_now_string();
    let zip_name = format!("{}-{}.zip", sanitize_slug(&world_name), stamp);
    let zip_path = backups_dir.join(&zip_name);

    let file = File::create(&zip_path).map_err(|e| format!("Failed creating backup archive: {e}"))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let (entry_count, region_count, has_nether, has_end, has_datapacks) =
        add_dir_to_zip(&mut zip, &world_dir, &world_name, options)?;

    let mut finished = zip.finish().map_err(|e| format!("Failed finalizing backup archive: {e}"))?;
    let _ = finished.flush();

    let size_bytes = fs::metadata(&zip_path).map(|m| m.len()).unwrap_or(0);
    let sha256 = sha256_file(&zip_path)?;

    let record = WorldBackupRecord {
        id: format!("disk-{stamp}"),
        profile_id,
        world_name,
        label: label.trim().chars().take(80).collect(),
        file_name: zip_name.clone(),
        size_bytes,
        sha256,
        entry_count,
        region_count,
        has_level_dat: true,
        has_nether,
        has_end,
        has_datapacks,
        source: "desktop-disk".to_string(),
        created_at: stamp,
        last_restored_at: None,
    };

    let sidecar = backup_sidecar_path(&backups_dir, &zip_name);
    let json = serde_json::to_string_pretty(&record).map_err(|e| format!("Metadata error: {e}"))?;
    fs::write(&sidecar, json).map_err(|e| format!("Failed writing backup metadata: {e}"))?;

    Ok(record)
}

#[tauri::command]
pub fn restore_world_backup(
    profile_dir: String,
    profile_id: String,
    backup_file_name: String,
    target_world_name: String,
) -> Result<WorldBackupRecord, String> {
    if !is_safe_segment(&backup_file_name) || !backup_file_name.ends_with(".zip") {
        return Err("Invalid backup archive filename.".to_string());
    }
    if !is_safe_segment(&target_world_name) {
        return Err("Invalid target world name.".to_string());
    }

    let root = PathBuf::from(&profile_dir);
    let backups_dir = root.join("backups");
    let zip_path = backups_dir.join(&backup_file_name);
    if !zip_path.is_file() {
        return Err("Backup archive not found.".to_string());
    }

    let sidecar = backup_sidecar_path(&backups_dir, &backup_file_name);
    let mut record = if sidecar.exists() {
        let raw = fs::read_to_string(&sidecar).map_err(|e| format!("Failed reading metadata: {e}"))?;
        let parsed: WorldBackupRecord =
            serde_json::from_str(&raw).map_err(|e| format!("Corrupt metadata: {e}"))?;
        let actual_hash = sha256_file(&zip_path)?;
        if !parsed.sha256.is_empty() && actual_hash != parsed.sha256 {
            return Err("Backup SHA-256 verification failed. Restore aborted to protect your save.".to_string());
        }
        parsed
    } else {
        WorldBackupRecord {
            id: backup_file_name.clone(),
            profile_id: profile_id.clone(),
            world_name: target_world_name.clone(),
            label: String::new(),
            file_name: backup_file_name.clone(),
            size_bytes: fs::metadata(&zip_path).map(|m| m.len()).unwrap_or(0),
            sha256: sha256_file(&zip_path)?,
            entry_count: 0,
            region_count: 0,
            has_level_dat: true,
            has_nether: false,
            has_end: false,
            has_datapacks: false,
            source: "desktop-disk".to_string(),
            created_at: unix_now_string(),
            last_restored_at: None,
        }
    };

    let target_dir = root.join("saves").join(&target_world_name);
    // Automatic safety snapshot before overwriting an existing save
    if target_dir.is_dir() && target_dir.join("level.dat").exists() {
        let _ = create_world_backup(
            profile_dir.clone(),
            profile_id,
            target_world_name.clone(),
            "Pre-restore safety snapshot".to_string(),
        )?;
    }

    let file = File::open(&zip_path).map_err(|e| format!("Failed opening archive: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("Invalid ZIP archive: {e}"))?;

    // First pass: validate every entry path against Zip-Slip before touching disk
    let mut level_prefix = String::new();
    let mut has_level_dat = false;
    for i in 0..archive.len() {
        let entry = archive.by_index(i).map_err(|e| format!("Corrupt zip entry: {e}"))?;
        let name = entry.name().replace('\\', "/");
        if !is_safe_archive_path(&name) {
            return Err(format!("Blocked unsafe archive path: {name}"));
        }
        if name == "level.dat" {
            has_level_dat = true;
            level_prefix.clear();
        } else if !has_level_dat && name.matches('/').count() == 1 && name.ends_with("/level.dat") {
            has_level_dat = true;
            level_prefix = format!("{}/", name.split('/').next().unwrap_or(""));
        }
    }
    if !has_level_dat {
        return Err("Archive does not contain a Minecraft level.dat file.".to_string());
    }

    let staging_dir = root.join("saves").join(format!(".nova-restore-{}", unix_now_string()));
    fs::create_dir_all(&staging_dir).map_err(|e| format!("Failed creating staging directory: {e}"))?;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("Failed reading entry: {e}"))?;
        let name = entry.name().replace('\\', "/");
        let rel = if !level_prefix.is_empty() && name.starts_with(&level_prefix) {
            &name[level_prefix.len()..]
        } else {
            &name
        };
        if rel.is_empty() || !is_safe_archive_path(rel) {
            continue;
        }
        let out_path = staging_dir.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| format!("Failed creating directory: {e}"))?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("Failed creating parent directory: {e}"))?;
            }
            let mut out_file = File::create(&out_path).map_err(|e| format!("Failed extracting file: {e}"))?;
            std::io::copy(&mut entry, &mut out_file).map_err(|e| format!("Failed writing file: {e}"))?;
        }
    }

    if target_dir.exists() {
        fs::remove_dir_all(&target_dir).map_err(|e| format!("Failed replacing existing save: {e}"))?;
    }
    fs::rename(&staging_dir, &target_dir).map_err(|e| format!("Failed finalizing restored world: {e}"))?;

    record.last_restored_at = Some(unix_now_string());
    if let Ok(json) = serde_json::to_string_pretty(&record) {
        let _ = fs::write(&sidecar, json);
    }

    Ok(record)
}

#[tauri::command]
pub fn delete_world_backup(profile_dir: String, backup_file_name: String) -> Result<(), String> {
    if !is_safe_segment(&backup_file_name) || !backup_file_name.ends_with(".zip") {
        return Err("Invalid backup archive filename.".to_string());
    }
    let backups_dir = PathBuf::from(&profile_dir).join("backups");
    let zip_path = backups_dir.join(&backup_file_name);
    if zip_path.is_file() {
        fs::remove_file(&zip_path).map_err(|e| format!("Failed deleting backup archive: {e}"))?;
    }
    let sidecar = backup_sidecar_path(&backups_dir, &backup_file_name);
    if sidecar.is_file() {
        let _ = fs::remove_file(&sidecar);
    }
    Ok(())
}

#[tauri::command]
pub fn export_world_backup(
    profile_dir: String,
    backup_file_name: String,
    destination_path: String,
) -> Result<u64, String> {
    if !is_safe_segment(&backup_file_name) || !backup_file_name.ends_with(".zip") {
        return Err("Invalid backup archive filename.".to_string());
    }
    let zip_path = PathBuf::from(&profile_dir).join("backups").join(&backup_file_name);
    if !zip_path.is_file() {
        return Err("Backup archive not found.".to_string());
    }
    fs::copy(&zip_path, &destination_path).map_err(|e| format!("Failed exporting backup: {e}"))
}
