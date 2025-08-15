/**
 * src/specs/hooks.ts
 *
 * Minimal hooks/action registry for Specs workflow.
 * - Provides a simple API to register actions for named hooks (onSpecCreate/onSpecUpdate/onSpecDelete).
 * - Exposes `triggerHook` to run all registered actions for a hook with the given payload.
 * - Includes a mock `createGithubIssue` action as an example (disabled by default).
 *
 * This is intentionally lightweight and does not depend on VS Code APIs directly so it can be
 * used from store/generator code. Real integrations (e.g., using VS Code Secret Storage or a
 * GitHub adapter) should register actions that implement `SpecAction` and call the registry.
 */

type HookName = "onSpecCreate" | "onSpecUpdate" | "onSpecDelete";

export type Requirement = {
	id: string;
	title: string;
	description?: string;
	status?: "todo" | "in-progress" | "done";
	metadata?: Record<string, any>;
};

export type Spec = {
	id: string;
	title: string;
	description?: string;
	schemaVersion?: string;
	phase?: "requirements" | "design" | "implementation";
	requirements: Requirement[];
	design?: any[];
	tasks?: any[];
	meta?: Record<string, any>;
	createdAt?: string;
	updatedAt?: string;
};

/**
 * Payload passed to hook actions.
 * Contains the spec and optionally a summary or additional context created by the caller.
 */
export type SpecHookPayload = {
	spec: Spec;
	summary?: string;
	// optional extra metadata the triggerer might want to forward
	meta?: Record<string, any>;
};

/**
 * The result returned by an action execution.
 */
export type ActionResult = {
	actionId: string;
	success: boolean;
	error?: string;
	result?: any;
};

/**
 * SpecAction — action that can be registered for a hook.
 * Must be an async function returning any (or void). Implementations should
 * handle their own errors or rely on the registry to catch them.
 */
export type SpecActionFn = (payload: SpecHookPayload) => Promise<any> | any;

export type SpecAction = {
	id: string;
	description?: string;
	enabled?: boolean;
	run: SpecActionFn;
};

/**
 * HooksRegistry — simple in-memory registry for hook actions.
 *
 * Usage:
 *   registerAction("onSpecCreate", myAction)
 *   await triggerHook("onSpecCreate", { spec, summary: '...' })
 */
class HooksRegistry {
	private actions: Map<HookName, SpecAction[]>;

	constructor() {
		this.actions = new Map();
		this.actions.set("onSpecCreate", []);
		this.actions.set("onSpecUpdate", []);
		this.actions.set("onSpecDelete", []);
	}

	/**
	 * Register an action for a given hook.
	 * If an action with the same id already exists for the hook, it will be replaced.
	 */
	registerAction(hook: HookName, action: SpecAction) {
		const list = this.actions.get(hook) || [];
		const idx = list.findIndex((a) => a.id === action.id);
		if (idx >= 0) {
			list[idx] = action;
		} else {
			list.push(action);
		}
		this.actions.set(hook, list);
	}

	/**
	 * Unregister an action by id for a hook.
	 */
	unregisterAction(hook: HookName, actionId: string) {
		const list = this.actions.get(hook) || [];
		this.actions.set(
			hook,
			list.filter((a) => a.id !== actionId),
		);
	}

	/**
	 * Return a shallow copy of registered actions for inspection.
	 */
	listActions(hook: HookName): SpecAction[] {
		return (this.actions.get(hook) || []).slice();
	}

	/**
	 * Trigger a hook: executes all enabled actions sequentially, collects results.
	 * We execute sequentially to preserve ordering and to make side-effects predictable;
	 * if needed this can be changed to parallel execution.
	 *
	 * The method never throws: all action errors are captured and returned as ActionResult entries.
	 */
	async triggerHook(
		hook: HookName,
		payload: SpecHookPayload,
	): Promise<ActionResult[]> {
		const list = this.actions.get(hook) || [];
		const results: ActionResult[] = [];

		for (const action of list) {
			if (action.enabled === false) {
				results.push({
					actionId: action.id,
					success: false,
					error: "disabled",
				});
				continue;
			}

			try {
				const r = await Promise.resolve(action.run(payload));
				results.push({
					actionId: action.id,
					success: true,
					result: r,
				});
			} catch (err: any) {
				const message = err && err.message ? err.message : String(err);
				results.push({
					actionId: action.id,
					success: false,
					error: message,
				});
				// continue with remaining actions
			}
		}

		return results;
	}
}

/* Exported singleton registry */
const registry = new HooksRegistry();

/* Public API */

/**
 * Register an action for a hook.
 * Example:
 *   registerAction('onSpecCreate', { id: 'create-github-issue', run: async (payload) => { ... }})
 */
export function registerAction(hook: HookName, action: SpecAction) {
	registry.registerAction(hook, action);
}

/**
 * Unregister an action by id.
 */
export function unregisterAction(hook: HookName, actionId: string) {
	registry.unregisterAction(hook, actionId);
}

/**
 * List registered actions for a hook.
 */
export function listActions(hook: HookName): SpecAction[] {
	return registry.listActions(hook);
}

/**
 * Trigger a hook and run all registered actions (sequential).
 * Returns an array of ActionResult entries describing per-action success/failure.
 */
export async function triggerHook(
	hook: HookName,
	payload: SpecHookPayload,
): Promise<ActionResult[]> {
	return registry.triggerHook(hook, payload);
}

/* ---------------------------
 * Mock action: create-github-issue
 *
 * This is a minimal mock example of an action that would create a GitHub issue.
 * In a real installation this action should be replaced/overridden by a function
 * that uses the repository's GitHub adapter and a token from Secret Storage.
 *
 * The mock implementation logs the request and returns a fake issue URL.
 * It is registered with `enabled: false` by default (so it does not run unless enabled).
 * --------------------------- */

export const createGithubIssueAction: SpecAction = {
	id: "create-github-issue",
	description: "Create a GitHub issue from spec summary (mock example).",
	enabled: false, // disabled by default; workspace owner must enable
	run: async (payload: SpecHookPayload) => {
		// Mock behavior:
		// - Compose an issue title and body from payload.spec and payload.summary
		// - If a real adapter is available, that adapter should replace this action
		const spec = payload.spec;
		const title = `Spec: ${spec.title} (${spec.id})`;
		const bodyLines = [];
		if (payload.summary) {
			bodyLines.push(payload.summary);
			bodyLines.push("");
		}
		bodyLines.push("Spec details:");
		bodyLines.push(`- id: ${spec.id}`);
		bodyLines.push(`- title: ${spec.title}`);
		bodyLines.push(`- phase: ${spec.phase ?? "n/a"}`);
		bodyLines.push("");
		bodyLines.push("Requirements:");
		for (const r of spec.requirements || []) {
			bodyLines.push(`- ${r.id}: ${r.title} [${r.status ?? "todo"}]`);
		}
		bodyLines.push("");
		bodyLines.push(
			"`Note: this is a mock issue created by the local Roo Code extension.`",
		);

		const body = bodyLines.join("\n");

		// Simulate network delay and return a fake issue URL
		await new Promise((res) => setTimeout(res, 200));

		const fakeIssueUrl = `https://github.com/owner/repo/issues/0?title=${encodeURIComponent(
			title,
		)}`;

		// In real implementation: use GitHub adapter + token to create issue and return actual URL.
		console.info("[create-github-issue mock] would create issue:", {
			title,
			body,
		});

		return {
			issueUrl: fakeIssueUrl,
			title,
			body,
		};
	},
};

/* Register the mock action as disabled by default so it's discoverable in listActions.
   Workspace or user code can enable it by calling registerAction with enabled: true
   or by replacing the action with a real implementation. */
registry.registerAction("onSpecCreate", createGithubIssueAction);

/* Export hook names for convenience */
export const HookNames = {
	ON_SPEC_CREATE: "onSpecCreate" as HookName,
	ON_SPEC_UPDATE: "onSpecUpdate" as HookName,
	ON_SPEC_DELETE: "onSpecDelete" as HookName,
};

/* Example usage (for reference only; do not execute on import in production):
 *
 * registerAction('onSpecCreate', {
 *   id: 'my-custom-action',
 *   enabled: true,
 *   description: 'Do something on create',
 *   run: async (payload) => { ... }
 * })
 *
 * await triggerHook('onSpecCreate', { spec, summary: '...' })
 *
 */

export default {
	registerAction,
	unregisterAction,
	listActions,
	triggerHook,
	createGithubIssueAction,
	HookNames,
};
