import { MarkdownRenderChild, MarkdownView, TFile, type MarkdownPostProcessorContext } from "obsidian";
import type ReadMorePlugin from "./main";
import { blockInRegion, findRegions, lineCount, type ReadMoreRegion } from "./regions";
import { foldedText, openText } from "./settings";

export class ReadingPassage extends MarkdownRenderChild {
	private expanded = false;
	private animating = false;
	private measuring = false;
	private lines: number;
	private label: HTMLButtonElement | null = null;
	private observer: ResizeObserver | null = null;

	constructor(
		private readonly plugin: ReadMorePlugin,
		container: HTMLElement,
		readonly path: string,
		private readonly regionLines: number | null,
		private readonly body: HTMLElement,
	) {
		super(container);
		this.lines = lineCount({ lines: regionLines }, plugin.settings.visibleLines);
	}

	onload(): void {
		this.plugin.registerPassage(this);
		this.label = this.containerEl.createEl("button", { cls: "readmore-toggle" });
		this.label.type = "button";
		this.label.hidden = true;
		this.label.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			if (!this.plugin.settings.clickToOpen) return;
			this.toggle();
		});
		this.body.addEventListener("click", () => {
			if (!this.plugin.settings.clickToOpen) return;
			if (!this.containerEl.classList.contains("is-collapsed")) return;
			const selected = window.getSelection()?.toString() ?? "";
			if (selected !== "") return;
			this.setExpanded(true);
		});

		this.observer = new ResizeObserver(() => {
			if (this.expanded || this.animating) return;
			this.measure();
		});
		this.observer.observe(this.body);
		this.applySettings();
		window.requestAnimationFrame(() => this.measure());
	}

	onunload(): void {
		this.observer?.disconnect();
		this.plugin.unregisterPassage(this);
	}

	applySettings(): void {
		this.lines = lineCount({ lines: this.regionLines }, this.plugin.settings.visibleLines);
		this.containerEl.setCssProps({ "--readmore-lines": String(this.lines) });
		this.containerEl.classList.toggle("is-clickable", this.plugin.settings.clickToOpen);
		this.containerEl.classList.toggle("is-fade", this.plugin.settings.showFade);
		if (!this.animating) this.measure();
		this.syncLabel();
	}

	toggle(): void {
		if (!this.expanded && !this.containerEl.classList.contains("is-overflow")) return;
		this.setExpanded(!this.expanded);
	}

	private measure(): void {
		if (this.measuring || this.animating) return;
		this.measuring = true;
		try {
			if (this.expanded) {
				setMaxHeight(this.body, "none");
				this.containerEl.classList.add("is-open");
				this.containerEl.classList.remove("is-collapsed");
				this.syncLabel();
				return;
			}

			this.containerEl.classList.remove("is-open");
			setMaxHeight(this.body, `calc(${this.lines} * 1lh)`);
			const overflows = this.body.scrollHeight > this.body.clientHeight + 1;
			this.containerEl.classList.toggle("is-overflow", overflows);
			this.containerEl.classList.toggle("is-collapsed", overflows);
			if (!overflows) setMaxHeight(this.body, "none");
			this.syncLabel();
		} finally {
			this.measuring = false;
		}
	}

	private setExpanded(open: boolean): void {
		if (open === this.expanded) return;
		if (!open && !this.containerEl.classList.contains("is-overflow") && !this.expanded) return;

		const body = this.body;
		this.animating = true;
		this.expanded = open;

		const finish = (event: TransitionEvent) => {
			if (event.target !== body || event.propertyName !== "max-height") return;
			body.removeEventListener("transitionend", finish);
			this.animating = false;
			if (this.expanded) setMaxHeight(body, "none");
		};
		body.addEventListener("transitionend", finish);

		if (open) {
			const from = body.getBoundingClientRect().height;
			this.containerEl.classList.remove("is-collapsed");
			this.containerEl.classList.add("is-open");
			setMaxHeight(body, "none");
			const to = body.scrollHeight;
			setMaxHeight(body, `${from}px`);
			void body.offsetHeight;
			setMaxHeight(body, `${to}px`);
		} else {
			const from = body.scrollHeight;
			setMaxHeight(body, `${from}px`);
			void body.offsetHeight;
			this.containerEl.classList.add("is-collapsed");
			this.containerEl.classList.remove("is-open");
			setMaxHeight(body, `calc(${this.lines} * 1lh)`);
		}

		this.syncLabel();
		window.setTimeout(() => {
			if (!this.animating) return;
			this.animating = false;
			if (this.expanded) setMaxHeight(body, "none");
		}, 240);
	}

	private syncLabel(): void {
		if (!this.label) return;
		const overflow = this.containerEl.classList.contains("is-overflow") || this.expanded;
		const show = this.plugin.settings.showLabel && overflow && (this.expanded ? this.plugin.settings.clickToOpen : true);
		this.label.hidden = !show;
		this.label.textContent = this.expanded ? openText(this.plugin.settings) : foldedText(this.plugin.settings);
		this.label.classList.toggle("is-open", this.expanded);
		this.label.setAttribute("aria-expanded", this.expanded ? "true" : "false");
		this.label.disabled = !this.plugin.settings.clickToOpen;
		if (!this.plugin.settings.clickToOpen) this.label.setAttribute("aria-hidden", "true");
		else this.label.removeAttribute("aria-hidden");
	}
}

interface QueuedBlock {
	el: HTMLElement;
	ctx: MarkdownPostProcessorContext;
	path: string;
	region: ReadMoreRegion;
}

const queued: QueuedBlock[] = [];
let flushTimer: number | null = null;
let flushPlugin: ReadMorePlugin | null = null;

export function registerReadingView(plugin: ReadMorePlugin): void {
	plugin.registerMarkdownPostProcessor((el, ctx) => {
		const source = readSourceSync(plugin, ctx.sourcePath);
		if (source != null) {
			enqueueSections(plugin, el, ctx, source);
			return;
		}
		void readSource(plugin, ctx.sourcePath).then((text) => {
			if (!text || !el.isConnected) return;
			enqueueSections(plugin, el, ctx, text);
		});
	});
}

function enqueueSections(
	plugin: ReadMorePlugin,
	el: HTMLElement,
	ctx: MarkdownPostProcessorContext,
	source: string,
): void {
	if (el.closest(".readmore")) return;
	const regions = findRegions(source);
	if (regions.length === 0) return;

	const own = ctx.getSectionInfo(el);
	const ownRegion = own ? regions.find((region) => blockInRegion(own.lineStart, own.lineEnd, region)) : undefined;
	if (ownRegion) {
		enqueue(plugin, { el, ctx, path: ctx.sourcePath, region: ownRegion });
		return;
	}

	for (const child of Array.from(el.children)) {
		if (!(child instanceof HTMLElement) || child.closest(".readmore")) continue;
		const info = ctx.getSectionInfo(child);
		if (!info) continue;
		const region = regions.find((item) => blockInRegion(info.lineStart, info.lineEnd, item));
		if (!region) continue;
		enqueue(plugin, { el: child, ctx, path: ctx.sourcePath, region });
	}
}

function enqueue(plugin: ReadMorePlugin, block: QueuedBlock): void {
	if (queued.some((item) => item.el === block.el)) return;
	queued.push(block);
	flushPlugin = plugin;
	if (flushTimer != null) window.clearTimeout(flushTimer);
	flushTimer = window.setTimeout(flushQueued, 0);
}

function flushQueued(): void {
	flushTimer = null;
	const plugin = flushPlugin;
	const items = queued.splice(0);
	if (!plugin || items.length === 0) return;

	const groups: Array<{ path: string; region: ReadMoreRegion; parent: HTMLElement; items: QueuedBlock[] }> = [];
	for (const item of items) {
		if (!item.el.isConnected || item.el.closest(".readmore")) continue;
		const parent = item.el.parentElement;
		if (!parent) continue;
		let group = groups.find((entry) => entry.parent === parent && entry.path === item.path && entry.region.openLine === item.region.openLine);
		if (!group) {
			group = { path: item.path, region: item.region, parent, items: [] };
			groups.push(group);
		}
		group.items.push(item);
	}

	for (const group of groups) {
		const chosen = new Set(group.items.map((item) => item.el));
		for (const run of siblingRuns(group.parent, chosen)) {
			wrapBlocks(plugin, group.items[0].ctx, group.path, group.region, run);
		}
	}
}

function siblingRuns(parent: HTMLElement, chosen: Set<HTMLElement>): HTMLElement[][] {
	const runs: HTMLElement[][] = [];
	let current: HTMLElement[] | null = null;
	for (const child of Array.from(parent.children)) {
		if (!(child instanceof HTMLElement)) continue;
		if (chosen.has(child)) {
			if (!current) {
				current = [];
				runs.push(current);
			}
			current.push(child);
			continue;
		}
		current = null;
	}
	return runs;
}

function wrapBlocks(
	plugin: ReadMorePlugin,
	ctx: MarkdownPostProcessorContext,
	path: string,
	region: ReadMoreRegion,
	blocks: HTMLElement[],
): void {
	const wrapper = createDiv({ cls: "readmore" });
	const body = wrapper.createDiv({ cls: "readmore-body" });
	blocks[0].before(wrapper);
	wrapper.append(body);
	for (const block of blocks) body.append(block);
	ctx.addChild(new ReadingPassage(plugin, wrapper, path, region.lines, body));
}

function readSourceSync(plugin: ReadMorePlugin, path: string): string | null {
	for (const leaf of plugin.app.workspace.getLeavesOfType("markdown")) {
		const view = leaf.view;
		if (!(view instanceof MarkdownView) || view.file?.path !== path) continue;
		try {
			return view.editor.getValue();
		} catch {
			continue;
		}
	}
	return null;
}

function setMaxHeight(el: HTMLElement, value: string): void {
	el.setCssProps({ "--readmore-max-height": value });
}

async function readSource(plugin: ReadMorePlugin, path: string): Promise<string> {
	const file = plugin.app.vault.getAbstractFileByPath(path);
	if (file instanceof TFile) return plugin.app.vault.cachedRead(file);
	return "";
}
