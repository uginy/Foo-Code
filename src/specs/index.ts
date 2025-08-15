/**
 * Barrel exports for the Specs module
 *
 * This file re-exports the public surface of the `src/specs` implementation
 * so other parts of the extension can import from "src/specs".
 *
 * Keep this file minimal: re-export functions/classes/types implemented in
 * the module files (store, generator, hooks, tree provider, commands).
 */

export * from "./store";
export * from "./generator";
export * from "./hooks";
export * from "./SpecsTreeDataProvider";
export * from "./commands/specsCommands";

// Optionally export prompts/schema helpers (if consumers need direct access).
// Uncomment if you want to allow imports like `import { specSchema } from 'src/specs'`.
// export * from "./schema/spec.schema.json"
// export * from "./schema/tasks.schema.json"
