use crate::models::{
    GameProfile, InstalledContentItem, LaunchGameResult, LaunchProgressEvent,
};
use sha1::Sha1;
use sha2::{Digest, Sha512};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Mutex, OnceLock};
use sysinfo::System;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

const KEYRING_SERVICE: &str = "nova-launcher-microsoft";
const MOJANG_MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const MC_PROFILE_URL: &str = "https://api.minecraftservices.com/minecraft/profile";

static RUNNING_PID: OnceLock<Mutex<Option<u32>>> = OnceLock::new();

fn running_pid_slot() -> &'static Mutex<Option<u32>> {
    RUNNING_PID.get_or_init(|| Mutex::new(None))
}

fn emit_progress(app: &AppHandle, stage: &str, message: &str, progress: u8, detail: Option<String>) {
    let _ = app.emit(
        "launch://progress",
        LaunchProgressEvent {
            stage: stage.to_string(),
            message: message.to_string(),
            progress,
            detail,
        },
    );
}

fn emit_log(app: &AppHandle, line: &str, secret_token: &str) {
    let sanitized = if secret_token.is_empty() {
        line.to_string()
    } else {
        line.replace(secret_token, "<REDACTED>")
    };
    let _ = app.emit("launch://log", sanitized);
}

fn sanitize_segment(raw: &str) -> String {
    let cleaned: String = raw
        .to_ascii_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "default-profile".to_string()
    } else {
        trimmed.chars().take(64).collect()
    }
}

fn validate_single_filename(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    if name.is_empty() || name.len() > 180 {
        return Err("Invalid mod/pack filename length.".to_string());
    }
    if name.contains('/') || name.contains('\\') || name.contains('\0') || name.contains("..") {
        return Err(format!("Blocked unsafe filename: {name}"));
    }
    Ok(name.to_string())
}

fn is_allowed_host(url: &reqwest::Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    matches!(
        url.host_str().unwrap_or_default(),
        "cdn.modrinth.com"
            | "piston-meta.mojang.com"
            | "piston-data.mojang.com"
            | "launcher.mojang.com"
            | "libraries.minecraft.net"
            | "resources.download.minecraft.net"
            | "meta.fabricmc.net"
            | "maven.fabricmc.net"
            | "meta.quiltmc.org"
            | "maven.quiltmc.org"
            | "maven.neoforged.net"
    )
}

fn resolve_data_root() -> Result<PathBuf, String> {
    let base = dirs::data_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| "Unable to determine local application data directory.".to_string())?;
    let root = base.join("NOVA-Launcher");
    std::fs::create_dir_all(&root).map_err(|e| format!("Failed creating NOVA data root: {e}"))?;
    Ok(root)
}

fn required_java_major(mc_version: &str) -> u32 {
    let parts: Vec<u32> = mc_version
        .split('.')
        .take(3)
        .filter_map(|p| p.parse::<u32>().ok())
        .collect();
    if parts.is_empty() {
        return 21;
    }
    let major = parts[0];
    let minor = *parts.get(1).unwrap_or(&0);
    let patch = *parts.get(2).unwrap_or(&0);
    if major >= 2 || (major == 1 && (minor >= 21 || (minor == 20 && patch >= 5))) {
        21
    } else if major == 1 && minor >= 18 {
        17
    } else if major == 1 && minor == 17 {
        16
    } else {
        8
    }
}

fn parse_java_major(version_output: &str) -> Option<u32> {
    let marker = version_output.find("version \"")?;
    let rest = &version_output[marker + 9..];
    let end = rest.find('"')?;
    let ver = &rest[..end];
    let mut nums = ver.split('.').filter_map(|p| p.parse::<u32>().ok());
    let first = nums.next()?;
    if first == 1 {
        nums.next()
    } else {
        Some(first)
    }
}

async fn find_compatible_java(min_major: u32) -> Result<(PathBuf, u32), String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    let bin_name = if cfg!(target_os = "windows") {
        "java.exe"
    } else {
        "java"
    };

    if let Ok(java_home) = std::env::var("JAVA_HOME") {
        let p = PathBuf::from(java_home).join("bin").join(bin_name);
        if p.exists() {
            candidates.push(p);
        }
    }
    candidates.push(PathBuf::from(bin_name));

    #[cfg(target_os = "linux")]
    for root in ["/usr/lib/jvm", "/usr/local/lib/jvm"] {
        if let Ok(entries) = std::fs::read_dir(root) {
            for entry in entries.flatten() {
                let p = entry.path().join("bin").join("java");
                if p.exists() {
                    candidates.push(p);
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    for root in [
        "/Library/Java/JavaVirtualMachines",
        "/opt/homebrew/opt/openjdk/bin",
    ] {
        let direct = PathBuf::from(root).join("java");
        if direct.exists() {
            candidates.push(direct);
        }
        if let Ok(entries) = std::fs::read_dir(root) {
            for entry in entries.flatten() {
                let p = entry.path().join("Contents/Home/bin/java");
                if p.exists() {
                    candidates.push(p);
                }
            }
        }
    }

    let mut highest_seen: Option<(PathBuf, u32)> = None;
    for candidate in candidates {
        if let Ok(out) = Command::new(&candidate).arg("-version").output().await {
            let text = format!(
                "{}\n{}",
                String::from_utf8_lossy(&out.stderr),
                String::from_utf8_lossy(&out.stdout)
            );
            if let Some(major) = parse_java_major(&text) {
                if major >= min_major {
                    return Ok((candidate, major));
                }
                if highest_seen.as_ref().map(|(_, m)| major > *m).unwrap_or(true) {
                    highest_seen = Some((candidate, major));
                }
            }
        }
    }

    if let Some((path, found)) = highest_seen {
        Err(format!(
            "Found Java {found} at {}, but this Minecraft version requires Java {min_major}+. Install Temurin {min_major} and try again.",
            path.display()
        ))
    } else {
        Err(format!(
            "No Java runtime found. Install Eclipse Temurin Java {min_major}+ (or set JAVA_HOME) and try again."
        ))
    }
}

async fn download_with_hash(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
    expected_sha512: Option<&str>,
) -> Result<(), String> {
    let parsed = reqwest::Url::parse(url).map_err(|e| format!("Invalid URL: {e}"))?;
    if !is_allowed_host(&parsed) {
        return Err(format!("Blocked non-allowlisted download URL: {url}"));
    }

    if dest.exists() {
        if let Ok(existing) = tokio::fs::read(dest).await {
            let sha1_ok = expected_sha1
                .map(|exp| {
                    let got = hex::encode(Sha1::digest(&existing));
                    got.eq_ignore_ascii_case(exp.trim())
                })
                .unwrap_or(true);
            let sha512_ok = expected_sha512
                .map(|exp| {
                    let got = hex::encode(Sha512::digest(&existing));
                    got.eq_ignore_ascii_case(exp.trim())
                })
                .unwrap_or(true);
            if sha1_ok && sha512_ok && (expected_sha1.is_some() || expected_sha512.is_some()) {
                return Ok(());
            }
        }
    }

    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed creating {}: {e}", parent.display()))?;
    }

    let resp = client
        .get(parsed)
        .send()
        .await
        .map_err(|e| format!("Download failed for {url}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {} downloading {url}", resp.status()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed reading bytes from {url}: {e}"))?;

    if let Some(exp) = expected_sha1 {
        let got = hex::encode(Sha1::digest(&bytes));
        if !got.eq_ignore_ascii_case(exp.trim()) {
            return Err(format!("SHA-1 mismatch for {}", dest.display()));
        }
    }
    if let Some(exp) = expected_sha512 {
        let got = hex::encode(Sha512::digest(&bytes));
        if !got.eq_ignore_ascii_case(exp.trim()) {
            return Err(format!("SHA-512 mismatch for {}", dest.display()));
        }
    }

    tokio::fs::write(dest, &bytes)
        .await
        .map_err(|e| format!("Failed writing {}: {e}", dest.display()))?;
    Ok(())
}

async fn sync_content_group(
    client: &reqwest::Client,
    target_dir: &Path,
    items: &[InstalledContentItem],
) -> Result<usize, String> {
    tokio::fs::create_dir_all(target_dir)
        .await
        .map_err(|e| format!("Failed creating {}: {e}", target_dir.display()))?;

    let mut loaded = 0usize;
    for item in items {
        let safe_name = validate_single_filename(&item.file_name)?;
        let active_path = target_dir.join(&safe_name);
        let disabled_path = target_dir.join(format!("{safe_name}.disabled"));

        if !item.enabled {
            if active_path.exists() {
                let _ = tokio::fs::rename(&active_path, &disabled_path).await;
            }
            continue;
        }

        if disabled_path.exists() && !active_path.exists() {
            let _ = tokio::fs::rename(&disabled_path, &active_path).await;
        }

        download_with_hash(
            client,
            &item.download_url,
            &active_path,
            None,
            item.sha512.as_deref(),
        )
        .await?;
        loaded += 1;
    }

    Ok(loaded)
}

fn rule_allows_current_os(rules: Option<&Vec<serde_json::Value>>) -> bool {
    let Some(rules) = rules else {
        return true;
    };
    let os_name = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    };

    let mut allowed = false;
    for rule in rules {
        let action = rule["action"].as_str().unwrap_or("allow");
        let matches_os = match rule["os"]["name"].as_str() {
            Some(target) => target == os_name,
            None => true,
        };
        if matches_os {
            allowed = action == "allow";
        }
    }
    allowed
}

fn maven_coords_to_path(name: &str) -> Option<String> {
    let parts: Vec<&str> = name.split(':').collect();
    if parts.len() < 3 {
        return None;
    }
    let group_path = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    let classifier = parts.get(3).copied();
    let file_name = if let Some(c) = classifier {
        format!("{artifact}-{version}-{c}.jar")
    } else {
        format!("{artifact}-{version}.jar")
    };
    Some(format!("{group_path}/{artifact}/{version}/{file_name}"))
}

fn build_jvm_flags(profile: &GameProfile) -> Vec<String> {
    let ram = profile.ram_mb.clamp(1024, 32768);
    let mut flags = vec![format!("-Xms{}M", ram.min(2048)), format!("-Xmx{}M", ram)];

    match profile.gc_preset.as_str() {
        "zgc-generational" => {
            flags.extend(
                [
                    "-XX:+UseZGC",
                    "-XX:+ZGenerational",
                    "-XX:+UnlockExperimentalVMOptions",
                    "-XX:+AlwaysPreTouch",
                ]
                .into_iter()
                .map(String::from),
            );
        }
        "shenandoah" => {
            flags.extend(
                ["-XX:+UseShenandoahGC", "-XX:+AlwaysPreTouch"]
                    .into_iter()
                    .map(String::from),
            );
        }
        "g1gc-aikar" => {
            flags.extend(
                [
                    "-XX:+UseG1GC",
                    "-XX:+ParallelRefProcEnabled",
                    "-XX:MaxGCPauseMillis=200",
                    "-XX:+UnlockExperimentalVMOptions",
                    "-XX:+DisableExplicitGC",
                    "-XX:+AlwaysPreTouch",
                    "-XX:G1NewSizePercent=30",
                    "-XX:G1MaxNewSizePercent=40",
                    "-XX:G1HeapRegionSize=8M",
                ]
                .into_iter()
                .map(String::from),
            );
        }
        _ => {}
    }

    #[cfg(target_os = "macos")]
    flags.push("-XstartOnFirstThread".to_string());

    for token in profile.extra_jvm_args.split_whitespace() {
        if token.starts_with('-')
            && !token.contains(';')
            && !token.contains('|')
            && !token.contains('`')
            && !token.contains("$(")
        {
            flags.push(token.to_string());
        }
    }

    flags
}

fn write_options_txt(game_dir: &Path, profile: &GameProfile) -> Result<(), String> {
    let preset = match profile.fps_preset.as_str() {
        "extreme" => "graphicsMode:0\nrenderDistance:8\nsimulationDistance:6\nentityDistanceScaling:0.75\nparticles:2\nbiomeBlendRadius:0\nsmoothLighting:false\nclouds:false\nfancyLeaves:false\nmipmapLevels:0\nentityShadows:false\nenableVsync:false\nmaxFps:260\n",
        "competitive" => "graphicsMode:1\nrenderDistance:12\nsimulationDistance:8\nentityDistanceScaling:1.0\nparticles:1\nbiomeBlendRadius:2\nsmoothLighting:true\nclouds:false\nmipmapLevels:2\nenableVsync:false\nmaxFps:240\n",
        _ => "graphicsMode:1\nrenderDistance:14\nsimulationDistance:10\nentityDistanceScaling:1.0\nparticles:0\nbiomeBlendRadius:3\nsmoothLighting:true\nclouds:true\nmipmapLevels:4\nenableVsync:true\nmaxFps:120\n",
    };

    let mut content = preset.to_string();
    let enabled_packs: Vec<String> = profile
        .resource_packs
        .iter()
        .filter(|p| p.enabled)
        .filter_map(|p| validate_single_filename(&p.file_name).ok())
        .map(|name| format!("\"file/{name}\""))
        .collect();

    if !enabled_packs.is_empty() {
        content.push_str(&format!(
            "resourcePacks:[\"vanilla\",{}]\n",
            enabled_packs.join(",")
        ));
    }

    std::fs::write(game_dir.join("options.txt"), content)
        .map_err(|e| format!("Failed writing options.txt: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn system_total_memory_mb() -> u64 {
    let mut sys = System::new_all();
    sys.refresh_memory();
    sys.total_memory() / (1024 * 1024)
}

#[tauri::command]
pub fn stop_running_game() -> Result<(), String> {
    let maybe_pid = running_pid_slot()
        .lock()
        .map_err(|_| "Process state lock failed.".to_string())?
        .take();
    if let Some(pid) = maybe_pid {
        let mut sys = System::new_all();
        sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
        if let Some(proc_info) = sys.process(sysinfo::Pid::from_u32(pid)) {
            proc_info.kill();
        }
    }
    Ok(())
}

#[tauri::command]
pub fn open_profile_folder(profile_id: String) -> Result<String, String> {
    let root = resolve_data_root()?;
    let safe_id = sanitize_segment(&profile_id);
    let game_dir = root.join("profiles").join(safe_id);
    std::fs::create_dir_all(&game_dir)
        .map_err(|e| format!("Failed creating profile folder: {e}"))?;

    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("explorer").arg(&game_dir).spawn();
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(&game_dir).spawn();
    #[cfg(target_os = "linux")]
    let _ = std::process::Command::new("xdg-open").arg(&game_dir).spawn();

    Ok(game_dir.to_string_lossy().to_string())
}

/// Downloads and verifies Minecraft, the configured mod loader, and all enabled mods,
/// shaders, and resource packs, then spawns the real Java process with live log streaming.
#[tauri::command]
pub async fn launch_game_profile(
    app: AppHandle,
    profile: GameProfile,
) -> Result<LaunchGameResult, String> {
    let client = reqwest::Client::builder()
        .user_agent("NOVA-Launcher/0.1.0")
        .build()
        .map_err(|e| format!("Failed initializing HTTP client: {e}"))?;

    // 1. Verify active Minecraft access token stored strictly in the OS keyring
    emit_progress(&app, "auth", "Verifying Microsoft / Minecraft session…", 5, None);
    let mc_token = keyring::Entry::new(KEYRING_SERVICE, "mc_access_token")
        .map_err(|e| format!("Keyring unavailable: {e}"))?
        .get_password()
        .map_err(|_| "Sign in with Microsoft first so NOVA can verify ownership and launch Minecraft.".to_string())?;

    let profile_resp = client
        .get(MC_PROFILE_URL)
        .bearer_auth(&mc_token)
        .send()
        .await
        .map_err(|e| format!("Failed verifying Minecraft session: {e}"))?;
    if !profile_resp.status().is_success() {
        return Err("Your Microsoft Minecraft session expired. Sign in again to launch.".to_string());
    }
    let mc_profile: serde_json::Value = profile_resp
        .json()
        .await
        .map_err(|e| format!("Invalid Minecraft profile response: {e}"))?;
    let player_name = mc_profile["name"]
        .as_str()
        .ok_or_else(|| "Minecraft profile username missing.".to_string())?
        .to_string();
    let player_uuid = mc_profile["id"]
        .as_str()
        .ok_or_else(|| "Minecraft profile UUID missing.".to_string())?
        .to_string();

    // 2. Verify compatible Java runtime
    let min_java = required_java_major(&profile.mc_version);
    emit_progress(
        &app,
        "java",
        &format!("Checking for Java {min_java}+ runtime…"),
        15,
        None,
    );
    let (java_path, java_major) = find_compatible_java(min_java).await?;

    // 3. Prepare isolated profile directories
    let root = resolve_data_root()?;
    let safe_id = sanitize_segment(&profile.id);
    let game_dir = root.join("profiles").join(&safe_id);
    let shared_dir = root.join("shared");
    let libs_dir = shared_dir.join("libraries");
    let assets_dir = shared_dir.join("assets");
    let natives_dir = game_dir.join("natives");
    for d in [&game_dir, &libs_dir, &assets_dir, &natives_dir] {
        tokio::fs::create_dir_all(d)
            .await
            .map_err(|e| format!("Failed creating {}: {e}", d.display()))?;
    }

    // 4. Sync enabled mods, shaders, and resource packs (SHA-512 verified)
    emit_progress(
        &app,
        "mods",
        "Downloading and verifying enabled mods, shaders, and resource packs…",
        28,
        None,
    );
    let loaded_mods = sync_content_group(&client, &game_dir.join("mods"), &profile.mods).await?;
    let loaded_shaders =
        sync_content_group(&client, &game_dir.join("shaderpacks"), &profile.shaders).await?;
    let loaded_resource_packs =
        sync_content_group(&client, &game_dir.join("resourcepacks"), &profile.resource_packs)
            .await?;

    // 5. Fetch official Mojang version metadata & client JAR
    emit_progress(
        &app,
        "mojang",
        &format!("Fetching Minecraft {} manifest and client JAR…", profile.mc_version),
        45,
        None,
    );
    let manifest: serde_json::Value = client
        .get(MOJANG_MANIFEST_URL)
        .send()
        .await
        .map_err(|e| format!("Failed reaching Mojang manifest: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid Mojang manifest JSON: {e}"))?;

    let version_url = manifest["versions"]
        .as_array()
        .and_then(|arr| arr.iter().find(|v| v["id"].as_str() == Some(profile.mc_version.as_str())))
        .and_then(|v| v["url"].as_str())
        .ok_or_else(|| format!("Minecraft version {} not found in Mojang manifest.", profile.mc_version))?
        .to_string();

    let version_json: serde_json::Value = client
        .get(&version_url)
        .send()
        .await
        .map_err(|e| format!("Failed fetching version JSON: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid version JSON: {e}"))?;

    let client_jar = shared_dir
        .join("versions")
        .join(&profile.mc_version)
        .join(format!("{}.jar", profile.mc_version));
    let client_url = version_json["downloads"]["client"]["url"]
        .as_str()
        .ok_or_else(|| "Missing official Minecraft client JAR URL.".to_string())?;
    let client_sha1 = version_json["downloads"]["client"]["sha1"].as_str();
    download_with_hash(&client, client_url, &client_jar, client_sha1, None).await?;

    // Download asset index (individual sound/texture objects download on demand or via cached index)
    let asset_index_id = version_json["assetIndex"]["id"]
        .as_str()
        .unwrap_or("legacy")
        .to_string();
    if let (Some(idx_url), Some(idx_sha1)) = (
        version_json["assetIndex"]["url"].as_str(),
        version_json["assetIndex"]["sha1"].as_str(),
    ) {
        let idx_path = assets_dir.join("indexes").join(format!("{asset_index_id}.json"));
        download_with_hash(&client, idx_url, &idx_path, Some(idx_sha1), None).await?;
    }

    // Download OS-matching Mojang libraries
    let mut classpath_entries: Vec<PathBuf> = Vec::new();
    let mut seen_jars: HashSet<PathBuf> = HashSet::new();

    if let Some(libs) = version_json["libraries"].as_array() {
        for lib in libs {
            if !rule_allows_current_os(lib["rules"].as_array()) {
                continue;
            }
            if let Some(art) = lib["downloads"]["artifact"].as_object() {
                if let (Some(rel), Some(url)) = (
                    art.get("path").and_then(|v| v.as_str()),
                    art.get("url").and_then(|v| v.as_str()),
                ) {
                    let jar_path = libs_dir.join(rel);
                    let sha1 = art.get("sha1").and_then(|v| v.as_str());
                    download_with_hash(&client, url, &jar_path, sha1, None).await?;
                    if seen_jars.insert(jar_path.clone()) {
                        classpath_entries.push(jar_path);
                    }
                }
            }
        }
    }

    // 6. Resolve mod loader profile & libraries
    let mut main_class = version_json["mainClass"]
        .as_str()
        .unwrap_or("net.minecraft.client.main.Main")
        .to_string();
    let mut resolved_loader_ver = profile.loader_version.clone();

    match profile.loader.as_str() {
        "fabric" | "quilt" => {
            emit_progress(
                &app,
                "loader",
                &format!("Resolving {} loader profile…", profile.loader),
                70,
                None,
            );
            let is_fabric = profile.loader == "fabric";
            let list_url = if is_fabric {
                format!("https://meta.fabricmc.net/v2/versions/loader/{}", profile.mc_version)
            } else {
                format!("https://meta.quiltmc.org/v3/versions/loader/{}", profile.mc_version)
            };

            if resolved_loader_ver.trim().is_empty() {
                let entries: Vec<serde_json::Value> = client
                    .get(&list_url)
                    .send()
                    .await
                    .map_err(|e| format!("Failed resolving {} loader versions: {e}", profile.loader))?
                    .json()
                    .await
                    .map_err(|e| format!("Invalid loader version list JSON: {e}"))?;
                resolved_loader_ver = entries
                    .first()
                    .and_then(|e| e["loader"]["version"].as_str())
                    .ok_or_else(|| format!("No {} build found for Minecraft {}.", profile.loader, profile.mc_version))?
                    .to_string();
            }

            let profile_url = format!("{list_url}/{resolved_loader_ver}/profile/json");
            let loader_json: serde_json::Value = client
                .get(&profile_url)
                .send()
                .await
                .map_err(|e| format!("Failed fetching {} profile JSON: {e}", profile.loader))?
                .json()
                .await
                .map_err(|e| format!("Invalid {} profile JSON: {e}", profile.loader))?;

            if let Some(mc) = loader_json["mainClass"].as_str() {
                main_class = mc.to_string();
            }

            if let Some(libs) = loader_json["libraries"].as_array() {
                for lib in libs {
                    let Some(coords) = lib["name"].as_str() else { continue };
                    let Some(rel) = maven_coords_to_path(coords) else { continue };
                    let base = lib["url"]
                        .as_str()
                        .unwrap_or(if is_fabric {
                            "https://maven.fabricmc.net/"
                        } else {
                            "https://maven.quiltmc.org/repository/release/"
                        })
                        .trim_end_matches('/');
                    let url = format!("{base}/{rel}");
                    let jar_path = libs_dir.join(&rel);
                    let sha1 = lib["sha1"].as_str();
                    download_with_hash(&client, &url, &jar_path, sha1, None).await?;
                    if seen_jars.insert(jar_path.clone()) {
                        classpath_entries.push(jar_path);
                    }
                }
            }
        }
        "forge" | "neoforge" => {
            return Err(format!(
                "{} launch requires running the official {} installer into {} first. Switch to Fabric or Quilt for one-click automatic mod loader installation.",
                profile.loader,
                profile.loader,
                shared_dir.join("versions").display()
            ));
        }
        _ => {}
    }

    classpath_entries.push(client_jar);

    // 7. Write options.txt with FPS preset + resource pack override order
    emit_progress(&app, "config", "Writing profile options.txt and launch arguments…", 86, None);
    write_options_txt(&game_dir, &profile)?;

    // 8. Spawn Minecraft Java process
    emit_progress(&app, "spawning", "Starting Minecraft Java Edition…", 95, None);
    let sep = if cfg!(target_os = "windows") { ";" } else { ":" };
    let classpath = classpath_entries
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(sep);

    let mut cmd = Command::new(&java_path);
    cmd.current_dir(&game_dir)
        .args(build_jvm_flags(&profile))
        .arg(format!("-Djava.library.path={}", natives_dir.display()))
        .arg("-cp")
        .arg(&classpath)
        .arg(&main_class)
        .arg("--username")
        .arg(&player_name)
        .arg("--version")
        .arg(if profile.loader == "vanilla" {
            profile.mc_version.clone()
        } else {
            format!("{}-{}-{}", profile.mc_version, profile.loader, resolved_loader_ver)
        })
        .arg("--gameDir")
        .arg(&game_dir)
        .arg("--assetsDir")
        .arg(&assets_dir)
        .arg("--assetIndex")
        .arg(&asset_index_id)
        .arg("--uuid")
        .arg(&player_uuid)
        .arg("--accessToken")
        .arg(&mc_token)
        .arg("--userType")
        .arg("msa")
        .arg("--width")
        .arg(profile.resolution.width.to_string())
        .arg("--height")
        .arg(profile.resolution.height.to_string())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    if profile.resolution.fullscreen {
        cmd.arg("--fullscreen");
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed spawning Java process: {e}"))?;
    let pid = child.id().unwrap_or(0);
    if let Ok(mut slot) = running_pid_slot().lock() {
        *slot = Some(pid);
    }

    let log_token = mc_token.clone();
    if let Some(stdout) = child.stdout.take() {
        let app_clone = app.clone();
        let token_clone = log_token.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                emit_log(&app_clone, &line, &token_clone);
            }
        });
    }
    if let Some(stderr) = child.stderr.take() {
        let app_clone = app.clone();
        let token_clone = log_token.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                emit_log(&app_clone, &format!("[stderr] {line}"), &token_clone);
            }
        });
    }

    let app_exit = app.clone();
    tokio::spawn(async move {
        let status = child.wait().await;
        if let Ok(mut slot) = running_pid_slot().lock() {
            *slot = None;
        }
        let code = status.ok().and_then(|s| s.code()).unwrap_or(-1);
        let _ = app_exit.emit("launch://exit", code);
    });

    emit_progress(
        &app,
        "running",
        &format!("Minecraft {} running with Java {java_major} (PID {pid}).", profile.mc_version),
        100,
        Some(format!("{loaded_mods} mods · {loaded_shaders} shaders · {loaded_resource_packs} packs")),
    );

    Ok(LaunchGameResult {
        pid,
        game_dir: game_dir.to_string_lossy().to_string(),
        java_path: java_path.to_string_lossy().to_string(),
        mc_version: profile.mc_version,
        loader: profile.loader,
        loader_version: resolved_loader_ver,
        loaded_mods,
        loaded_shaders,
        loaded_resource_packs,
    })
}
