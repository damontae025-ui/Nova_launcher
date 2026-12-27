use crate::models::{DeviceCodeChallenge, MicrosoftAccount};
use std::time::{SystemTime, UNIX_EPOCH};

const MS_DEVICE_CODE_URL: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode";
const MS_TOKEN_URL: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token";
const XBL_AUTH_URL: &str = "https://user.auth.xboxlive.com/user/authenticate";
const XSTS_AUTH_URL: &str = "https://xsts.auth.xboxlive.com/xsts/authorize";
const MC_LOGIN_URL: &str = "https://api.minecraftservices.com/authentication/login_with_xbox";
const MC_ENTITLEMENTS_URL: &str = "https://api.minecraftservices.com/entitlements/mcstore";
const MC_PROFILE_URL: &str = "https://api.minecraftservices.com/minecraft/profile";
const KEYRING_SERVICE: &str = "nova-launcher-microsoft";

fn is_valid_uuid(value: &str) -> bool {
    let parts: Vec<&str> = value.split('-').collect();
    if parts.len() != 5 {
        return false;
    }
    let expected = [8, 4, 4, 4, 12];
    parts
        .iter()
        .zip(expected.iter())
        .all(|(p, len)| p.len() == *len && p.chars().all(|c| c.is_ascii_hexdigit()))
}

fn format_ms_error(raw: &str, fallback: &str) -> String {
    let lower = raw.to_ascii_lowercase();
    if lower.contains("aadsts700016") {
        return "Microsoft could not find that Client ID. Verify MICROSOFT_CLIENT_ID is your Entra ID Application (client) ID UUID.".to_string();
    }
    if lower.contains("aadsts7000218") || lower.contains("aadsts70002") {
        return "Enable \"Allow public client flows\" under Authentication in your Entra ID app registration.".to_string();
    }
    if lower.contains("aadsts50194") {
        return "Configure your Entra ID app registration for \"Personal Microsoft accounts only\".".to_string();
    }
    let cleaned = raw.split("Trace ID:").next().unwrap_or(raw).trim();
    if cleaned.is_empty() {
        fallback.to_string()
    } else {
        cleaned.to_string()
    }
}

fn client_id() -> Result<String, String> {
    let raw = std::env::var("MICROSOFT_CLIENT_ID")
        .ok()
        .map(|v| v.trim().to_string())
        .unwrap_or_default();

    if raw.is_empty() {
        return Err(
            "MICROSOFT_CLIENT_ID environment variable is required for official Microsoft OAuth login."
                .to_string(),
        );
    }
    if !is_valid_uuid(&raw) {
        return Err(
            "MICROSOFT_CLIENT_ID must be your Entra ID Application (client) ID UUID (not a placeholder)."
                .to_string(),
        );
    }
    Ok(raw)
}

fn unix_plus_seconds(secs: u64) -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    (now + secs).to_string()
}

/// Starts the official Microsoft OAuth 2.0 Device Code flow.
/// No tokens or accounts are ever simulated.
#[tauri::command]
pub async fn auth_start_device_code() -> Result<DeviceCodeChallenge, String> {
    let cid = client_id()?;
    let client = reqwest::Client::new();
    let resp = client
        .post(MS_DEVICE_CODE_URL)
        .form(&[("client_id", cid.as_str()), ("scope", "XboxLive.signin offline_access")])
        .send()
        .await
        .map_err(|e| format!("Network error contacting Microsoft: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_json: serde_json::Value = resp.json().await.unwrap_or_default();
        let desc = err_json["error_description"].as_str().unwrap_or("");
        return Err(format_ms_error(
            desc,
            &format!("Microsoft rejected device-code request with HTTP {status}"),
        ));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid Microsoft device-code response: {e}"))?;

    Ok(DeviceCodeChallenge {
        user_code: json["user_code"].as_str().unwrap_or_default().to_string(),
        verification_uri: json["verification_uri"].as_str().unwrap_or_default().to_string(),
        device_code: json["device_code"].as_str().unwrap_or_default().to_string(),
        interval: json["interval"].as_u64().unwrap_or(5),
    })
}

/// Completes the official Microsoft -> Xbox Live -> XSTS -> Minecraft Services
/// -> Ownership Entitlements -> Profile exchange and persists the refresh token
/// inside the OS keychain.
#[tauri::command]
pub async fn auth_poll_device_code(device_code: String) -> Result<MicrosoftAccount, String> {
    let cid = client_id()?;
    let client = reqwest::Client::new();

    // 1. Exchange device code for Microsoft OAuth access token
    let token_resp = client
        .post(MS_TOKEN_URL)
        .form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("client_id", cid.as_str()),
            ("device_code", device_code.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Failed contacting Microsoft token endpoint: {e}"))?;

    let token_json: serde_json::Value = token_resp
        .json()
        .await
        .map_err(|e| format!("Invalid Microsoft token response: {e}"))?;

    if let Some(err_code) = token_json["error"].as_str() {
        return match err_code {
            "authorization_pending" => Err("PENDING".to_string()),
            "slow_down" => Err("SLOW_DOWN".to_string()),
            "authorization_declined" => Err("Sign-in was declined on Microsoft.".to_string()),
            "expired_token" => Err("Device code expired. Please request a new code.".to_string()),
            _ => Err(format_ms_error(
                token_json["error_description"].as_str().unwrap_or(""),
                "Microsoft sign-in failed.",
            )),
        };
    }

    let ms_access = token_json["access_token"]
        .as_str()
        .ok_or_else(|| "Microsoft did not return an access token.".to_string())?;

    if let Some(refresh) = token_json["refresh_token"].as_str() {
        if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, "default") {
            let _ = entry.set_password(refresh);
        }
    }

    // 2. Authenticate with Xbox Live
    let xbl_json: serde_json::Value = client
        .post(XBL_AUTH_URL)
        .json(&serde_json::json!({
            "Properties": {
                "AuthMethod": "RPS",
                "SiteName": "user.auth.xboxlive.com",
                "RpsTicket": format!("d={ms_access}")
            },
            "RelyingParty": "http://auth.xboxlive.com",
            "TokenType": "JWT"
        }))
        .send()
        .await
        .map_err(|e| format!("Xbox Live request failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid Xbox Live response: {e}"))?;

    let xbl_token = xbl_json["Token"]
        .as_str()
        .ok_or_else(|| "Xbox Live token missing. Verify this account has an Xbox profile.".to_string())?;
    let user_hash = xbl_json["DisplayClaims"]["xui"][0]["uhs"]
        .as_str()
        .ok_or_else(|| "Xbox Live user hash missing.".to_string())?;

    // 3. Exchange for XSTS security token
    let xsts_json: serde_json::Value = client
        .post(XSTS_AUTH_URL)
        .json(&serde_json::json!({
            "Properties": {
                "SandboxId": "RETAIL",
                "UserTokens": [xbl_token]
            },
            "RelyingParty": "rp://api.minecraftservices.com/",
            "TokenType": "JWT"
        }))
        .send()
        .await
        .map_err(|e| format!("XSTS request failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid XSTS response: {e}"))?;

    let xsts_token = xsts_json["Token"]
        .as_str()
        .ok_or_else(|| "XSTS authorization rejected.".to_string())?;

    // 4. Exchange XSTS token for Minecraft Services access token
    let mc_json: serde_json::Value = client
        .post(MC_LOGIN_URL)
        .json(&serde_json::json!({
            "identityToken": format!("XBL3.0 x={user_hash};{xsts_token}")
        }))
        .send()
        .await
        .map_err(|e| format!("Minecraft Services login failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid Minecraft Services login response: {e}"))?;

    let mc_access = mc_json["access_token"]
        .as_str()
        .ok_or_else(|| "Minecraft access token missing.".to_string())?;
    let expires_in = mc_json["expires_in"].as_u64().unwrap_or(86_400);

    // 5. Verify official Minecraft Java Edition ownership
    let ent_json: serde_json::Value = client
        .get(MC_ENTITLEMENTS_URL)
        .bearer_auth(mc_access)
        .send()
        .await
        .map_err(|e| format!("Failed checking Minecraft ownership: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid entitlements response: {e}"))?;

    let owns_java = ent_json["items"]
        .as_array()
        .map(|items| {
            items.iter().any(|item| {
                matches!(
                    item["name"].as_str(),
                    Some("product_minecraft") | Some("game_minecraft")
                )
            })
        })
        .unwrap_or(false);

    if !owns_java {
        return Err("This Microsoft account does not own Minecraft: Java Edition.".to_string());
    }

    // 6. Fetch player profile (including skins & capes)
    let profile_json: serde_json::Value = client
        .get(MC_PROFILE_URL)
        .bearer_auth(mc_access)
        .send()
        .await
        .map_err(|e| format!("Failed loading Minecraft profile: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid Minecraft profile response: {e}"))?;

    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, "mc_access_token") {
        let _ = entry.set_password(mc_access);
    }

    let mut account = crate::commands::skins::parse_mojang_profile(&profile_json, expires_in)?;
    account.expires_at = unix_plus_seconds(expires_in);
    Ok(account)
}

#[tauri::command]
pub fn auth_sign_out() -> Result<(), String> {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, "default") {
        let _ = entry.delete_credential();
    }
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, "mc_access_token") {
        let _ = entry.delete_credential();
    }
    Ok(())
}
