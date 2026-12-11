import { EditorSelection, Prec, StateEffect, StateField, type Extension, type Range, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { Editor, editorLivePreviewField } from "obsidian";
import type ReadMorePlugin from "./main";
import { findRegions, lineCount, regionAtOffset, type ReadMoreRegion } from "./regions";
import { foldedText, openText } from "./settings";

function fullDocumentSwap(tr: Transaction): boolean {
	let swapped = false;
	tr.changes.iterChangedRanges((fromA, toA) => {
		if (fromA === 0 && toA === tr.startState.doc.length && toA > 0) swapped = true;
	});
	return swapped;
}

const setExpanded = StateEffect.define<{ pos: number; open: boolean }>();
const settingsChanged = StateEffect.define<null>();

const expandedField = StateField.define<Set<number>>({
	create: () => new Set<number>(),
	update(value, tr) {
		let next = value;
		let changed = false;
		if (tr.docChanged) {
			const replaced = fullDocumentSwap(tr);
			next = replaced ? new Set() : new Set([...value].map((pos) => tr.changes.mapPos(pos, 1)));
			changed = true;
		}
		for (const effect of tr.effects) {
			if (!effect.is(setExpanded)) continue;
			const pos = tr.changes.mapPos(effect.value.pos, 1);
			const copy = new Set(next);
			if (effect.value.open) copy.add(pos);
			else copy.delete(pos);
			next = copy;
			changed = true;
		}
		if (!changed) return value;

		const valid = new Set(findRegions(tr.state.doc.toString()).map((region) => region.openFrom));
		const filtered = new Set([...next].filter((pos) => valid.has(pos)));
		if (filtered.size === value.size && [...filtered].every((pos) => value.has(pos))) return value;
		return filtered;
	},
});

class GoneWidget extends WidgetType {
	toDOM(): HTMLElement {
		return createSpan({ cls: "readmore-gone" });
	}

	eq(other: WidgetType): boolean {
		return other instanceof GoneWidget;
	}

	get estimatedHeight(): number {
		return 0;
	}
}

const gone = new GoneWidget();

class LabelWidget extends WidgetType {
	constructor(
		readonly pos: number,
		readonly open: boolean,
		readonly label: string,
		readonly interactive: boolean,
		readonly plugin: ReadMorePlugin,
	) {
		super();
	}

	eq(other: WidgetType): boolean {
		return other instanceof LabelWidget
			&& other.pos === this.pos
			&& other.open === this.open
			&& other.label === this.label
			&& other.interactive === this.interactive;
	}

	toDOM(view: EditorView): HTMLElement {
		const cls = this.open ? "readmore-toggle is-open" : "readmore-toggle";
		const expanded = this.open ? "true" : "false";
		if (!this.interactive) {
			return createSpan({
				cls,
				text: this.label,
				attr: { "aria-expanded": expanded, "aria-hidden": "true" },
			});
		}
		const button = createEl("button", {
			cls,
			text: this.label,
			attr: { type: "button", "aria-expanded": expanded },
		});
		button.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			setPassage(view, this.plugin, this.pos, !this.open);
		});
		return button;
	}

	get estimatedHeight(): number {
		return 22;
	}
}

interface Clip {
	styleAt: number | null;
	partial: boolean;
	styleLines: number;
	hideFrom: number | null;
	widgetAt: number;
}

function visualLines(view: EditorView, from: number, to: number): number {
	if (to <= from) return 1;
	let count = 0;
	let cursor = from;
	for (let guard = 0; cursor <= to && guard < 10000; guard++) {
		const block = view.lineBlockAt(cursor);
		count++;
		if (block.to >= to) break;
		const next = block.to + 1;
		if (next <= cursor) break;
		cursor = next;
	}
	return Math.max(1, count);
}

function visualIndex(view: EditorView, from: number, pos: number): number {
	if (pos < from) return 0;
	let index = 0;
	let cursor = from;
	for (let guard = 0; cursor <= pos && guard < 10000; guard++) {
		const block = view.lineBlockAt(cursor);
		index++;
		if (pos <= block.to) return index;
		const next = block.to + 1;
		if (next <= cursor) return index;
		cursor = next;
	}
	return index;
}

function clipRegion(view: EditorView, from: number, to: number, limit: number): Clip | null {
	if (from >= to) return null;
	const doc = view.state.doc;
	let remaining = limit;
	let cursor = from;
	let previous: { from: number; to: number; visuals: number } | null = null;

	while (cursor < to) {
		const line = doc.lineAt(cursor);
		if (line.from >= to) break;
		const visuals = visualLines(view, line.from, Math.min(line.to, to));
		if (visuals <= remaining) {
			remaining -= visuals;
			previous = { from: line.from, to: line.to, visuals };
			const next = line.to + 1;
			if (next <= cursor) break;
			cursor = next;
			continue;
		}
		if (remaining <= 0) {
			if (!previous) return null;
			return {
				styleAt: previous.from,
				partial: false,
				styleLines: previous.visuals,
				hideFrom: line.from < to ? line.from : null,
				widgetAt: previous.to,
			};
		}
		return {
			styleAt: line.from,
			partial: true,
			styleLines: remaining,
			hideFrom: line.to + 1 < to ? line.to + 1 : null,
			widgetAt: Math.min(line.to, to),
		};
	}
	return null;
}

function setPassage(view: EditorView, plugin: ReadMorePlugin, pos: number, open: boolean): void {
	const current = view.state.field(expandedField, false);
	if (!current || current.has(pos) === open) return;

	const region = findRegions(view.state.doc.toString()).find((item) => item.openFrom === pos);
	if (!open && region) {
		const head = view.state.selection.main.head;
		const limit = lineCount(region, plugin.settings.visibleLines);
		const past = head >= region.contentFrom
			&& head < region.contentTo
			&& visualIndex(view, region.contentFrom, head) > limit;
		if (past) {
			view.dispatch({
				effects: setExpanded.of({ pos, open }),
				selection: EditorSelection.cursor(region.contentFrom),
			});
			return;
		}
	}
	view.dispatch({ effects: setExpanded.of({ pos, open }) });
}

function build(view: EditorView, plugin: ReadMorePlugin): DecorationSet {
	if (!view.state.field(editorLivePreviewField, false)) return Decoration.none;

	const doc = view.state.doc;
	const regions = findRegions(doc.toString());
	if (regions.length === 0) return Decoration.none;

	const openAt = view.state.field(expandedField);
	const ranges: Array<Range<Decoration>> = [];

	for (const region of regions) {
		pushReplace(ranges, region.openFrom, region.openTo);
		const open = openAt.has(region.openFrom);
		const limit = lineCount(region, plugin.settings.visibleLines);

		if (!open && region.contentFrom < region.contentTo) {
			const clip = clipRegion(view, region.contentFrom, region.contentTo, limit);
			if (clip) {
				pushClip(ranges, clip, plugin.settings.showFade);
				hideLines(ranges, doc, clip.hideFrom, region.contentTo);
				if (plugin.settings.showLabel) {
					ranges.push(Decoration.widget({
						widget: new LabelWidget(
							region.openFrom,
							false,
							foldedText(plugin.settings),
							plugin.settings.clickToOpen,
							plugin,
						),
						block: true,
						side: 1,
					}).range(clip.widgetAt));
				}
			}
		} else if (open && plugin.settings.showLabel && plugin.settings.clickToOpen && region.contentFrom < region.contentTo) {
			const anchor = doc.lineAt(region.contentTo - 1).to;
			ranges.push(Decoration.widget({
				widget: new LabelWidget(region.openFrom, true, openText(plugin.settings), true, plugin),
				block: true,
				side: 1,
			}).range(anchor));
		}

		pushReplace(ranges, region.closeFrom, region.closeTo);
	}

	if (ranges.length === 0) return Decoration.none;
	return Decoration.set(ranges, true);
}

function pushReplace(ranges: Array<Range<Decoration>>, from: number, to: number): void {
	if (from >= to) return;
	ranges.push(Decoration.replace({ widget: gone, block: true }).range(from, to));
}

function pushClip(ranges: Array<Range<Decoration>>, clip: Clip, fade: boolean): void {
	if (clip.styleAt == null) return;
	const classes: string[] = [];
	if (clip.partial) classes.push("readmore-clamp");
	if (fade) classes.push("readmore-fade");
	if (classes.length === 0) return;
	ranges.push(Decoration.line({
		class: classes.join(" "),
		attributes: clip.partial ? { style: `--readmore-lines: ${clip.styleLines}` } : undefined,
	}).range(clip.styleAt));
}

function hideLines(ranges: Array<Range<Decoration>>, doc: EditorView["state"]["doc"], from: number | null, to: number): void {
	if (from == null || from >= to) return;
	let cursor = from;
	for (let guard = 0; cursor < to && guard < 10000; guard++) {
		const line = doc.lineAt(cursor);
		if (line.from >= to) break;
		ranges.push(Decoration.line({ class: "readmore-hidden" }).range(line.from));
		const next = line.to + 1;
		if (next <= cursor) break;
		cursor = next;
	}
}

function livePreview(plugin: ReadMorePlugin) {
	return ViewPlugin.fromClass(class {
		decorations: DecorationSet;
		private queued = false;

		constructor(view: EditorView) {
			this.decorations = build(view, plugin);
		}

		update(update: ViewUpdate): void {
			const closed = update.transactions.some((tr) => tr.effects.some((effect) => effect.is(setExpanded) && !effect.value.open));
			if (!closed && (update.selectionSet || update.docChanged)) this.considerCursor(update.view);

			const liveBefore = update.startState.field(editorLivePreviewField, false);
			const liveNow = update.state.field(editorLivePreviewField, false);
			const settingsTick = update.transactions.some((tr) => tr.effects.some((effect) => effect.is(settingsChanged)));
			const expandedChanged = update.startState.field(expandedField) !== update.state.field(expandedField);
			if (update.docChanged || update.geometryChanged || settingsTick || expandedChanged || liveBefore !== liveNow) {
				this.decorations = build(update.view, plugin);
			}
		}

		considerCursor(view: EditorView): void {
			if (this.queued || !view.state.field(editorLivePreviewField, false)) return;
			const head = view.state.selection.main.head;
			const region = collapsedAt(view, plugin, head);
			if (!region) return;
			const limit = lineCount(region, plugin.settings.visibleLines);
			if (head < region.contentFrom || head >= region.contentTo) return;
			if (visualIndex(view, region.contentFrom, head) <= limit) return;
			const pos = region.openFrom;
			this.queued = true;
			queueMicrotask(() => {
				this.queued = false;
				if (!view.dom.isConnected) return;
				setPassage(view, plugin, pos, true);
			});
		}
	}, {
		decorations: (value) => value.decorations,
		eventHandlers: {
			mousedown(event, view) {
				if (!plugin.settings.clickToOpen) return false;
				if (!isMouseEvent(event) || event.button !== 0) return false;
				if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
				const target = event.targetNode;
				if (target?.instanceOf(Element) && target.closest(".readmore-toggle")) return false;
				if (!view.state.field(editorLivePreviewField, false)) return false;
				const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
				if (pos == null) return false;
				const region = collapsedAt(view, plugin, pos);
				if (!region || pos < region.contentFrom || pos >= region.contentTo) return false;
				event.preventDefault();
				setPassage(view, plugin, region.openFrom, true);
				return true;
			},
		},
	});
}

function isMouseEvent(event: Event): event is MouseEvent {
	return (event as UIEvent).instanceOf(MouseEvent);
}

function collapsedAt(view: EditorView, plugin: ReadMorePlugin, offset: number): ReadMoreRegion | null {
	const region = regionAtOffset(findRegions(view.state.doc.toString()), offset);
	if (!region || view.state.field(expandedField).has(region.openFrom)) return null;
	const limit = lineCount(region, plugin.settings.visibleLines);
	if (!clipRegion(view, region.contentFrom, region.contentTo, limit)) return null;
	return region;
}

function openOnArrowDown(plugin: ReadMorePlugin, view: EditorView): boolean {
	if (!view.state.field(editorLivePreviewField, false)) return false;
	const head = view.state.selection.main.head;
	const region = collapsedAt(view, plugin, head);
	if (!region || head < region.contentFrom || head >= region.contentTo) return false;
	const limit = lineCount(region, plugin.settings.visibleLines);
	if (visualIndex(view, region.contentFrom, head) < limit) return false;
	setPassage(view, plugin, region.openFrom, true);
	return true;
}

export function readMoreExtension(plugin: ReadMorePlugin): Extension {
	return [
		expandedField,
		Prec.high(keymap.of([{
			key: "ArrowDown",
			run: (view) => openOnArrowDown(plugin, view),
		}])),
		livePreview(plugin),
	];
}

export function editorViewOf(editor: Editor): EditorView | null {
	const cm = (editor as Editor & { cm?: EditorView }).cm;
	return cm ?? null;
}

export function togglePassageAt(view: EditorView, plugin: ReadMorePlugin, offset: number): boolean {
	const region = regionAtOffset(findRegions(view.state.doc.toString()), offset);
	if (!region) return false;
	const open = view.state.field(expandedField).has(region.openFrom);
	setPassage(view, plugin, region.openFrom, !open);
	return true;
}

export function dispatchSettings(editor: Editor): void {
	editorViewOf(editor)?.dispatch({ effects: settingsChanged.of(null) });
}
