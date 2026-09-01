import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "fs";
import * as path from "node:path";

export type DumpHookSettings = {
  dumpsLocation?: string;
  excludeTables?: string[];
  schemas?: string[];
  recreate?: boolean;
  database: string;
  beforeRestore?: () => Promise<void>;
  afterRestore?: () => Promise<void>;
};

export class DumpHook {
  private recreatedDumps: string[] = [];

  public static readonly DEFAULT_SETTINGS = {
    dumpsLocation: "tmp/dump_hook",
    schemas: ["public"],
    excludeTables: [],
    recreate: false,
    beforeRestore: async () => {},
    afterRestore: async () => {}
  };
  private readonly settings: Required<DumpHookSettings>;

  constructor(settings: DumpHookSettings) {
    if (settings.recreate === undefined) {
      settings.recreate = process.env.DUMP_HOOK === "recreate";
    }
    this.settings = { ...DumpHook.DEFAULT_SETTINGS, ...settings };
  }

  async execute(fileName: string, callback: () => Promise<void>) {
    if (!existsSync(this.settings.dumpsLocation)) await this.createCacheDir();

    const filePath = path.join(this.settings.dumpsLocation, `${fileName}.dump`);
    if (this.toRecreate(filePath)) {
      rmSync(filePath, {});
      this.recreatedDumps.push(filePath);
    }

    if (existsSync(filePath)) {
      await this.settings.beforeRestore();
      await this.restore(filePath);
      await this.settings.afterRestore();
    } else {
      await callback();
      await this.dump(filePath);
    }
  }

  private async createCacheDir() {
    mkdirSync(this.settings.dumpsLocation, { recursive: true });
  }

  private async dump(filePath: string) {
    const args: string[] = [
      "-d",
      this.settings.database,
      "-a",
      "-x",
      "-O",
      "-f",
      filePath,
      "-Fc"
    ];
    for (const table of this.settings.excludeTables) {
      args.push("-T", table);
    }
    for (const schema of this.settings.schemas) {
      args.push("-n", schema);
    }
    execFileSync("pg_dump", args, { stdio: "inherit" });
  }

  private async restore(filePath: string) {
    execFileSync("pg_restore", ["-d", this.settings.database, filePath], {
      stdio: "inherit"
    });
  }

  private toRecreate(filePath: string) {
    return this.settings.recreate && !this.recreatedDumps.includes(filePath);
  }
}
