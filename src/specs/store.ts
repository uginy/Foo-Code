/**
 * src/specs/store.ts
 *
 * Minimal SpecsStore implementation for Roo Code:
 * - CRUD operations for `.roocode/specs/*.spec.json`
 * - In-memory index for quick lookup (specId -> spec, requirementId -> specId)
 * - EventEmitter to notify local listeners about create/update/delete
 * - Triggers global hooks (via src/specs/hooks.ts) on lifecycle events
 *
 * This file is intentionally minimal and synchronous-friendly (uses async fs/promises).
 * It is designed to be used by the TreeView provider, generator and other subsystems.
 */

import fs from "fs/promises";
import path from "path";
import EventEmitter from "events";
import { v4 as uuidv4 } from "uuid";

import type { Spec as HookSpec, SpecHookPayload } from "./hooks";
import { triggerHook, HookNames } from "./hooks";

export type RequirementRef = {
	specId: string;
	requirementId: string;
};

export type Spec = HookSpec;

export type StoreEvent = "create" | "update" | "delete";

export interface SpecsStoreOptions {
	workspaceRoot?: string;
	// optional logger callback
	logger?: (msg: string) => void;
}

const DEFAULT_SPEC_DIR = ".roocode/specs";

function defaultLogger(..._args: any[]) {
	// no-op by default; extension can pass a logger to the store instance
}

/**
 * Basic validation guard for new/updated spec objects.
 * Ensures required top-level fields exist.
 */
function validateSpecShape(obj: any): obj is Spec {
	if (!obj || typeof obj !== "object") return false;
	const hasId = typeof obj.id === "string" && obj.id.length > 0;
	const hasTitle = typeof obj.title === "string" && obj.title.length > 0;
	const hasSchemaVersion =
		typeof obj.schemaVersion === "string" && obj.schemaVersion.length > 0;
	const hasPhase =
		typeof obj.phase === "string" &&
		["requirements", "design", "implementation"].includes(obj.phase);
	const hasReqArray = Array.isArray(obj.requirements);
	return hasId && hasTitle && hasSchemaVersion && hasPhase && hasReqArray;
}

/**
 * SpecsStore - manages reading/writing spec files and a small in-memory index.
 *
 * Usage (singleton pattern):
 *   const store = SpecsStore.getInstance({ workspaceRoot: '<path>' })
 *   await store.createSpec({...})
 *   await store.listSpecs()
 */
export class SpecsStore extends EventEmitter {
	private specsDir: string;
	private logger: (msg: string) => void;
	private specsCache: Map<string, Spec> = new Map();
	private requirementIndex: Map<string, string> = new Map(); // requirementId -> specId
	private readyPromise: Promise<void> | null = null;

	constructor(private options: SpecsStoreOptions = {}) {
		super();
		const workspaceRoot = options.workspaceRoot || process.cwd();
		this.specsDir = path.join(workspaceRoot, DEFAULT_SPEC_DIR);
		this.logger = options.logger ? options.logger : defaultLogger;
	}

	/**
	 * Ensure underlying directory exists and load existing specs into memory.
	 */
	async ensureReady(): Promise<void> {
		if (this.readyPromise) return this.readyPromise;
		this.readyPromise = (async () => {
			await this.ensureSpecsDir();
			await this.loadAllSpecsToCache();
		})();
		return this.readyPromise;
	}

	/**
	 * Ensure .roocode/specs directory exists.
	 */
	private async ensureSpecsDir(): Promise<void> {
		try {
			await fs.mkdir(this.specsDir, { recursive: true });
		} catch (err) {
			this.logger(
				`Failed to create specs dir ${this.specsDir}: ${String(err)}`,
			);
			throw err;
		}
	}

	/**
	 * Read all spec files from disk and populate in-memory cache + index.
	 */
	private async loadAllSpecsToCache(): Promise<void> {
		this.specsCache.clear();
		this.requirementIndex.clear();

		let files: string[] = [];
		try {
			files = await fs.readdir(this.specsDir);
		} catch (err) {
			// directory might be empty or not exist yet
			return;
		}

		const specFiles = files.filter((f) => f.endsWith(".spec.json"));
		for (const f of specFiles) {
			const full = path.join(this.specsDir, f);
			try {
				const raw = await fs.readFile(full, "utf8");
				const parsed = JSON.parse(raw) as Spec;
				if (validateSpecShape(parsed)) {
					this.specsCache.set(parsed.id, parsed);
					this.indexSpecRequirements(parsed);
				} else {
					this.logger(`Skipping invalid spec file (shape): ${full}`);
				}
			} catch (err) {
				this.logger(`Failed to load spec file ${full}: ${String(err)}`);
			}
		}
	}

	/**
	 * Index requirements from a spec into requirementIndex.
	 */
	private indexSpecRequirements(spec: Spec) {
		for (const r of spec.requirements || []) {
			if (r && typeof r.id === "string") {
				// requirement ids scoped to spec; we store as `${specId}#${reqId}` to avoid collisions
				const key = this.formRequirementKey(spec.id, r.id);
				this.requirementIndex.set(key, spec.id);
			}
		}
	}

	private unindexSpecRequirements(spec: Spec) {
		for (const r of spec.requirements || []) {
			if (r && typeof r.id === "string") {
				const key = this.formRequirementKey(spec.id, r.id);
				this.requirementIndex.delete(key);
			}
		}
	}

	private formRequirementKey(specId: string, requirementId: string) {
		return `${specId}#${requirementId}`;
	}

	/**
	 * List specs currently available (from cache). Ensures ready state first.
	 */
	async listSpecs(): Promise<Spec[]> {
		await this.ensureReady();
		return Array.from(this.specsCache.values()).sort((a, b) => {
			const ta = a.updatedAt ? Date.parse(a.updatedAt) : 0;
			const tb = b.updatedAt ? Date.parse(b.updatedAt) : 0;
			return tb - ta;
		});
	}

	/**
	 * Read a spec by id.
	 */
	async readSpec(specId: string): Promise<Spec | undefined> {
		await this.ensureReady();
		const cached = this.specsCache.get(specId);
		if (cached) return cached;
		// try to read file from disk in case cache missed it
		const filePath = path.join(this.specsDir, `${specId}.spec.json`);
		try {
			const raw = await fs.readFile(filePath, "utf8");
			const parsed = JSON.parse(raw) as Spec;
			if (validateSpecShape(parsed)) {
				// index and cache
				this.specsCache.set(parsed.id, parsed);
				this.indexSpecRequirements(parsed);
				return parsed;
			}
		} catch {
			// not found or parse error
		}
		return undefined;
	}

	/**
	 * Create a new spec from partial data. Generates id if not provided.
	 * Emits local event and triggers global hook on success.
	 */
	async createSpec(partial: Partial<Spec>): Promise<Spec> {
		await this.ensureReady();
		const id =
			partial.id || `spec-${Date.now().toString(36)}-${uuidv4().slice(0, 6)}`;
		const now = new Date().toISOString();
		const spec: Spec = {
			id,
			title: partial.title || `Spec ${id}`,
			schemaVersion: partial.schemaVersion || "1.0",
			phase: partial.phase || "requirements",
			requirements: Array.isArray(partial.requirements)
				? partial.requirements
				: [],
			design: Array.isArray(partial.design) ? partial.design : [],
			tasks: Array.isArray(partial.tasks) ? partial.tasks : [],
			meta: partial.meta || {},
			createdAt: partial.createdAt || now,
			updatedAt: now,
		};

		// Basic shape validation
		if (!validateSpecShape(spec)) {
			throw new Error(
				"Spec failed basic validation (missing required fields).",
			);
		}

		const filePath = path.join(this.specsDir, `${spec.id}.spec.json`);
		await fs.writeFile(filePath, JSON.stringify(spec, null, 2), "utf8");
		// update cache & index
		this.specsCache.set(spec.id, spec);
		this.indexSpecRequirements(spec);

		// Emit local event
		this.emitEvent("create", spec);

		// Trigger global hook (best-effort)
		try {
			const payload: SpecHookPayload = {
				spec,
				summary: this.buildSpecSummary(spec),
			};
			void triggerHook(HookNames.ON_SPEC_CREATE as any, payload);
		} catch (err) {
			this.logger(`Error triggering onSpecCreate hook: ${String(err)}`);
		}

		return spec;
	}

	/**
	 * Update an existing spec. Rewrites file and updates cache/index.
	 */
	async updateSpec(specId: string, patch: Partial<Spec>): Promise<Spec> {
		await this.ensureReady();
		const existing = await this.readSpec(specId);
		if (!existing) throw new Error(`Spec not found: ${specId}`);
		// merge shallow
		const updated: Spec = {
			...existing,
			...patch,
			requirements: patch.requirements ?? existing.requirements,
			design: patch.design ?? existing.design,
			tasks: patch.tasks ?? existing.tasks,
			updatedAt: new Date().toISOString(),
		};

		if (!validateSpecShape(updated)) {
			throw new Error("Updated spec failed basic validation.");
		}

		const filePath = path.join(this.specsDir, `${specId}.spec.json`);
		await fs.writeFile(filePath, JSON.stringify(updated, null, 2), "utf8");

		// update index - unindex old, index new
		this.unindexSpecRequirements(existing);
		this.specsCache.set(specId, updated);
		this.indexSpecRequirements(updated);

		this.emitEvent("update", updated);

		// Trigger onSpecUpdate hook
		try {
			const payload: SpecHookPayload = {
				spec: updated,
				summary: this.buildSpecSummary(updated),
			};
			void triggerHook(HookNames.ON_SPEC_UPDATE as any, payload);
		} catch (err) {
			this.logger(`Error triggering onSpecUpdate hook: ${String(err)}`);
		}

		return updated;
	}

	/**
	 * Delete a spec by id.
	 */
	async deleteSpec(specId: string): Promise<boolean> {
		await this.ensureReady();
		const existing = await this.readSpec(specId);
		if (!existing) return false;
		const filePath = path.join(this.specsDir, `${specId}.spec.json`);
		try {
			await fs.unlink(filePath);
		} catch (err) {
			// if file doesn't exist, still proceed to clean cache/index
			this.logger(`Failed to unlink spec file ${filePath}: ${String(err)}`);
		}
		this.specsCache.delete(specId);
		this.unindexSpecRequirements(existing);
		this.emitEvent("delete", existing);

		// Trigger onSpecDelete hook
		try {
			const payload: SpecHookPayload = {
				spec: existing,
				summary: this.buildSpecSummary(existing),
			};
			void triggerHook(HookNames.ON_SPEC_DELETE as any, payload);
		} catch (err) {
			this.logger(`Error triggering onSpecDelete hook: ${String(err)}`);
		}

		return true;
	}

	/**
	 * Find specId by requirement key (specId#requirementId) or by separate fields.
	 */
	async findSpecByRequirement(specIdOrRequirementId: {
		specId?: string;
		requirementId?: string;
	}): Promise<Spec | undefined> {
		await this.ensureReady();
		if (specIdOrRequirementId.specId) {
			return this.readSpec(specIdOrRequirementId.specId);
		}
		if (specIdOrRequirementId.requirementId) {
			// attempt to find any spec containing this requirementId (scoped search)
			for (const spec of this.specsCache.values()) {
				if (
					(spec.requirements || []).some(
						(r) => r.id === specIdOrRequirementId.requirementId,
					)
				) {
					return spec;
				}
			}
		}
		return undefined;
	}

	/**
	 * Emit a local store event (create/update/delete) so UI components can react.
	 */
	private emitEvent(event: StoreEvent, spec: Spec) {
		this.emit(event, spec);
		// convenience: also emit 'change' generic event
		this.emit("change", { event, spec });
	}

	/**
	 * Build a short text summary for hooks and generator usage.
	 */
	private buildSpecSummary(spec: Spec): string {
		const lines: string[] = [];
		lines.push(`${spec.title} (${spec.id}) — phase: ${spec.phase}`);
		if (Array.isArray(spec.requirements)) {
			lines.push(`Requirements (${spec.requirements.length}):`);
			for (const r of spec.requirements.slice(0, 10)) {
				lines.push(`- ${r.id}: ${r.title}`);
			}
			if (spec.requirements.length > 10) {
				lines.push(`...and ${spec.requirements.length - 10} more requirements`);
			}
		}
		return lines.join("\n");
	}

	/**
	 * Return the path where a spec file would be stored.
	 */
	getSpecFilePath(specId: string): string {
		return path.join(this.specsDir, `${specId}.spec.json`);
	}

	/**
	 * Allow external code to subscribe to store events (create/update/delete/change).
	 */
	onCreate(fn: (spec: Spec) => void) {
		this.on("create", fn);
	}
	onUpdate(fn: (spec: Spec) => void) {
		this.on("update", fn);
	}
	onDelete(fn: (spec: Spec) => void) {
		this.on("delete", fn);
	}
	onChange(fn: (payload: { event: StoreEvent; spec: Spec }) => void) {
		this.on("change", fn);
	}

	/**
	 * Return current requirement index as array of refs.
	 */
	async listRequirementRefs(): Promise<RequirementRef[]> {
		await this.ensureReady();
		const refs: RequirementRef[] = [];
		for (const key of this.requirementIndex.keys()) {
			const [specId, requirementId] = key.split("#");
			refs.push({ specId, requirementId });
		}
		return refs;
	}

	/**
	 * Convenience: clear in-memory caches (does not remove files).
	 */
	async clearCache(): Promise<void> {
		this.specsCache.clear();
		this.requirementIndex.clear();
		this.readyPromise = null;
	}
}

/* Singleton instance accessor */
let instance: SpecsStore | null = null;

export function getSpecsStore(options?: SpecsStoreOptions): SpecsStore {
	if (!instance) {
		instance = new SpecsStore(options);
	}
	// If options provided after first creation, don't override existing instance internals.
	return instance;
}

export default getSpecsStore;
