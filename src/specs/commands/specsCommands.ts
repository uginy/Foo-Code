import * as vscode from "vscode";
import fs from "fs";
import path from "path";

import { getSpecsStore } from "../store";
import { generateTasks } from "../generator";

/**
 * Create a new spec via QuickInput and open it in the editor.
 * Creates the `.roocode/specs` directory if necessary.
 */
export async function createSpecCommand(context: vscode.ExtensionContext) {
	// Ask for a title
	const title = await vscode.window.showInputBox({
		prompt: "Enter a title for the new Spec",
		placeHolder: "My feature spec",
		ignoreFocusOut: true,
	});
	if (!title) return;

	// determine workspace root
	const workspaceRoot =
		vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();

	// create store and spec
	const store = getSpecsStore({ workspaceRoot });
	let spec;
	try {
		spec = await store.createSpec({ title });
	} catch (err) {
		void vscode.window.showErrorMessage(
			`Failed to create spec: ${String(err)}`,
		);
		return;
	}

	// ensure file exists and open it
	const filePath = store.getSpecFilePath(spec.id);
	try {
		// If the file wasn't written for any reason, write it
		if (!fs.existsSync(filePath)) {
			await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
			await fs.promises.writeFile(
				filePath,
				JSON.stringify(spec, null, 2),
				"utf8",
			);
		}
		const uri = vscode.Uri.file(filePath);
		void vscode.window.showTextDocument(uri, { preview: false });
		void vscode.window.showInformationMessage(`Spec created: ${spec.id}`);
	} catch (err) {
		void vscode.window.showErrorMessage(
			`Spec created but failed to open file: ${String(err)}`,
		);
	}
}

/**
 * Open an existing spec chosen via QuickPick. If no specs are present,
 * informs the user.
 */
export async function openSpecCommand() {
	const workspaceRoot =
		vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();
	const store = getSpecsStore({ workspaceRoot });
	const specs = await store.listSpecs();
	if (!specs || specs.length === 0) {
		void vscode.window.showInformationMessage("No specs found in workspace");
		return;
	}

	const pick = await vscode.window.showQuickPick(
		specs.map((s) => ({ label: s.title || s.id, description: s.id, spec: s })),
		{ placeHolder: "Select a spec to open", ignoreFocusOut: true },
	);
	if (!pick) return;

	const file = store.getSpecFilePath(pick.spec.id);
	if (!fs.existsSync(file)) {
		void vscode.window.showErrorMessage("Spec file not found on disk: " + file);
		return;
	}
	const uri = vscode.Uri.file(file);
	void vscode.window.showTextDocument(uri, { preview: false });
}

/**
 * Generate tasks for a selected spec. Uses the generator mock by default.
 * Shows the result in a read-only JSON editor.
 */
export async function generateTasksCommand() {
	const workspaceRoot =
		vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();
	const store = getSpecsStore({ workspaceRoot });
	const specs = await store.listSpecs();
	if (!specs || specs.length === 0) {
		void vscode.window.showInformationMessage("No specs found in workspace");
		return;
	}

	const pick = await vscode.window.showQuickPick(
		specs.map((s) => ({ label: s.title || s.id, description: s.id, spec: s })),
		{ placeHolder: "Select spec to generate tasks for", ignoreFocusOut: true },
	);
	if (!pick) return;

	const specId = pick.spec.id;
	// Ask whether to run mock or real (if available) - for MVP default to mock
	const useMock = true;

	try {
		const tasks = await generateTasks(workspaceRoot, specId, { mock: useMock });
		// Open a new untitled document with JSON content
		const doc = await vscode.workspace.openTextDocument({
			content: JSON.stringify(tasks, null, 2),
			language: "json",
		});
		void vscode.window.showTextDocument(doc, { preview: false });
	} catch (err) {
		void vscode.window.showErrorMessage(
			"Failed to generate tasks: " + String(err),
		);
	}
}

/**
 * Open or initialize the steering.json file for editing.
 * If steering file does not exist, create an example from the workspace `.roocode/steering.json`.
 */
export async function editSteeringCommand() {
	const workspaceRoot =
		vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();
	const steeringDir = path.join(workspaceRoot, ".roocode");
	const steeringPath = path.join(steeringDir, "steering.json");

	try {
		await fs.promises.mkdir(steeringDir, { recursive: true });
	} catch (err) {
		// ignore and continue - will error on open if not writable
	}

	if (!fs.existsSync(steeringPath)) {
		// create a minimal example steering file
		const example = {
			version: 1,
			name: "Workspace Steering (example)",
			defaultSystemPrompt:
				"You are Roo Code assistant. Convert specs into concise implementation tasks.",
			rules: [
				{
					id: "r_concise",
					level: "high",
					description: "Produce at most 8 tasks per requirement.",
				},
			],
			constraints: {
				maxTasksPerRequirement: 8,
				trimSpecContextToCharacters: 1200,
			},
		};
		try {
			await fs.promises.writeFile(
				steeringPath,
				JSON.stringify(example, null, 2),
				"utf8",
			);
		} catch (err) {
			void vscode.window.showErrorMessage(
				"Failed to create steering.json: " + String(err),
			);
			return;
		}
	}

	try {
		const uri = vscode.Uri.file(steeringPath);
		const doc = await vscode.workspace.openTextDocument(uri);
		void vscode.window.showTextDocument(doc, { preview: false });
	} catch (err) {
		void vscode.window.showErrorMessage(
			"Failed to open steering.json: " + String(err),
		);
	}
}
