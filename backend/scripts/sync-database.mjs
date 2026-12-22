#!/usr/bin/env node
/**
 * Prowider database sync.
 *
 * The canonical database project lives in ../database/prisma (schema, seed and
 * SQL migrations). Prisma CLI expects its project next to backend/node_modules,
 * so this script mirrors the canonical files into backend/prisma before any
 * Prisma command runs. This keeps a single source of truth and prevents schema
 * drift between the "database" and "backend" folders.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const backendDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = resolve(backendDir, "..", "database", "prisma");
const targetDir = join(backendDir, "prisma");

const files = ["schema.prisma", "seed.ts"];

if (!existsSync(sourceDir)) {
  // Vercel may build a service from its own directory. The committed Prisma
  // mirror supplies the same schema and migrations in that build context.
  if (process.env.VERCEL && files.every((file) => existsSync(join(targetDir, file))) &&
      existsSync(join(targetDir, "migrations"))) {
    console.log("[db:sync] Using committed Prisma mirror for the Vercel service build.");
    process.exit(0);
  }
  console.error(`[db:sync] Canonical database folder not found: ${sourceDir}`);
  process.exit(1);
}

mkdirSync(targetDir, { recursive: true });

for (const file of files) {
  const source = join(sourceDir, file);
  if (!existsSync(source)) {
    console.error(`[db:sync] Missing required file: ${source}`);
    process.exit(1);
  }
  cpSync(source, join(targetDir, file));
  console.log(`[db:sync] ${file} -> backend/prisma/${file}`);
}

const sourceMigrations = join(sourceDir, "migrations");
const targetMigrations = join(targetDir, "migrations");

if (existsSync(sourceMigrations)) {
  // Replace the mirrored migrations directory so deleted/renamed migrations do
  // not linger. The canonical database/prisma/migrations is never modified.
  rmSync(targetMigrations, { recursive: true, force: true });
  cpSync(sourceMigrations, targetMigrations, { recursive: true });
  const count = readdirSync(targetMigrations, { withFileTypes: true }).filter((entry) =>
    entry.isDirectory()
  ).length;
  console.log(`[db:sync] migrations -> backend/prisma/migrations (${count} applied migrations)`);
}

console.log("[db:sync] Database mirror is up to date.");
