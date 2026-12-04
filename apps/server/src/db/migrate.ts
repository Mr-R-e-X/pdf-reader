import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { resolve } from "node:path";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set");
}

const migrationClient = postgres(databaseUrl, { max: 1 });
const db = drizzle(migrationClient);

const migrationsFolder = resolve(import.meta.dir, "../../drizzle");

console.log(`Migrating with ${migrationsFolder}`);
await migrate(db, { migrationsFolder });
await migrationClient.end();
console.log("Migrations complete");
