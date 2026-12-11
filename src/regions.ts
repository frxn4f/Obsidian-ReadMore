export interface ReadMoreRegion {
	openLine: number;
	closeLine: number;
	openFrom: number;
	openTo: number;
	closeFrom: number;
	closeTo: number;
	contentFrom: number;
	contentTo: number;
	lines: number | null;
}

export type SourceEdit =
	| { kind: "wrap"; from: number; to: number; text: string }
	| { kind: "unwrap"; ranges: Array<{ from: number; to: number }> }
	| { kind: "notice"; message: string };

const OPEN = /^<!--\s*readmore(?:\s+lines\s*=\s*(\d+))?\s*-->$/;
const CLOSE = /^<!--\s*\/readmore\s*-->$/;
const FENCE = /^(\s{0,3})(`{3,}|~{3,})/;

const EMPTY_SELECTION = "Put the cursor in a paragraph, or select the text you want to fold.";

interface LineSpan {
	text: string;
	from: number;
	to: number;
	next: number;
	number: number;
}

function linesOf(source: string): LineSpan[] {
	const lines: LineSpan[] = [];
	let from = 0;
	let number = 0;
	for (let i = 0; i <= source.length; i++) {
		if (i !== source.length && source.charCodeAt(i) !== 10) continue;
		let to = i;
		if (to > from && source.charCodeAt(to - 1) === 13) to--;
		const next = i < source.length ? i + 1 : source.length;
		lines.push({
			text: source.slice(from, to),
			from,
			to,
			next,
			number,
		});
		number++;
		from = i + 1;
		if (i === source.length) break;
	}
	return lines;
}

function fenceMarker(line: string): string | null {
	const match = line.match(FENCE);
	return match ? match[2] : null;
}

function closesFence(marker: string, open: string): boolean {
	return marker[0] === open[0] && marker.length >= open.length;
}

/** Closed pairs only. An opening mark without a closer is ignored, so the rest of the note stays visible. */
export function findRegions(source: string): ReadMoreRegion[] {
	const regions: ReadMoreRegion[] = [];
	let fence: string | null = null;
	let open: { line: LineSpan; lines: number | null } | null = null;

	for (const line of linesOf(source)) {
		const marker = fenceMarker(line.text);
		if (marker) {
			if (!fence) fence = marker;
			else if (closesFence(marker, fence)) fence = null;
			continue;
		}
		if (fence) continue;

		if (!open) {
			const match = line.text.match(OPEN);
			if (!match) continue;
			const parsed = match[1] ? Number.parseInt(match[1], 10) : null;
			open = {
				line,
				lines: parsed && parsed > 0 ? Math.min(parsed, 99) : null,
			};
			continue;
		}

		if (!CLOSE.test(line.text)) continue;
		regions.push({
			openLine: open.line.number,
			closeLine: line.number,
			openFrom: open.line.from,
			openTo: open.line.next,
			closeFrom: line.from,
			closeTo: line.next,
			contentFrom: open.line.next,
			contentTo: line.from,
			lines: open.lines,
		});
		open = null;
	}

	return regions;
}

export function lineCount(region: Pick<ReadMoreRegion, "lines">, fallback: number): number {
	const value = region.lines ?? fallback;
	if (!Number.isFinite(value)) return 3;
	return Math.min(99, Math.max(1, Math.round(value)));
}

export function regionsTouching(regions: ReadMoreRegion[], from: number, to: number): ReadMoreRegion[] {
	const start = Math.min(from, to);
	const end = Math.max(from, to);
	if (start === end) {
		return regions.filter((region) => start >= region.openFrom && start < region.closeTo);
	}
	return regions.filter((region) => start < region.closeTo && end > region.openFrom);
}

export function paragraphBounds(source: string, offset: number): { from: number; to: number } | null {
	const lines = linesOf(source);
	if (lines.length === 0) return null;

	let index = lines.length - 1;
	if (offset < source.length) {
		const found = lines.findIndex((line) => offset >= line.from && offset < line.next);
		if (found === -1) return null;
		index = found;
	}

	if (lines[index].text.trim() === "") return null;

	let start = index;
	let end = index;
	while (start > 0 && lines[start - 1].text.trim() !== "") start--;
	while (end < lines.length - 1 && lines[end + 1].text.trim() !== "") end++;
	return { from: lines[start].from, to: lines[end].to };
}

export function wholeLines(source: string, from: number, to: number): { from: number; to: number } {
	let start = Math.max(0, Math.min(from, to, source.length));
	let end = Math.max(0, Math.min(Math.max(from, to), source.length));
	while (start > 0 && source.charCodeAt(start - 1) !== 10) start--;
	if (!(end > start && source.charCodeAt(end - 1) === 10)) {
		while (end < source.length && source.charCodeAt(end) !== 10) end++;
	}
	return { from: start, to: end };
}

export function planToggle(source: string, from: number, to: number): SourceEdit {
	const start = Math.min(from, to);
	const end = Math.max(from, to);
	const regions = findRegions(source);
	const direct = regionsTouching(regions, start, end);
	if (direct.length > 0) return unwrapEdit(source, direct);

	const bounds = start === end ? paragraphBounds(source, start) : wholeLines(source, start, end);
	if (!bounds) return { kind: "notice", message: EMPTY_SELECTION };

	const covered = regionsTouching(regions, bounds.from, bounds.to);
	if (covered.length > 0) return unwrapEdit(source, covered);

	const inner = source.slice(bounds.from, bounds.to).replace(/\n+$/, "");
	if (inner.trim() === "") return { kind: "notice", message: EMPTY_SELECTION };

	return {
		kind: "wrap",
		from: bounds.from,
		to: bounds.to,
		text: `<!-- readmore -->\n${inner}\n<!-- /readmore -->`,
	};
}

function unwrapEdit(source: string, regions: ReadMoreRegion[]): SourceEdit {
	const ranges = regions.flatMap((region) => {
		let closeFrom = region.closeFrom;
		const closerIsLastLine = region.closeTo === source.length && source.charCodeAt(region.closeTo - 1) !== 10;
		if (closerIsLastLine && closeFrom > region.openTo && source.charCodeAt(closeFrom - 1) === 10) {
			closeFrom--;
			if (closeFrom > region.openTo && source.charCodeAt(closeFrom - 1) === 13) closeFrom--;
		}
		return [
			{ from: region.openFrom, to: region.openTo },
			{ from: closeFrom, to: region.closeTo },
		];
	});
	ranges.sort((a, b) => b.from - a.from);
	return { kind: "unwrap", ranges };
}

export function applyEdit(source: string, edit: SourceEdit): string {
	if (edit.kind === "notice") return source;
	if (edit.kind === "wrap") return source.slice(0, edit.from) + edit.text + source.slice(edit.to);
	let next = source;
	for (const range of edit.ranges) {
		next = next.slice(0, range.from) + next.slice(range.to);
	}
	return next;
}

export function regionAtOffset(regions: ReadMoreRegion[], offset: number): ReadMoreRegion | null {
	return regions.find((region) => offset >= region.openFrom && offset < region.closeTo) ?? null;
}

/** A rendered block belongs to the passage when its lines sit between the two marks. */
export function blockInRegion(
	lineStart: number,
	lineEnd: number,
	region: ReadMoreRegion,
): boolean {
	const contentStart = region.openLine + 1;
	const contentEnd = region.closeLine - 1;
	if (contentEnd < contentStart) return false;
	return lineStart >= region.openLine
		&& lineEnd <= region.closeLine
		&& lineEnd >= contentStart
		&& lineStart <= contentEnd;
}
