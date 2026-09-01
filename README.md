# dump_hook.ts

<a href="https://www.npmjs.com/package/dump_hook.ts"><img src="https://img.shields.io/npm/v/dump_hook.ts.svg?style=flat" /></a>

A TypeScript library that caches database state during test execution. Create dumps once and restore them instantly to speed up your e2e and acceptance tests.

This is a TypeScript port of [dump_hook](https://github.com/alvir/dump_hook) Ruby gem.

## Why?

End-to-end tests often require complex data setup — creating users, filling forms, navigating through pages. These operations are slow and repetitive. `dump_hook.ts` solves this by:

1. **First run**: Executing your setup actions and creating a database dump
2. **Subsequent runs**: Restoring the dump instantly, skipping all setup actions

This can reduce test preparation time from minutes to milliseconds.

## Installation

```bash
npm install dump_hook.ts
```

**Prerequisites**: PostgreSQL with `pg_dump` and `pg_restore` commands available in your PATH.

## Usage

```typescript
import { DumpHook } from "dump_hook.ts";

const dumpHook = new DumpHook({
  database: "your_test_database"
});

// In your test setup
await dumpHook.execute("user_data", async () => {
  // These actions run only once, then the result is cached
  await createUser("John Doe");
  await createUser("Jane Smith");
  await createProject("My Project");
});

// Your test runs with the data already in place
```

### Playwright Example

```typescript
import { test, expect } from "@playwright/test";
import { DumpHook } from "dump_hook.ts";

const dumpHook = new DumpHook({
  database: process.env.DATABASE_URL!,
  excludeTables: ["_prisma_migrations"]
});

test.describe("Items Management", () => {
  test.beforeEach(async ({ page }) => {
    await dumpHook.execute("items_list", async () => {
      // Create 10 items through UI - runs only once
      for (const title of ["First", "Second", "Third" /* ... */]) {
        await page.goto("/");
        await page.getByPlaceholder("Title").fill(title);
        await page.getByRole("button", { name: "Add" }).click();
      }
    });
  });

  test("displays items correctly", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("list")).toContainText("First");
  });
});
```

### Playwright with Fixtures

For cleaner test code, create a custom fixture:

```typescript
// fixtures.ts
import { test as base } from "@playwright/test";
import { DumpHook } from "dump_hook.ts";

const dumpHook = new DumpHook({
  database: process.env.DATABASE_URL!,
  excludeTables: ["_prisma_migrations"]
});

export const test = base.extend<{
  withDump: (name: string, setup: () => Promise<void>) => Promise<void>;
}>({
  withDump: async ({}, use) => {
    await use(async (name: string, setup: () => Promise<void>) => {
      await dumpHook.execute(name, setup);
    });
  }
});

export { expect } from "@playwright/test";
```

```typescript
// app.spec.ts
import { test, expect } from "./fixtures";

test.describe("Dashboard", () => {
  test.beforeEach(async ({ page, withDump }) => {
    await withDump("dashboard_data", async () => {
      await page.goto("/admin");
      await page.getByRole("button", { name: "Create User" }).click();
      await page.getByLabel("Name").fill("Admin");
      await page.getByRole("button", { name: "Save" }).click();
    });
  });

  test("shows user in list", async ({ page }) => {
    await page.goto("/admin/users");
    await expect(page.getByRole("cell", { name: "Admin" })).toBeVisible();
  });
});
```

## Configuration

```typescript
const dumpHook = new DumpHook({
  // Required: database connection string or name
  database: process.env.DATABASE_URL!,

  // Optional: where to store dump files (default: "tmp/dump_hook")
  dumpsLocation: "tmp/dump_hook",

  // Optional: tables to exclude from dumps (default: [])
  excludeTables: ["_prisma_migrations", "schema_migrations"],

  // Optional: schemas to include (default: ["public"])
  schemas: ["public"],

  // Optional: force recreate dumps in current session (default: false)
  recreate: false,

  // Optional: clean application tables before pg_restore
  beforeRestore: async () => {
    await truncateApplicationTables();
  },

  // Optional: refresh data that must not age in a cached dump
  afterRestore: async () => {
    await refreshTestSessions();
  }
});
```

### Options

| Option          | Type                  | Default           | Description                          |
| --------------- | --------------------- | ----------------- | ------------------------------------ |
| `database`      | `string`              | _required_        | Database name or connection URL      |
| `dumpsLocation` | `string`              | `"tmp/dump_hook"` | Directory for dump files             |
| `excludeTables` | `string[]`            | `[]`              | Tables to exclude from dumps         |
| `schemas`       | `string[]`            | `["public"]`      | Schemas to include in dumps          |
| `recreate`      | `boolean`             | `false`           | Force recreate all dumps             |
| `beforeRestore` | `() => Promise<void>` | no-op             | Runs immediately before `pg_restore` |
| `afterRestore`  | `() => Promise<void>` | no-op             | Runs immediately after `pg_restore`  |

### Restore Hooks

`pg_dump --data-only` does not remove existing rows. Use `beforeRestore` to
truncate the tables that belong to the fixture, then use `afterRestore` for
values that should be fresh on every run, such as test-session expiry times.

Connection URLs are passed as an argument to PostgreSQL client commands, not
through a shell. URLs and database names containing shell-special characters are
supported.

## Recreating Dumps

When you change the setup logic inside `execute()`, you need to recreate the dumps. There are two ways:

### 1. Environment Variable

```bash
DUMP_HOOK=recreate npm test
```

### 2. Configuration Option

```typescript
const dumpHook = new DumpHook({
  database: "my_database",
  recreate: true
});
```

### 3. Delete Dump Files

```bash
rm -rf tmp/dump_hook
```

## Important Notes

⚠️ **Cleanup before restore**: Data-only dumps do not remove existing rows. Use
`beforeRestore` to clean the tables included in the fixture; excluded tables are
left untouched.

⚠️ **No transactions**: Don't use database transactions that wrap your test setup, as `dump_hook` won't be able to capture the data.

⚠️ **PostgreSQL only**: Currently supports PostgreSQL. MySQL support is planned.

## How It Works

```
First test run:
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│  Check if dump  │ No  │  Execute setup  │     │  Create dump    │
│  file exists    │────▶│  callback       │────▶│  with pg_dump   │
└─────────────────┘     └─────────────────┘     └─────────────────┘

Subsequent runs:
┌─────────────────┐     ┌─────────────────┐
│  Check if dump  │ Yes │  Restore dump   │
│  file exists    │────▶│  with pg_restore│
└─────────────────┘     └─────────────────┘
```

## License

MIT © [Alexander Ryazantsev](https://github.com/alvir)

## See Also

- [dump_hook](https://github.com/alvir/dump_hook) - Ruby version of this library
