import { Editor, MarkdownView, Notice, Plugin, type EditorChange } from "obsidian";
import { dispatchSettings, editorViewOf, readMoreExtension, togglePassageAt } from "./live-preview";
import { applyEdit, planToggle } from "./regions";
import { ReadingPassage, registerReadingView } from "./reading";
import { normalizeSettings, ReadMoreSettingTab, type ReadMoreSettings } from "./settings";

export default class ReadMorePlugin extends Plugin {
	settings!: ReadMoreSettings;
	readingPassages: ReadingPassage[] = [];

	async onload(): Promise<void> {
		await this.loadSettings();
		this.addSettingTab(new ReadMoreSettingTab(this.app, this));

		this.addCommand({
			id: "toggle-region",
			name: "Toggle Read More region",
			editorCallback: (editor) => this.toggleRegion(editor),
			hotkeys: [{ modifiers: ["Mod", "Shift"], key: "R" }],
		});

		this.addCommand({
			id: "open-or-close",
			name: "Open or close passage",
			checkCallback: (checking) => this.openOrClose(checking),
		});

		this.registerEditorExtension(readMoreExtension(this));
		registerReadingView(this);
	}

	registerPassage(passage: ReadingPassage): void {
		this.readingPassages.push(passage);
	}

	unregisterPassage(passage: ReadingPassage): void {
		this.readingPassages = this.readingPassages.filter((item) => item !== passage);
	}

	async loadSettings(): Promise<void> {
		this.settings = normalizeSettings(await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		for (const passage of this.readingPassages) passage.applySettings();
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || view.getMode() === "preview") return;
			dispatchSettings(view.editor);
		});
	}

	private toggleRegion(editor: Editor): void {
		const source = editor.getValue();
		const from = editor.posToOffset(editor.getCursor("from"));
		const to = editor.posToOffset(editor.getCursor("to"));
		const edit = planToggle(source, from, to);
		if (edit.kind === "notice") {
			new Notice(edit.message);
			return;
		}
		if (applyEdit(source, edit) === source) return;

		if (edit.kind === "wrap") {
			editor.replaceRange(edit.text, editor.offsetToPos(edit.from), editor.offsetToPos(edit.to));
			return;
		}

		const changes: EditorChange[] = edit.ranges.map((range) => ({
			from: editor.offsetToPos(range.from),
			to: editor.offsetToPos(range.to),
			text: "",
		}));
		editor.transaction({ changes });
	}

	private openOrClose(checking: boolean): boolean {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view) return false;
		if (checking) return true;

		if (view.getMode() === "preview") {
			const path = view.file?.path;
			const passages = path ? this.readingPassages.filter((passage) => passage.path === path) : [];
			if (passages.length === 0) {
				new Notice("There's no Read More passage in this note.");
				return true;
			}
			for (const passage of passages) passage.toggle();
			return true;
		}

		const cm = editorViewOf(view.editor);
		if (!cm) return true;
		const offset = view.editor.posToOffset(view.editor.getCursor());
		if (!togglePassageAt(cm, this, offset)) {
			new Notice("There's no Read More passage at the cursor.");
		}
		return true;
	}
}
