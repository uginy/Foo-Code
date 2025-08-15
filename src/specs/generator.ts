/**
 * src/specs/generator.ts
 *
 * Minimal generator skeleton for Specs -> Tasks pipeline.
 * - Composes prompt from steering rules, system prompt, trimmed spec summary and user instruction.
 * - Uses an injected ApiHandler if available; otherwise falls back to a local mock generator.
 * - Performs a lightweight validation of the returned tasks (ensures required fields).
 *
 * This implementation intentionally keeps dependencies small (no AJV) and provides
 * a deterministic mock so CI/tests can run without external LLM keys.
 */

import type { Spec } from "./store";

export type GeneratorOptions = {
	// Optional handler object that exposes `createMessage(systemPrompt, messages, metadata?)`
	// The shape is similar to ApiHandler used elsewhere in the project.
	apiHandler?: any;

	// Steering object (workspace steering rules) - may be string or structured
	steering?: any;

	// Optional system prompt override
	systemPrompt?: string;

	// If true, the generator must not include full source code in prompts
	neverSendCode?: boolean;

	// Maximum number of retries for validation failures
	maxRetries?: number;

	// Additional constraints (maxTasks etc.)
	constraints?: {
		maxTasks?: number;
		minTasks?: number;
		trimSpecContextToCharacters?: number;
	};
};

/**
 * Lightweight Task shape used for validation and generation.
 */
export type Task = {
	id: string;
	title: string;
	description?: string;
	status: "todo" | "in-progress" | "done";
	source: {
		specId: string;
		requirementId?: string;
	};
	assignees?: string[];
	estimate?: string;
	labels?: string[];
	metadata?: Record<string, any>;
	createdAt?: string;
	updatedAt?: string;
};

/**
 * Utility: sanitize text by removing likely code blocks and trimming length.
 */
function sanitizeSpecText(
	input = "",
	neverSendCode = true,
	maxChars = 1200,
): string {
	let s = String(input || "");

	// Remove fenced code blocks ```...```
	s = s.replace(/```[\s\S]*?```/g, "[removed code block]");
	// Remove inline code `...`
	s = s.replace(/`([^`]+)`/g, "[inline code removed]");
	// Optionally, remove long contiguous lines that look like patches
	if (neverSendCode) {
		s = s.replace(/(^|\n) {4,}.*(\n|$)/g, "\n[code removed]\n");
	}

	// Collapse whitespace and trim
	s = s.replace(/\s+/g, " ").trim();

	if (s.length > maxChars) {
		return s.slice(0, maxChars - 3) + "...";
	}
	return s;
}

/**
 * Build a short summary from a spec (requirements only by default).
 */
export function buildSpecSummary(
	spec: Spec,
	opts: Partial<GeneratorOptions> = {},
): string {
	const neverSendCode = Boolean(opts.neverSendCode);
	const maxChars = opts.constraints?.trimSpecContextToCharacters ?? 1200;

	const parts: string[] = [];
	if (spec.title) parts.push(`${spec.title} (${spec.id})`);
	if (spec.description)
		parts.push(
			sanitizeSpecText(
				spec.description,
				neverSendCode,
				Math.floor(maxChars / 4),
			),
		);

	// Summarize requirements (id + title + short desc)
	if (Array.isArray(spec.requirements)) {
		const reqLines = spec.requirements.map((r) => {
			const desc = r.description
				? ` — ${sanitizeSpecText(r.description, neverSendCode, 240)}`
				: "";
			return `${r.id}: ${r.title}${desc}`;
		});
		parts.push("Requirements:");
		// limit number of requirements included to avoid huge prompts
		const maxReqs = 20;
		parts.push(...reqLines.slice(0, maxReqs));
		if (reqLines.length > maxReqs)
			parts.push(`...and ${reqLines.length - maxReqs} more requirements`);
	}

	const joined = parts.join("\n");
	return sanitizeSpecText(joined, neverSendCode, maxChars);
}

/**
 * Compose final prompt according to order:
 * steeringRules + systemPrompt + specSummary + instruction (+ constraints hint)
 */
export function composePrompt(params: {
	steering?: any;
	systemPrompt?: string;
	specSummary: string;
	instruction: string;
	constraints?: GeneratorOptions["constraints"];
	neverSendCode?: boolean;
}): string {
	const lines: string[] = [];

	// steering can be array or object; render to human readable text
	if (params.steering) {
		if (typeof params.steering === "string") {
			lines.push("Steering rules:\n" + params.steering);
		} else if (Array.isArray(params.steering)) {
			lines.push("Steering rules:\n" + params.steering.join("\n"));
		} else if (typeof params.steering === "object") {
			// Prefer explicit rules array if present
			const rules =
				params.steering.rules && Array.isArray(params.steering.rules)
					? params.steering.rules
					: Object.entries(params.steering || {}).map(
							([k, v]) => `${k}: ${JSON.stringify(v)}`,
						);
			lines.push("Steering rules:\n" + rules.join("\n"));
		}
	}

	if (params.systemPrompt) {
		lines.push("SYSTEM: " + params.systemPrompt);
	}

	lines.push("SPEC SUMMARY:\n" + params.specSummary);

	const instruction =
		params.instruction ||
		"Generate implementation tasks for the given spec requirements.";
	lines.push("INSTRUCTION:\n" + instruction);

	// Constraints hint
	if (params.constraints) {
		const c = params.constraints;
		const hints: string[] = [];
		if (c.maxTasks) hints.push(`Max tasks: ${c.maxTasks}`);
		if (c.minTasks) hints.push(`Min tasks: ${c.minTasks}`);
		if (c.trimSpecContextToCharacters)
			hints.push(`Trim spec context to ${c.trimSpecContextToCharacters} chars`);
		if (hints.length > 0) lines.push("CONSTRAINTS: " + hints.join("; "));
	}

	// privacy hint
	if (params.neverSendCode) {
		lines.push(
			"PRIVACY: Do not include source code, large diffs, or proprietary file contents in your response.",
		);
	}

	// final instruction to output JSON only
	lines.push(
		'OUTPUT: Return ONLY a JSON array of task objects matching the agreed schema. If unable, return a JSON error object: { "error": "validation_failed", "details": "..." }',
	);

	return lines.join("\n\n");
}

/**
 * Lightweight validator for generated tasks. Ensures array shape and required fields.
 */
export function validateTasks(
	tasks: any,
	constraints?: GeneratorOptions["constraints"],
): { valid: boolean; errors?: string[] } {
	const errors: string[] = [];

	if (!Array.isArray(tasks)) {
		errors.push("Result is not an array");
		return { valid: false, errors };
	}

	const max = constraints?.maxTasks;
	const min = constraints?.minTasks;
	if (typeof max === "number" && tasks.length > max) {
		errors.push(`Too many tasks: ${tasks.length} > max ${max}`);
	}
	if (typeof min === "number" && tasks.length < min) {
		errors.push(`Too few tasks: ${tasks.length} < min ${min}`);
	}

	tasks.forEach((t: any, idx: number) => {
		if (!t || typeof t !== "object") {
			errors.push(`Task[${idx}] is not an object`);
			return;
		}
		if (!t.id || typeof t.id !== "string")
			errors.push(`Task[${idx}].id missing or not string`);
		if (!t.title || typeof t.title !== "string")
			errors.push(`Task[${idx}].title missing or not string`);
		if (!t.status || !["todo", "in-progress", "done"].includes(t.status))
			errors.push(`Task[${idx}].status missing or invalid`);
		if (!t.source || typeof t.source !== "object" || !t.source.specId)
			errors.push(`Task[${idx}].source.specId missing`);
	});

	return {
		valid: errors.length === 0,
		errors: errors.length ? errors : undefined,
	};
}

/**
 * Mock generator that turns each requirement into 1–2 small tasks.
 * Deterministic and safe for CI/tests.
 */
export function mockGenerateTasks(
	spec: Spec,
	opts: GeneratorOptions = {},
): Task[] {
	const now = new Date().toISOString();
	const tasks: Task[] = [];
	const maxTasksPerReq =
		opts.constraints?.maxTasks ??
		3(spec.requirements || []).forEach((r, rIdx) => {
			// produce at least 1 task per requirement
			const num = Math.min(1 + (rIdx % 2), maxTasksPerReq); // simple deterministic variation
			for (let i = 0; i < num; i++) {
				const tid = `t-${spec.id}-${r.id}-${i + 1}`;
				tasks.push({
					id: tid,
					title: `${r.title}${i > 0 ? ` (part ${i + 1})` : ""}`,
					description: `Implement: ${r.title}. ${
						r.description ? r.description : ""
					}`.trim(),
					status: "todo",
					source: { specId: spec.id, requirementId: r.id },
					createdAt: now,
					updatedAt: now,
				});
			}
		});

	// apply global max constraint if present
	if (opts.constraints?.maxTasks && tasks.length > opts.constraints.maxTasks) {
		return tasks.slice(0, opts.constraints.maxTasks);
	}
	return tasks;
}

/**
 * SpecsGenerator: orchestrates prompt composition, API call (or mock), validation and retry.
 */
export class SpecsGenerator {
	private apiHandler: any | undefined;
	private opts: GeneratorOptions;

	constructor(opts: GeneratorOptions = {}) {
		this.opts = { maxRetries: 1, ...(opts || {}) };
		this.apiHandler = opts.apiHandler;
	}

	/**
	 * Generate tasks for a given spec.
	 * - If apiHandler present, sends prompt and expects model response (JSON text).
	 * - Otherwise uses deterministic mock.
	 */
	public async generateTasksForSpec(
		spec: Spec,
		instruction?: string,
	): Promise<{ tasks?: Task[]; error?: string; rawResponse?: any }> {
		const neverSendCode = Boolean(this.opts.neverSendCode);
		const systemPrompt =
			this.opts.systemPrompt ||
			(typeof this.opts.steering === "object"
				? this.opts.steering.defaultSystemPrompt
				: undefined) ||
			"You are a Roo Code assistant.";
		const specSummary = buildSpecSummary(spec, this.opts);
		const instructionText =
			instruction ||
			"Generate an actionable list of implementation tasks for the spec's requirements.";

		const prompt = composePrompt({
			steering: this.opts.steering,
			systemPrompt,
			specSummary,
			instruction: instructionText,
			constraints: this.opts.constraints,
			neverSendCode,
		});

		// If no apiHandler configured, use mock and validate
		if (!this.apiHandler) {
			const tasks = mockGenerateTasks(spec, this.opts);
			const validation = validateTasks(tasks, this.opts.constraints);
			if (!validation.valid) {
				return {
					error: `Mock validation failed: ${validation.errors?.join("; ")}`,
					rawResponse: tasks,
				};
			}
			return { tasks, rawResponse: tasks };
		}

		// Use provided API handler. Expected interface: createMessage(systemPrompt, messages, metadata?) -> stream-like / promise
		// For simplicity we call createMessage and expect a resolved text result (string or object with text)
		let attempt = 0;
		const maxRetries = Math.max(0, this.opts.maxRetries ?? 1);
		let lastError: string | undefined;

		while (attempt <= maxRetries) {
			attempt += 1;
			try {
				// Build messages array according to Anthropic/OpenAI style used elsewhere.
				// This is a generic call; the actual ApiHandler implementations adapt as necessary.
				const messages = [{ role: "user", content: prompt }];

				// Some handlers accept systemPrompt separately; pass it as first system message if provided.
				const responseStream = await this.apiHandler.createMessage(
					systemPrompt || "",
					messages,
					{
						mode: "specs-generate",
						taskId: `spec:${spec.id}`,
					},
				);

				// Many ApiHandlers in this codebase return an ApiStream. For skeleton, attempt to extract text synchronously:
				let text = "";
				// If responseStream has `text` property, use it; if it's a string, use it; otherwise attempt toString.
				if (typeof responseStream === "string") {
					text = responseStream;
				} else if (responseStream && typeof responseStream === "object") {
					if (typeof responseStream.text === "string")
						text = responseStream.text;
					else if (typeof responseStream.toString === "function")
						text = String(responseStream);
					else text = JSON.stringify(responseStream);
				} else {
					text = String(responseStream);
				}

				// Attempt to parse the model's JSON output
				let parsed: any;
				try {
					parsed = JSON.parse(text);
				} catch (err) {
					// If model returned code fences or explanatory text, try to extract JSON between first [ and last ]
					const maybeJson = text
						.replace(/^[\s\S]*?(\[)/, "[")
						.replace(/(\])[\s\S]*?$/, "]");
					try {
						parsed = JSON.parse(maybeJson);
					} catch (err2) {
						throw new Error("Failed to parse JSON from model output");
					}
				}

				const validation = validateTasks(parsed, this.opts.constraints);
				if (!validation.valid) {
					lastError = `Validation failed: ${validation.errors?.join("; ")}`;
					// If we can retry, continue; otherwise return error
					if (attempt <= maxRetries) {
						continue;
					}
					return { error: lastError, rawResponse: parsed };
				}

				// All good
				return { tasks: parsed as Task[], rawResponse: parsed };
			} catch (err: any) {
				lastError = err && err.message ? err.message : String(err);
				// retry if allowed
				if (attempt <= maxRetries) {
					continue;
				}
				return { error: lastError };
			}
		}

		return { error: lastError ?? "Unknown error" };
	}
}

export default SpecsGenerator;
