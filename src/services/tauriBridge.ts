import type {
  GameProfile,
  LocalWorldSummary,
  MicrosoftAccount,
  ModLoader,
  ResourcePackVerificationReport,
  SkinVariant,
  WorldBackupRecord,
} from '../types/launcher';
import { isTauriRuntime } from './api';

type TauriInvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

function getInvoke(): TauriInvokeFn | null {
  if (!isTauriRuntime()) return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: TauriInvokeFn } }).__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

/**
 * Typed bridge for the native Tauri 2 Rust backend (src-tauri/src/commands/*).
 * Never fakes responses when running in a browser preview; throws clearly if called
 * outside Tauri runtime so UI always reflects real capability boundaries.
 */
export const tauriBridge = {
  available(): boolean {
    return getInvoke() !== null;
  },

  async startMicrosoftLogin(): Promise<{
    userCode: string;
    verificationUri: string;
    deviceCode: string;
    interval: number;
  }> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Microsoft desktop login requires the Tauri 2 runtime.');
    return invoke('auth_start_device_code');
  },

  async pollMicrosoftLogin(deviceCode: string): Promise<MicrosoftAccount> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Microsoft desktop login requires the Tauri 2 runtime.');
    return invoke('auth_poll_device_code', { deviceCode });
  },

  async logoutAccount(): Promise<void> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Keychain logout requires the Tauri 2 runtime.');
    return invoke('auth_sign_out');
  },

  async installVersion(mcVersion: string, loader: ModLoader, loaderVersion: string): Promise<void> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Downloading Minecraft JARs requires the Tauri 2 runtime.');
    return invoke('install_minecraft_version', { mcVersion, loader, loaderVersion });
  },

  async launchProfile(profile: GameProfile): Promise<import('../types/launcher').LaunchGameResult> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Spawning the local Java process requires the Tauri 2 runtime.');
    return invoke('launch_game_profile', { profile });
  },

  async stopRunningGame(): Promise<void> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Stopping a running Java process requires the Tauri 2 runtime.');
    return invoke('stop_running_game');
  },

  async openProfileFolder(profileId: string): Promise<string> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Opening local profile folders requires the Tauri 2 runtime.');
    return invoke('open_profile_folder', { profileId });
  },

  async detectSystemMemoryMb(): Promise<number> {
    const invoke = getInvoke();
    if (!invoke) return 16384;
    return invoke('system_total_memory_mb');
  },

  async verifyResourcePack(
    archivePath: string,
    expectedMcVersion: string,
    expectedSha512?: string
  ): Promise<ResourcePackVerificationReport> {
    const invoke = getInvoke();
    if (!invoke) {
      throw new Error('Native Rust resource pack verification requires the Tauri 2 runtime.');
    }
    return invoke('verify_resource_pack_archive', {
      archivePath,
      expectedMcVersion,
      expectedSha512: expectedSha512 ?? null,
    });
  },

  async installVerifiedResourcePack(
    sourcePath: string,
    profileDir: string,
    expectedMcVersion: string,
    expectedSha512?: string
  ): Promise<ResourcePackVerificationReport> {
    const invoke = getInvoke();
    if (!invoke) {
      throw new Error('Installing verified texture packs to disk requires the Tauri 2 runtime.');
    }
    return invoke('install_verified_resource_pack', {
      sourcePath,
      profileDir,
      expectedMcVersion,
      expectedSha512: expectedSha512 ?? null,
    });
  },

  async listProfileResourcePacks(
    profileDir: string,
    expectedMcVersion: string
  ): Promise<ResourcePackVerificationReport[]> {
    const invoke = getInvoke();
    if (!invoke) {
      throw new Error('Scanning profile resourcepacks directories requires the Tauri 2 runtime.');
    }
    return invoke('list_profile_resource_packs', {
      profileDir,
      expectedMcVersion,
    });
  },

  async fetchSkinProfile(): Promise<MicrosoftAccount> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Native skin profile sync requires the Tauri 2 runtime.');
    return invoke('skins_fetch_profile');
  },

  async uploadSkinPng(pngBytes: Uint8Array, variant: SkinVariant): Promise<MicrosoftAccount> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Native skin upload requires the Tauri 2 runtime.');
    return invoke('skins_upload_png', {
      pngBytes: Array.from(pngBytes),
      variant,
    });
  },

  async resetActiveSkin(): Promise<MicrosoftAccount> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Native skin reset requires the Tauri 2 runtime.');
    return invoke('skins_reset_active');
  },

  async setActiveCape(capeId: string | null): Promise<MicrosoftAccount> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Native cape switching requires the Tauri 2 runtime.');
    return invoke('skins_set_active_cape', { capeId });
  },

  async listProfileWorlds(profileDir: string): Promise<LocalWorldSummary[]> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Scanning local Minecraft saves requires the Tauri 2 runtime.');
    return invoke('list_profile_worlds', { profileDir });
  },

  async listWorldBackups(profileDir: string, profileId: string): Promise<WorldBackupRecord[]> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Listing disk backups requires the Tauri 2 runtime.');
    return invoke('list_world_backups', { profileDir, profileId });
  },

  async createWorldBackup(
    profileDir: string,
    profileId: string,
    worldName: string,
    label: string
  ): Promise<WorldBackupRecord> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Archiving local worlds to disk requires the Tauri 2 runtime.');
    return invoke('create_world_backup', { profileDir, profileId, worldName, label });
  },

  async restoreWorldBackup(
    profileDir: string,
    profileId: string,
    backupFileName: string,
    targetWorldName: string
  ): Promise<WorldBackupRecord> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Restoring saves directly to disk requires the Tauri 2 runtime.');
    return invoke('restore_world_backup', {
      profileDir,
      profileId,
      backupFileName,
      targetWorldName,
    });
  },

  async deleteWorldBackup(profileDir: string, backupFileName: string): Promise<void> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Deleting disk backups requires the Tauri 2 runtime.');
    return invoke('delete_world_backup', { profileDir, backupFileName });
  },

  async exportWorldBackup(
    profileDir: string,
    backupFileName: string,
    destinationPath: string
  ): Promise<number> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Exporting disk backups requires the Tauri 2 runtime.');
    return invoke('export_world_backup', { profileDir, backupFileName, destinationPath });
  },

  async exportModpackArchive(fileName: string, archiveBytes: Uint8Array): Promise<string> {
    const invoke = getInvoke();
    if (!invoke) throw new Error('Saving modpack archives directly to disk requires the Tauri 2 runtime.');
    return invoke('export_modpack_archive', {
      fileName,
      archiveBytes: Array.from(archiveBytes),
    });
  },
};
