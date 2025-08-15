import * as vscode from "vscode";
import path from "path";

/**
 * SpecsTreeDataProvider
 *
 * Minimal skeleton for a VS Code TreeView provider for Specs.
 * This file is intended to be a lightweight, non-invasive integration
 * with Roo Code's architecture. The provider consumes a `SpecsStore`
 * (to be implemented in `src/specs/store.ts`) and exposes commands:
 *  - roocode.specs.create
 *  - roocode.specs.open
 *  - roocode.specs.generateTasks
 *  - roocode.specs.editSteering
 *
 * The implementation below focuses on the basic TreeDataProvider contract:
 * - getChildren
 * - getTreeItem
 * - onDidChangeTreeData event + refresh()
 *
 * TODOs:
 * - Replace the mocked `loadSpecsFromStore` with the real `SpecsStore` API.
 * - Hook into registerCommands flow (src/activate/registerCommands.ts).
 * - Use ClineProvider.postMessageToWebview to surface generation results, or show UI via output channel.
 */

/**
 * Lightweight types describing the spec structure used in the TreeView.
 * These should match the JSON schema defined in src/specs/schema/spec.schema.json
 */
export type RequirementStatus = "todo" | "in-progress" | "done";
export type SpecPhase = "requirements" | "design" | "implementation";

export interface Requirement {
	id: string;
	title: string;
	description?: string;
	status: RequirementStatus;
}

export interface Spec {
	id: string;
	title: string;
	description?: string;
	schemaVersion?: string;
	phase?: SpecPhase;
	requirements: Requirement[];
	createdAt?: string;
	updatedAt?: string;
	meta?: Record<string, any>;
	tasks?: any[];
}

/**
 * Tree item types
 */
export type SpecsTreeItem = SpecTreeRoot | SpecTreeNode | RequirementTreeNode;

export class SpecTreeRoot extends vscode.TreeItem {
	constructor(public readonly label: string = "Specs") {
		super(label, vscode.TreeItemCollapsibleState.Expanded);
		this.contextValue = "specsRoot";
		this.iconPath = new vscode.ThemeIcon("list-tree");
	}
}

export class SpecTreeNode extends vscode.TreeItem {
	constructor(public readonly spec: Spec) {
		super(spec.title || spec.id, vscode.TreeItemCollapsibleState.Collapsed);
		this.contextValue = "spec";
		this.description = spec.phase;
		this.tooltip = spec.description;
		this.id = spec.id;
		this.iconPath = new vscode.ThemeIcon("file-directory");
		this.command = {
			command: "roocode.specs.open",
			title: "Open Spec",
			arguments: [spec],
		};
	}
}

export class RequirementTreeNode extends vscode.TreeItem {
	constructor(
		public readonly specId: string,
		public readonly requirement: Requirement,
	) {
		super(
			requirement.title || requirement.id,
			vscode.TreeItemCollapsibleState.None,
		);
		this.contextValue = "specRequirement";
		this.description = requirement.status;
		this.tooltip = requirement.description;
		this.id = `${specId}#${requirement.id}`;
		this.iconPath = this.iconForStatus(requirement.status);
		this.command = {
			command: "roocode.specs.open",
			title: "Open Spec",
			arguments: [specId],
		};
	}

	private iconForStatus(status: RequirementStatus): vscode.ThemeIcon {
		switch (status) {
			case "done":
				return new vscode.ThemeIcon(
					"check",
					new vscode.ThemeColor("testing.iconPassed"),
				);
			case "in-progress":
				return new vscode.ThemeIcon("sync~spin");
			case "todo":
			default:
				return new vscode.ThemeIcon("circle-large-outline");
		}
	}
}

/**
 * SpecsTreeDataProvider
 *
 * - Exposes a tree where top-level children are spec documents.
 * - Expanding a spec shows its requirements as leaf nodes.
 */
export class SpecsTreeDataProvider
	implements vscode.TreeDataProvider<SpecsTreeItem>
{
	private _onDidChangeTreeData: vscode.EventEmitter<SpecsTreeItem | null> =
		new vscode.EventEmitter<SpecsTreeItem | null>();
	readonly onDidChangeTreeData: vscode.Event<SpecsTreeItem | null> =
		this._onDidChangeTreeData.event;

	private workspaceRoot: string | undefined;
	private specsCache: Spec[] = [];

	constructor(
		private readonly context: vscode.ExtensionContext,
		workspaceRoot?: string,
	) {
		this.workspaceRoot =
			workspaceRoot || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		// initial load
		void this.refresh();
	}

	/**
	 * Refresh the TreeView by reloading specs from the store.
	 */
	public async refresh(): Promise<void> {
		try {
			this.specsCache = await this.loadSpecsFromStore();
			this._onDidChangeTreeData.fire(null);
		} catch (err) {
			// Use output channel or vscode.window.showErrorMessage in real implementation
			void vscode.window.showErrorMessage(
				`Failed to refresh Specs: ${String(err)}`,
			);
		}
	}

	/**
	 * getTreeItem - convert a model node to TreeItem
	 */
	public getTreeItem(element: SpecsTreeItem): vscode.TreeItem {
		return element;
	}

	/**
	 * getChildren - return children for the given element (or root)
	 */
	public async getChildren(element?: SpecsTreeItem): Promise<SpecsTreeItem[]> {
		// If no workspace, show helpful hint
		if (!this.workspaceRoot) {
			return [new SpecTreeRoot("No workspace available")];
		}

		// Root: list specs
		if (!element) {
			// return SpecTreeNode for each spec
			return this.specsCache.map((s) => new SpecTreeNode(s));
		}

		// If element is SpecTreeNode, return its requirements
		if (element instanceof SpecTreeNode) {
			const spec = element.spec;
			if (!spec.requirements || spec.requirements.length === 0) {
				return [];
			}
			return spec.requirements.map((r) => new RequirementTreeNode(spec.id, r));
		}

		// Requirements are leaves
		return [];
	}

	/**
	 * Optional: map an element to its parent (used by vscode to reveal elements)
	 */
	public getParent(element: SpecsTreeItem): SpecsTreeItem | null {
		if (element instanceof RequirementTreeNode) {
			const spec = this.specsCache.find((s) => s.id === element.specId);
			if (spec) {
				return new SpecTreeNode(spec);
			}
		}
		return null;
	}

	/**
	 * Load specs from the store.
	 *
	 * Replace this stub with call to real store implementation (src/specs/store.ts).
	 */
	private async loadSpecsFromStore(): Promise<Spec[]> {
		// TODO: replace with: return SpecsStore.getInstance(context).listSpecs()
		// For now: attempt to read .roocode/specs/*.spec.json from workspace if available.
		const specs: Spec[] = [];

		if (!this.workspaceRoot) {
			return specs;
		}

		try {
			const specsDir = path.join(this.workspaceRoot, ".roocode", "specs");
			const fs = await import("fs/promises");
			const exists = await fs
				.stat(specsDir)
				.then(() => true)
				.catch(() => false);
			if (!exists) {
				return specs;
			}
			const files = await fs.readdir(specsDir);
			for (const f of files) {
				if (!f.endsWith(".spec.json")) continue;
				const full = path.join(specsDir, f);
				try {
					const raw = await fs.readFile(full, "utf8");
					const parsed = JSON.parse(raw) as Spec;
					// simple validation guard
					if (parsed && parsed.id && Array.isArray(parsed.requirements)) {
						specs.push(parsed);
					}
				} catch (err) {
					// ignore malformed spec files but log to output channel if available
					console.warn(`Failed to load spec file ${full}: ${String(err)}`);
				}
			}
		} catch (err) {
			console.warn("Error while reading specs from workspace:", err);
		}

		// sort by createdAt or id for deterministic order
		specs.sort((a, b) => {
			const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
			const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
			return tb - ta;
		});

		return specs;
	}
}

/**
 * Helper to register the TreeView in extension activation flow.
 * Call from registerCommands/activate with context:
 *
 *   const provider = new SpecsTreeDataProvider(context);
 *   vscode.window.registerTreeDataProvider('roocode.specs.view', provider);
 *
 * This function returns the provider instance for further programmatic refresh.
 */
export function registerSpecsTreeView(
	context: vscode.ExtensionContext,
): SpecsTreeDataProvider {
	const provider = new SpecsTreeDataProvider(context);
	const viewId = "roocode.specs.view";
	vscode.window.registerTreeDataProvider(viewId, provider);

	// Register a refresh command for convenience
	context.subscriptions.push(
		vscode.commands.registerCommand("roocode.specs.refresh", async () => {
			await provider.refresh();
		}),
	);

	// Convenience commands - these should be wired to real implementations elsewhere
	context.subscriptions.push(
		vscode.commands.registerCommand("roocode.specs.create", async () => {
			const title = await vscode.window.showInputBox({ prompt: "Spec title" });
			if (!title) return;
			// TODO: call SpecsStore.create(...)
			void vscode.window.showInformationMessage(`Creating spec: ${title}`);
			await provider.refresh();
		}),
		vscode.commands.registerCommand("roocode.specs.open", async (arg?: any) => {
			// arg may be a Spec object or spec id
			let specPath: string | undefined;
			if (arg && typeof arg === "object" && (arg as Spec).id) {
				specPath = path.join(
					(context.workspaceState?.get("workspaceRoot") as string) || "",
					".roocode",
					"specs",
					`${(arg as Spec).id}.spec.json`,
				);
			}
			// If not derivable, show quick pick of specs
			if (!specPath) {
				const picks = provider.specsCache.map((s) => ({
					label: s.title || s.id,
					spec: s,
				}));
				const sel = await vscode.window.showQuickPick(
					picks.map((p) => p.label),
					{ placeHolder: "Select spec to open" },
				);
				if (!sel) return;
				const selected = provider.specsCache.find(
					(s) => s.title === sel || s.id === sel,
				);
				if (selected) {
					specPath = path.join(
						vscode.workspace.workspaceFolders?.[0].uri.fsPath || "",
						".roocode",
						"specs",
						`${selected.id}.spec.json`,
					);
				}
			}
			if (specPath) {
				const uri = vscode.Uri.file(specPath);
				void vscode.window.showTextDocument(uri, { preview: false });
			}
		}),
		vscode.commands.registerCommand(
			"roocode.specs.generateTasks",
			async (specArg?: Spec) => {
				// TODO: call generator.generateTasks(specId)
				const specId = (specArg && (specArg as Spec).id) || undefined;
				void vscode.window.showInformationMessage(
					`Generate tasks for spec: ${specId ?? "<select>"} (mock)`,
				);
			},
		),
		vscode.commands.registerCommand("roocode.specs.editSteering", async () => {
			const steeringPath = path.join(
				vscode.workspace.workspaceFolders?.[0].uri.fsPath || "",
				".roocode",
				"steering.json",
			);
			const uri = vscode.Uri.file(steeringPath);
			void vscode.workspace
				.openTextDocument(uri)
				.then((doc) => vscode.window.showTextDocument(doc));
		}),
	);

	return provider;
}
