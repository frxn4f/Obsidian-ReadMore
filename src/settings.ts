import { App, PluginSettingTab, Setting, type SettingDefinitionItem } from "obsidian";
import type ReadMorePlugin from "./main";

export interface ReadMoreSettings {
	visibleLines: number;
	showFade: boolean;
	showLabel: boolean;
	foldedLabel: string;
	openLabel: string;
	clickToOpen: boolean;
}

export const DEFAULT_SETTINGS: ReadMoreSettings = {
	visibleLines: 3,
	showFade: true,
	showLabel: true,
	foldedLabel: "Read more",
	openLabel: "Show less",
	clickToOpen: true,
};

export function clampVisibleLines(value: unknown, fallback = DEFAULT_SETTINGS.visibleLines): number {
	const number = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(number)) return fallback;
	return Math.min(20, Math.max(1, Math.round(number)));
}

const SETTING_KEYS = ["visibleLines", "showFade", "showLabel", "foldedLabel", "openLabel", "clickToOpen"] as const;

function isSettingKey(key: string): key is keyof ReadMoreSettings {
	return (SETTING_KEYS as readonly string[]).includes(key);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

export function normalizeSettings(data: unknown): ReadMoreSettings {
	const source = isPlainObject(data) ? data : {};
	return {
		visibleLines: clampVisibleLines(source.visibleLines),
		showFade: typeof source.showFade === "boolean" ? source.showFade : DEFAULT_SETTINGS.showFade,
		showLabel: typeof source.showLabel === "boolean" ? source.showLabel : DEFAULT_SETTINGS.showLabel,
		foldedLabel: typeof source.foldedLabel === "string" ? source.foldedLabel : DEFAULT_SETTINGS.foldedLabel,
		openLabel: typeof source.openLabel === "string" ? source.openLabel : DEFAULT_SETTINGS.openLabel,
		clickToOpen: typeof source.clickToOpen === "boolean" ? source.clickToOpen : DEFAULT_SETTINGS.clickToOpen,
	};
}

export function foldedText(settings: ReadMoreSettings): string {
	const label = settings.foldedLabel.trim();
	return label || DEFAULT_SETTINGS.foldedLabel;
}

export function openText(settings: ReadMoreSettings): string {
	const label = settings.openLabel.trim();
	return label || DEFAULT_SETTINGS.openLabel;
}

export class ReadMoreSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: ReadMorePlugin) {
		super(app, plugin);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				name: "Visible lines",
				desc: "How many lines stay visible while a passage is folded.",
				control: { type: "slider", key: "visibleLines", min: 1, max: 20, step: 1, defaultValue: DEFAULT_SETTINGS.visibleLines },
			},
			{
				name: "Show a fade when folded",
				desc: "Fade the last visible line so the passage does not look finished.",
				control: { type: "toggle", key: "showFade", defaultValue: DEFAULT_SETTINGS.showFade },
			},
			{
				name: "Show the label",
				desc: "Show a short label under a passage that has more text hidden.",
				control: { type: "toggle", key: "showLabel", defaultValue: DEFAULT_SETTINGS.showLabel },
			},
			{
				name: "Folded label",
				desc: "The label under a folded passage.",
				control: { type: "text", key: "foldedLabel", placeholder: DEFAULT_SETTINGS.foldedLabel, defaultValue: DEFAULT_SETTINGS.foldedLabel },
			},
			{
				name: "Open label",
				desc: "The label under an open passage.",
				control: { type: "text", key: "openLabel", placeholder: DEFAULT_SETTINGS.openLabel, defaultValue: DEFAULT_SETTINGS.openLabel },
			},
			{
				name: "Open by clicking the passage",
				desc: "Click a folded passage to open it. Turn this off to use the command only.",
				control: { type: "toggle", key: "clickToOpen", defaultValue: DEFAULT_SETTINGS.clickToOpen },
			},
		];
	}

	getControlValue(key: string): unknown {
		if (!isSettingKey(key)) return undefined;
		return this.plugin.settings[key];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (!isSettingKey(key)) return;
		if (key === "visibleLines") this.plugin.settings.visibleLines = clampVisibleLines(value);
		else if (key === "showFade" || key === "showLabel" || key === "clickToOpen") this.plugin.settings[key] = value === true;
		else this.plugin.settings[key] = typeof value === "string" ? value : this.plugin.settings[key];
		await this.plugin.saveSettings();
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Visible lines")
			.setDesc("How many lines stay visible while a passage is folded.")
			.addSlider((slider) => slider
				.setLimits(1, 20, 1)
				.setValue(this.plugin.settings.visibleLines)
				.onChange(async (value) => {
					this.plugin.settings.visibleLines = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName("Show a fade when folded")
			.setDesc("Fade the last visible line so the passage does not look finished.")
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.showFade)
				.onChange(async (value) => {
					this.plugin.settings.showFade = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName("Show the label")
			.setDesc("Show a short label under a passage that has more text hidden.")
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.showLabel)
				.onChange(async (value) => {
					this.plugin.settings.showLabel = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName("Folded label")
			.setDesc("The label under a folded passage.")
			.addText((text) => text
				.setPlaceholder(DEFAULT_SETTINGS.foldedLabel)
				.setValue(this.plugin.settings.foldedLabel)
				.onChange(async (value) => {
					this.plugin.settings.foldedLabel = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName("Open label")
			.setDesc("The label under an open passage.")
			.addText((text) => text
				.setPlaceholder(DEFAULT_SETTINGS.openLabel)
				.setValue(this.plugin.settings.openLabel)
				.onChange(async (value) => {
					this.plugin.settings.openLabel = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName("Open by clicking the passage")
			.setDesc("Click a folded passage to open it. Turn this off to use the command only.")
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.clickToOpen)
				.onChange(async (value) => {
					this.plugin.settings.clickToOpen = value;
					await this.plugin.saveSettings();
				}));
	}
}
