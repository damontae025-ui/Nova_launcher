use crate::models::{MicrosoftAccount, MojangCapeEntry, MojangSkinEntry};
use std::time::{SystemTime, UNIX_EPOCH};

const MC_PROFILE_URL: &str = "https://api.minecraftservices.com/minecraft/profile";
const MC_SKINS_URL: &str = "https://api.minecraftservices.com/minecraft/profile/skins";
const MC_ACTIVE_SKIN_URL: &str = "https://api.minecraftservices.com/minecraft/profile/skins/active";
const MC_ACTIVE_CAPE_URL: &str = "https://api.minecraftservices.com/minecraft/profile/capes/active";
const KEYRING_SERVICE: &str = "nova-launcher-microsoft";
const KEYRING_MC_TOKEN: &str = "mc_access_token";
const MAX_SKIN_BYTES: usize = 128 * 1024;
const PNG_SIG: [u8; 8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

fn get_mc_token() -> Result<String, String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_MC_TOKEN)
        .map_err(|e| format!("Keyring error: {e}"))?;
    entry
        .get_password()
        .map_err(|_| "Not signed in to Minecraft Services. Sign in with Microsoft first.".to_string())
}

fn validate_png_skin(bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() || bytes.len() > MAX_SKIN_BYTES {
        return Err("Skin PNG must be between 1 byte and 128 KB.".to_string());
    }
    if bytes.len() < 24 || bytes[0..8] != PNG_SIG || &bytes[12..16] != b"IHDR" {
        return Err("File must be a valid PNG image.".to_string());
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    if width != 64 || (height != 64 && height != 32) {
        return Err(format!(
            "Invalid skin size ({width}x{height}). Expected 64x64 or 64x32 PNG."
        ));
    }
    Ok(())
}

pub fn parse_mojang_profile(profile_json: &serde_json::Value, expires_in: u64) -> Result<MicrosoftAccount, String> {
    let uuid = profile_json["id"]
        .as_str()
        .ok_or_else(|| "Minecraft Java profile not initialized yet.".to_string())?
        .to_string();
    let gamertag = profile_json["name"]
        .as_str()
        .ok_or_else(|| "Minecraft profile name missing.".to_string())?
        .to_string();

    let skins: Vec<MojangSkinEntry> = profile_json["skins"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|s| {
                    let url = s["url"].as_str()?;
                    if !url.starts_with("https://textures.minecraft.net/texture/") {
                        return None;
                    }
                    let variant = match s["variant"].as_str().unwrap_or("CLASSIC").to_ascii_lowercase().as_str() {
                        "slim" => "slim",
                        _ => "classic",
                    };
                    Some(MojangSkinEntry {
                        id: s["id"].as_str().unwrap_or_default().to_string(),
                        state: s["state"].as_str().unwrap_or("INACTIVE").to_string(),
                        url: url.to_string(),
                        variant: variant.to_string(),
                        alias: s["alias"].as_str().map(|v| v.to_string()),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let capes: Vec<MojangCapeEntry> = profile_json["capes"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|c| {
                    let url = c["url"].as_str()?;
                    if !url.starts_with("https://textures.minecraft.net/texture/") {
                        return None;
                    }
                    Some(MojangCapeEntry {
                        id: c["id"].as_str().unwrap_or_default().to_string(),
                        state: c["state"].as_str().unwrap_or("INACTIVE").to_string(),
                        url: url.to_string(),
                        alias: c["alias"].as_str().unwrap_or("Cape").to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let active_skin = skins.iter().find(|s| s.state == "ACTIVE").or_else(|| skins.first());
    let skin_url = active_skin.map(|s| s.url.clone());
    let skin_variant = active_skin.map(|s| s.variant.clone());

    let expires_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() + expires_in)
        .unwrap_or(0)
        .to_string();

    Ok(MicrosoftAccount {
        gamertag,
        uuid,
        skin_url,
        skin_variant,
        skins: Some(skins),
        capes: Some(capes),
        owns_minecraft_java: true,
        expires_at,
    })
}

async fn fetch_profile_with_token(mc_token: &str) -> Result<MicrosoftAccount, String> {
    let client = reqwest::Client::new();
    let resp = client
        .get(MC_PROFILE_URL)
        .bearer_auth(mc_token)
        .send()
        .await
        .map_err(|e| format!("Failed loading Minecraft profile: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Minecraft profile request returned HTTP {}.", resp.status()));
    }
    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid Minecraft profile JSON: {e}"))?;
    parse_mojang_profile(&json, 86_400)
}

#[tauri::command]
pub async fn skins_fetch_profile() -> Result<MicrosoftAccount, String> {
    let token = get_mc_token()?;
    fetch_profile_with_token(&token).await
}

#[tauri::command]
pub async fn skins_upload_png(png_bytes: Vec<u8>, variant: String) -> Result<MicrosoftAccount, String> {
    validate_png_skin(&png_bytes)?;
    let token = get_mc_token()?;
    let norm_variant = if variant.eq_ignore_ascii_case("slim") {
        "slim"
    } else {
        "classic"
    };

    let part = reqwest::multipart::Part::bytes(png_bytes)
        .file_name("skin.png")
        .mime_str("image/png")
        .map_err(|e| format!("Failed building multipart upload: {e}"))?;

    let form = reqwest::multipart::Form::new()
        .text("variant", norm_variant.to_string())
        .part("file", part);

    let client = reqwest::Client::new();
    let resp = client
        .post(MC_SKINS_URL)
        .bearer_auth(&token)
        .multipart(form)
        .send()
        .await
        .map_err(|e| format!("Skin upload failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Mojang rejected skin upload with HTTP {}.", resp.status()));
    }

    fetch_profile_with_token(&token).await
}

#[tauri::command]
pub async fn skins_reset_active() -> Result<MicrosoftAccount, String> {
    let token = get_mc_token()?;
    let client = reqwest::Client::new();
    let resp = client
        .delete(MC_ACTIVE_SKIN_URL)
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| format!("Failed resetting skin: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Mojang rejected skin reset with HTTP {}.", resp.status()));
    }
    fetch_profile_with_token(&token).await
}

#[tauri::command]
pub async fn skins_set_active_cape(cape_id: Option<String>) -> Result<MicrosoftAccount, String> {
    let token = get_mc_token()?;
    let client = reqwest::Client::new();
    let resp = match cape_id {
        Some(id) if !id.trim().is_empty() => client
            .put(MC_ACTIVE_CAPE_URL)
            .bearer_auth(&token)
            .json(&serde_json::json!({ "capeId": id.trim() }))
            .send()
            .await
            .map_err(|e| format!("Failed equipping cape: {e}"))?,
        _ => client
            .delete(MC_ACTIVE_CAPE_URL)
            .bearer_auth(&token)
            .send()
            .await
            .map_err(|e| format!("Failed hiding cape: {e}"))?,
    };
    if !resp.status().is_success() {
        return Err(format!("Mojang rejected cape update with HTTP {}.", resp.status()));
    }
    fetch_profile_with_token(&token).await
}
