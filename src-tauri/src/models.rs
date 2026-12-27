use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MojangSkinEntry {
    pub id: String,
    pub state: String,
    pub url: String,
    pub variant: String,
    pub alias: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MojangCapeEntry {
    pub id: String,
    pub state: String,
    pub url: String,
    pub alias: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MicrosoftAccount {
    pub gamertag: String,
    pub uuid: String,
    pub skin_url: Option<String>,
    pub skin_variant: Option<String>,
    pub skins: Option<Vec<MojangSkinEntry>>,
    pub capes: Option<Vec<MojangCapeEntry>>,
    pub owns_minecraft_java: bool,
    pub expires_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCodeChallenge {
    pub user_code: String,
    pub verification_uri: String,
    pub device_code: String,
    pub interval: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolutionConfig {
    pub width: u32,
    pub height: u32,
    pub fullscreen: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledContentItem {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub project_type: String,
    pub version_id: String,
    pub version_number: String,
    pub file_name: String,
    pub download_url: String,
    pub sha512: Option<String>,
    #[serde(default)]
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchProgressEvent {
    pub stage: String,
    pub message: String,
    pub progress: u8,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchGameResult {
    pub pid: u32,
    pub game_dir: String,
    pub java_path: String,
    pub mc_version: String,
    pub loader: String,
    pub loader_version: String,
    pub loaded_mods: usize,
    pub loaded_shaders: usize,
    pub loaded_resource_packs: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameProfile {
    pub id: String,
    pub name: String,
    pub mc_version: String,
    pub loader: String,
    pub loader_version: String,
    pub ram_mb: u32,
    pub gc_preset: String,
    pub fps_preset: String,
    pub resolution: ResolutionConfig,
    pub extra_jvm_args: String,
    #[serde(default)]
    pub mods: Vec<InstalledContentItem>,
    #[serde(default)]
    pub shaders: Vec<InstalledContentItem>,
    #[serde(default)]
    pub resource_packs: Vec<InstalledContentItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourcePackVerificationReport {
    pub file_name: String,
    pub file_size_bytes: u64,
    pub sha512: String,
    pub sha512_matches_expected: Option<bool>,
    pub valid_zip_header: bool,
    pub has_pack_mcmeta: bool,
    pub has_pack_icon: bool,
    pub has_assets_folder: bool,
    pub pack_format: Option<i64>,
    pub expected_pack_format: Option<i64>,
    pub pack_description: Option<String>,
    pub compatibility: String,
    pub compatibility_note: String,
    pub entry_count: usize,
    pub namespaces: Vec<String>,
    pub unsafe_paths: Vec<String>,
    pub issues: Vec<String>,
    pub verified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalWorldSummary {
    pub world_name: String,
    pub size_bytes: u64,
    pub region_count: usize,
    pub has_level_dat: bool,
    pub last_modified: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldBackupRecord {
    pub id: String,
    pub profile_id: String,
    pub world_name: String,
    pub label: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub entry_count: usize,
    pub region_count: usize,
    pub has_level_dat: bool,
    pub has_nether: bool,
    pub has_end: bool,
    pub has_datapacks: bool,
    pub source: String,
    pub created_at: String,
    pub last_restored_at: Option<String>,
}
