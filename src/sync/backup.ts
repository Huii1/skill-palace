import { existsSync } from "node:fs";
import { cp, lstat, mkdir, readdir, readFile, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { getPalacePaths } from "../core/paths.js";
import { atomicWriteJson, ensurePalaceDirs } from "../core/store.js";
import type { BackupEntry, BackupManifest, ClientId } from "../core/types.js";

function formatBackupId(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

export class BackupRecorder {
  readonly id: string;
  readonly dir: string;
  private readonly entries: BackupEntry[] = [];
  private readonly reason: string;
  private readonly clients: ClientId[];
  private seq = 0;

  constructor(reason: string, clients: ClientId[]) {
    this.id = `${formatBackupId()}-${Math.random().toString(36).slice(2, 6)}`;
    this.dir = join(getPalacePaths().backupsDir, this.id);
    this.reason = reason;
    this.clients = clients;
  }

  async backupFile(client: ClientId | "shared", originalPath: string): Promise<void> {
    await mkdir(join(this.dir, "files"), { recursive: true });
    this.seq += 1;
    const existed = existsSync(originalPath);
    const backupPath = join(this.dir, "files", `${this.seq}-${client}-${basename(originalPath)}`);
    if (existed) {
      await cp(originalPath, backupPath, { force: true });
    }
    this.entries.push({
      kind: "file",
      client,
      originalPath,
      backupPath,
      existed
    });
  }

  async backupSkillDir(
    client: ClientId | "shared",
    originalPath: string,
    movedToVault?: string
  ): Promise<void> {
    await mkdir(join(this.dir, "skills"), { recursive: true });
    this.seq += 1;
    const existed = existsSync(originalPath);
    const backupPath = join(this.dir, "skills", `${this.seq}-${client}-${basename(originalPath)}`);
    let symlinkTarget: string | undefined;
    if (existed) {
      const lst = await lstat(originalPath).catch(() => null);
      if (lst?.isSymbolicLink()) {
        symlinkTarget = await readlink(originalPath).catch(() => undefined);
      } else {
        await cp(originalPath, backupPath, { recursive: true, dereference: true, force: true });
      }
    }
    this.entries.push({
      kind: "skill-dir",
      client,
      originalPath,
      backupPath,
      existed,
      movedToVault,
      ...(symlinkTarget ? { symlinkTarget } : {})
    });
  }

  async finalize(): Promise<BackupManifest> {
    await ensurePalaceDirs();
    const manifest: BackupManifest = {
      id: this.id,
      createdAt: new Date().toISOString(),
      reason: this.reason,
      clients: this.clients,
      entries: this.entries
    };
    await atomicWriteJson(join(this.dir, "manifest.json"), manifest);
    return manifest;
  }
}

export async function listBackups(): Promise<BackupManifest[]> {
  const dir = getPalacePaths().backupsDir;
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const manifests: BackupManifest[] = [];

  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const mp = join(dir, ent.name, "manifest.json");
    if (!existsSync(mp)) continue;
    try {
      const m = JSON.parse(await readFile(mp, "utf8")) as BackupManifest;
      manifests.push(m);
    } catch {
      // skip corrupt manifest
    }
  }

  manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return manifests;
}

export async function restoreBackup(backupId?: string): Promise<{
  manifest: BackupManifest;
  restoredFiles: number;
  restoredSkills: number;
}> {
  const backups = await listBackups();
  if (backups.length === 0) {
    throw new Error("No SkillPalace backups found to restore.");
  }
  const target = backupId ? backups.find((b) => b.id === backupId) : backups[0];
  if (!target) {
    throw new Error(`Backup "${backupId}" not found.`);
  }

  let restoredFiles = 0;
  let restoredSkills = 0;

  // Restore in reverse order so earlier states win if multiple entries touched same path
  for (const entry of [...target.entries].reverse()) {
    if (entry.kind === "file") {
      if (entry.existed && existsSync(entry.backupPath)) {
        await mkdir(dirname(entry.originalPath), { recursive: true });
        const content = await readFile(entry.backupPath);
        await writeFile(entry.originalPath, content);
        restoredFiles += 1;
      } else if (!entry.existed && existsSync(entry.originalPath)) {
        await rm(entry.originalPath, { force: true });
        restoredFiles += 1;
      }
    } else if (entry.kind === "skill-dir") {
      if (entry.existed && entry.symlinkTarget) {
        await mkdir(dirname(entry.originalPath), { recursive: true });
        if (!existsSync(entry.originalPath)) {
          await symlink(
            entry.symlinkTarget,
            entry.originalPath,
            process.platform === "win32" ? "junction" : "dir"
          );
        }
        restoredSkills += 1;
      } else if (entry.existed && existsSync(entry.backupPath)) {
        await mkdir(dirname(entry.originalPath), { recursive: true });
        await cp(entry.backupPath, entry.originalPath, { recursive: true, force: true });
        restoredSkills += 1;
      }
    }
  }

  return {
    manifest: target,
    restoredFiles,
    restoredSkills
  };
}
