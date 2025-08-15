import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import Ajv, { ValidateFunction } from "ajv";

const loadJson = (p: string) => {
	const raw = fs.readFileSync(p, "utf8");
	return JSON.parse(raw);
};

describe("Specs & Tasks JSON Schemas", () => {
	const schemaDir = path.resolve(__dirname, "..", "schema");
	const specSchemaPath = path.join(schemaDir, "spec.schema.json");
	const tasksSchemaPath = path.join(schemaDir, "tasks.schema.json");

	let ajv: Ajv;
	let compile: (schema: any) => ValidateFunction;

	beforeAll(() => {
		ajv = new Ajv({ allErrors: true, strict: false });
		compile = (schema: any) => ajv.compile(schema);
	});

	it("loads spec.schema.json and compiles it", () => {
		const specSchema = loadJson(specSchemaPath);
		const validate = compile(specSchema);
		expect(typeof validate).toBe("function");
	});

	it("loads tasks.schema.json and compiles it", () => {
		const tasksSchema = loadJson(tasksSchemaPath);
		const validate = compile(tasksSchema);
		expect(typeof validate).toBe("function");
	});

	it("validates example workspace spec against spec.schema.json", () => {
		const specSchema = loadJson(specSchemaPath);
		const validate = compile(specSchema);

		// Example spec placed in workspace samples
		const exampleSpecPath = path.resolve(
			process.cwd(),
			".roocode",
			"specs",
			"001-example.spec.json",
		);
		expect(fs.existsSync(exampleSpecPath)).toBe(true);

		const exampleSpec = loadJson(exampleSpecPath);
		const valid = validate(exampleSpec);

		if (!valid) {
			// Provide helpful debug info in case of failure
			// eslint-disable-next-line no-console
			console.error("Spec schema validation errors:", validate.errors);
		}
		expect(valid).toBe(true);
	});

	it("validates a well-formed tasks array against tasks.schema.json", () => {
		const tasksSchema = loadJson(tasksSchemaPath);
		const validate = compile(tasksSchema);

		const tasksExample = [
			{
				id: "t1",
				title: "Implement autosave scheduler",
				description:
					"Add background scheduler for autosave every 5s. Debounce rapid edits.",
				status: "todo",
				source: { specId: "spec-001", requirementId: "r1" },
				createdAt: "2025-08-15T12:10:00Z",
			},
			{
				id: "t2",
				title: "Add autosave setting",
				description:
					"Expose `editor.autosave.enabled` in settings with default true.",
				status: "todo",
				source: { specId: "spec-001", requirementId: "r2" },
				createdAt: "2025-08-15T12:15:00Z",
			},
		];

		const valid = validate(tasksExample);
		if (!valid) {
			// eslint-disable-next-line no-console
			console.error("Tasks schema validation errors:", validate.errors);
		}
		expect(valid).toBe(true);
	});

	it("rejects an invalid task (missing required fields) against tasks.schema.json", () => {
		const tasksSchema = loadJson(tasksSchemaPath);
		const validate = compile(tasksSchema);

		const invalidTask = [
			{
				// missing id
				title: "Task without id",
				status: "todo",
				source: { specId: "spec-001" },
			},
		];

		const valid = validate(invalidTask);
		expect(valid).toBe(false);
		expect(Array.isArray(validate.errors)).toBe(true);
	});

	// Sanity check: spec file must include requirements array and each requirement must have id/title
	it("example spec contains requirements with ids and titles", () => {
		const exampleSpecPath = path.resolve(
			process.cwd(),
			".roocode",
			"specs",
			"001-example.spec.json",
		);
		const exampleSpec = loadJson(exampleSpecPath);
		expect(Array.isArray(exampleSpec.requirements)).toBe(true);
		for (const req of exampleSpec.requirements) {
			expect(typeof req.id).toBe("string");
			expect(req.id.length).toBeGreaterThan(0);
			expect(typeof req.title).toBe("string");
			expect(req.title.length).toBeGreaterThan(0);
		}
	});
});
